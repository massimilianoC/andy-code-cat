/**
 * Prepaid holds on a real mongod (C2, ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §10): the conditional
 * pipeline `findOneAndUpdate` of a hold under concurrency, charges inside an action, the lease and
 * its sweeper, and the reconciler that puts the cache back on the ledger without writing a movement.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import type { Db } from "mongodb";
import type { CreditHolds as CreditHoldsClass, CreditAction } from "../../../application/billing/CreditHolds";
import type { CreditCacheAuditEntry } from "../../../application/billing/CreditCacheReconciler";
import type { MongoCreditAccountStore as AccountsClass, MongoCreditActionStore as ActionsClass } from "../MongoCreditHoldStore";
import type { Wallet as WalletClass } from "../../../application/billing/Wallet";
import type { MongoCostTransactionRepository as LedgerClass } from "../../repositories/MongoCostTransactionRepository";
import { microCredits, microCreditsFromEur } from "../../../domain/billing/Money";

process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = "test-access-secret-min-32-chars-!!xyz";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-min-32-chars-!!xy";
process.env.EXPORT_JWT_SECRET = "test-export-secret-min-32-chars-!!xyz";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/placeholder";

const eur = (value: number) => microCreditsFromEur(value) as bigint;
const STEP = eur(0.2);
const MARGIN = eur(0.02);

let mongod: MongoMemoryServer;
let closeDb: () => Promise<void>;
let getDb: () => Promise<Db>;
let accounts: AccountsClass;
let actions: ActionsClass;
let ledger: LedgerClass;
let wallet: WalletClass;
let HoldsCtor: typeof CreditHoldsClass;
let clock = new Date("2026-12-11T10:00:00Z");

function holdsWith(overrides: { leaseMs?: number } = {}): CreditHoldsClass {
    let n = 0;
    return new HoldsCtor({
        accounts,
        actions,
        ledgerBalance: async (accountId) => (await wallet.balance(accountId)).balance,
        now: () => clock,
        newId: () => `action-${Date.now()}-${++n}-${Math.random().toString(36).slice(2, 8)}`,
        stepMicro: STEP,
        marginMicro: MARGIN,
        deadlineMs: 10_000,
        ...overrides,
    });
}

async function topUp(accountId: string, amount: bigint, key = `topup-${accountId}-${amount}`) {
    await wallet.grant({ accountId, movementId: key, kind: "topup", amount: microCredits(amount), source: "superadmin", createdByUserId: "admin" });
}

/** A charged ledger row only: its cache write has not landed yet. */
async function chargedRow(accountId: string, amount: bigint, attemptId: string) {
    await (await getDb()).collection("cost_transactions").insertOne({
        txId: `TX-${attemptId}`, userId: accountId, projectId: "p-1", resourceType: "llm_chat",
        providerCostUsd: 0, providerCostEur: 0, infraCostEur: 0, platformMarkupEur: 0, totalEur: Number(amount) / 1e8,
        costBasis: "estimate", attemptId, outcome: "succeeded", rateCardVersion: 1, creditsMicro: amount, charge: true,
        ratesSnapshot: {}, units: {}, sourceRef: {}, meta: {}, status: "settled", createdAt: clock,
    });
}

/** A charged ledger row, then the cache, as the usage sink does it (C2 §10.1). */
async function charge(holds: CreditHoldsClass, accountId: string, amount: bigint, action: CreditAction | undefined, attemptId: string) {
    await chargedRow(accountId, amount, attemptId);
    await holds.applyCharge(accountId, amount, action?.id);
}

async function cache(accountId: string) {
    return accounts.find(accountId);
}

describe("prepaid holds on mongod (C2)", () => {
    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        process.env.MONGODB_URI = mongod.getUri();
        ({ closeDb, getDb } = await import("../../db/mongo"));
        const store = await import("../MongoCreditHoldStore");
        accounts = new store.MongoCreditAccountStore();
        actions = new store.MongoCreditActionStore();
        await actions.ensureIndexes();
        ledger = new (await import("../../repositories/MongoCostTransactionRepository")).MongoCostTransactionRepository();
        const movements = new (await import("../../repositories/MongoCreditMovementRepository")).MongoCreditMovementRepository();
        HoldsCtor = (await import("../../../application/billing/CreditHolds")).CreditHolds;
        let holdsForWallet: CreditHoldsClass | null = null;
        const { Wallet } = await import("../../../application/billing/Wallet");
        wallet = new Wallet({
            movements,
            ledger,
            now: () => clock,
            paidCreditValidityYears: 100,
            onMovement: (accountId, amount) => holdsForWallet ? holdsForWallet.applyMovement(accountId, amount) : Promise.resolve(),
        });
        holdsForWallet = holdsWith();
    });

    afterAll(async () => {
        await closeDb();
        await mongod.stop();
    });

    beforeEach(async () => {
        clock = new Date("2026-12-11T10:00:00Z");
        const db = await getDb();
        for (const name of ["credit_movements", "cost_transactions", "credit_accounts", "credit_actions"]) await db.collection(name).deleteMany({});
    });

    it("stores the cache as int64 and creates it lazily from the ledger (Σ movements − Σ charged rows)", async () => {
        await topUp("acc-1", eur(3));
        const holds = holdsWith();
        await charge(holds, "acc-1", eur(0.5), undefined, "before-cache");
        expect(await cache("acc-1")).toBeNull();
        const action = await holds.start({ accountId: "acc-1", feature: "test" });
        expect(action.heldMicro).toBe(STEP);
        expect(await cache("acc-1")).toMatchObject({ balanceMicro: eur(2.5), reservedMicro: STEP });
        const db = await getDb();
        expect(await db.collection("credit_accounts").countDocuments({ balanceMicro: { $type: "long" }, reservedMicro: { $type: "long" } })).toBe(1);
        await action.close();
        expect(await cache("acc-1")).toMatchObject({ reservedMicro: 0n });
    });

    it("50 concurrent actions with charges on one account: reserved + charged never exceed what there is", async () => {
        const START = eur(3);
        await topUp("acc-1", START);
        const holds = holdsWith();
        // Seeds the cache so every hold below races on the same document.
        await (await holds.start({ accountId: "acc-1", feature: "seed" })).close();

        let sampling = true;
        const violations: string[] = [];
        const sampler = (async () => {
            while (sampling) {
                const state = await cache("acc-1");
                if (state && (state.reservedMicro > state.balanceMicro || state.balanceMicro < 0n || state.reservedMicro < 0n)) {
                    violations.push(`${state.balanceMicro}/${state.reservedMicro}`);
                }
                await new Promise((resolve) => setImmediate(resolve));
            }
        })();

        let chargedTotal = 0n;
        const results = await Promise.all(Array.from({ length: 50 }, async (_, index) => {
            let action: CreditAction;
            for (;;) {
                action = await holds.start({ accountId: "acc-1", feature: `concurrent-${index}` });
                if (action.heldMicro > 0n) break;
                await action.close();
                // Everything free is held by the others: wait for them, unless the credit is spent.
                const state = await cache("acc-1");
                if (!state || state.balanceMicro <= MARGIN + eur(0.09)) return { held: 0n, charged: 0n };
                await new Promise((resolve) => setTimeout(resolve, 2));
            }
            // Spend in a few charges, growing the hold when it runs short, as a stream does.
            let charged = 0n;
            for (let part = 0; part < 3; part += 1) {
                const amount = eur(0.03);
                if (action.remainingMicro < amount && !(await action.growTo(amount))) break;
                await charge(holds, "acc-1", amount, action, `a-${index}-${part}`);
                charged += amount;
            }
            const held = action.heldMicro;
            await action.close();
            chargedTotal += charged;
            return { held, charged };
        }));
        sampling = false;
        await sampler;

        expect(violations).toEqual([]);
        // 50 × 0.09 € = 4.50 € asked of 3 €: spending went on while there was credit, never beyond it.
        expect(chargedTotal).toBeLessThanOrEqual(START);
        expect(chargedTotal).toBeGreaterThan(START / 2n);
        const state = await cache("acc-1");
        expect(state).toMatchObject({ balanceMicro: START - chargedTotal, reservedMicro: 0n });
        expect((await wallet.balance("acc-1")).balance).toBe(START - chargedTotal);
        expect(results.filter((r) => r.charged === eur(0.09)).length).toBeGreaterThanOrEqual(20);
        expect(await actions.countOpen("acc-1")).toBe(0);
    }, 60_000);

    it("50 concurrent holds with credit for all of them: every one gets a full step (no false refusal, no retry)", async () => {
        // Fifty steps and the margin: the 51st finds only the margin free.
        await topUp("acc-2", STEP * 50n + MARGIN);
        const holds = holdsWith();
        await (await holds.start({ accountId: "acc-2", feature: "seed" })).close();
        const opened = await Promise.all(Array.from({ length: 50 }, () => holds.start({ accountId: "acc-2", feature: "burst" })));
        expect(opened.map((action) => action.heldMicro)).toEqual(Array.from({ length: 50 }, () => STEP));
        expect(await cache("acc-2")).toMatchObject({ reservedMicro: STEP * 50n });
        const late = await holds.start({ accountId: "acc-2", feature: "late" });
        expect(late.heldMicro).toBe(0n);
        await Promise.all([...opened, late].map((action) => action.close()));
        expect(await cache("acc-2")).toMatchObject({ reservedMicro: 0n });
    });

    it("a charge inside an open action lowers reserved by min(charge, hold left) in the same write; closing releases the rest", async () => {
        await topUp("acc-1", eur(1));
        const holds = holdsWith();
        const action = await holds.start({ accountId: "acc-1", feature: "test" });
        await charge(holds, "acc-1", eur(0.05), action, "c-1");
        expect(await cache("acc-1")).toMatchObject({ balanceMicro: eur(0.95), reservedMicro: STEP - eur(0.05) });
        // A charge beyond what is left of the hold releases only what is left.
        await charge(holds, "acc-1", eur(0.3), action, "c-2");
        expect(await cache("acc-1")).toMatchObject({ balanceMicro: eur(0.65), reservedMicro: 0n });
        const record = await (await getDb()).collection("credit_actions").findOne({ _id: action.id as never }, { useBigInt64: true });
        expect(record).toMatchObject({ status: "open", chargedMicro: eur(0.35), releasedMicro: STEP });
        await action.close();
        expect(await cache("acc-1")).toMatchObject({ balanceMicro: eur(0.65), reservedMicro: 0n });
        expect(await (await getDb()).collection("credit_actions").findOne({ _id: action.id as never })).toMatchObject({ status: "closed" });
    });

    it("grows a hold step by step for an action costing three steps, and stops it only when the credit cannot give more", async () => {
        await topUp("acc-1", eur(0.7));
        const holds = holdsWith();
        const action = await holds.start({ accountId: "acc-1", feature: "long" });
        let spent = 0n;
        let stopped = false;
        while (spent < STEP * 3n) {
            const piece = eur(0.01);
            if (spent + piece + MARGIN > action.heldMicro && !(await action.extend())) {
                stopped = true;
                break;
            }
            spent += piece;
        }
        expect(stopped).toBe(false);
        // 0.20 + 0.20 + 0.20, then the last 0.10 the account had.
        expect(action.heldMicro).toBe(eur(0.7));
        await charge(holds, "acc-1", spent, action, "long-1");
        // Beyond 0.70 €: the next extension fails, which is the stop.
        while (await action.extend()) { /* takes what is left */ }
        expect(action.exhausted).toBe(true);
        await action.close();
        expect(await cache("acc-1")).toMatchObject({ balanceMicro: eur(0.7) - STEP * 3n, reservedMicro: 0n });
    });

    it("releases the hold of an action whose lease ended (process died), once; the dead action can no longer grow", async () => {
        await topUp("acc-1", eur(1));
        const holds = holdsWith({ leaseMs: 30_000 });
        const action = await holds.start({ accountId: "acc-1", feature: "crash" });
        expect(await holds.sweepExpired()).toBe(0);
        clock = new Date(clock.getTime() + 31_000);
        // Another process's sweeper (no local action) releases it.
        const other = holdsWith({ leaseMs: 30_000 });
        expect(await other.sweepExpired()).toBe(1);
        expect(await other.sweepExpired()).toBe(0);
        expect(await cache("acc-1")).toMatchObject({ reservedMicro: 0n });
        expect(await (await getDb()).collection("credit_actions").findOne({ _id: action.id as never })).toMatchObject({ status: "expired" });
        // The process comes back: its extension is given back, its close releases nothing more.
        expect(await action.extend()).toBe(false);
        await action.close();
        expect(await cache("acc-1")).toMatchObject({ balanceMicro: eur(1), reservedMicro: 0n });
        // A late charge of the dead action moves only the balance.
        await charge(holds, "acc-1", eur(0.1), action, "late");
        expect(await cache("acc-1")).toMatchObject({ balanceMicro: eur(0.9), reservedMicro: 0n });
    });

    it("the reconciler corrects a confirmed drift with an audit event and writes no movement", async () => {
        await topUp("acc-1", eur(2));
        const holds = holdsWith();
        await (await holds.start({ accountId: "acc-1", feature: "seed" })).close();
        const db = await getDb();
        // A cache write lost (a charge whose $inc failed) and a reserve left by a crash.
        await db.collection("credit_accounts").updateOne({ _id: "acc-1" as never }, { $inc: { balanceMicro: eur(0.4), reservedMicro: eur(0.2) } });
        const movementsBefore = await db.collection("credit_movements").countDocuments();
        const audit: CreditCacheAuditEntry[] = [];
        const sleeps: number[] = [];
        const { CreditCacheReconciler } = await import("../../../application/billing/CreditCacheReconciler");
        const reconciler = new CreditCacheReconciler({
            accounts, actions,
            ledgerBalance: async (accountId) => (await wallet.balance(accountId)).balance,
            now: () => clock,
            audit: async (entry) => { audit.push(entry); },
            sleep: async (ms) => { sleeps.push(ms); },
        });
        const report = await reconciler.run();
        expect(report).toMatchObject({ accounts: 1, balanceCorrected: 1, reservedReset: 1, failed: 0 });
        expect(sleeps).toHaveLength(1);
        expect(await cache("acc-1")).toMatchObject({ balanceMicro: eur(2), reservedMicro: 0n });
        expect(audit).toEqual([
            expect.objectContaining({ action: "system_corrected_credit_cache", actorUserId: "system:credit-reconciler", targetUserId: "acc-1", metadata: expect.objectContaining({ field: "balanceMicro", oldValue: eur(2.4).toString(), newValue: eur(2).toString() }) }),
            expect.objectContaining({ action: "system_corrected_credit_cache", metadata: expect.objectContaining({ field: "reservedMicro", oldValue: eur(0.2).toString(), newValue: "0" }) }),
        ]);
        expect(await db.collection("credit_movements").countDocuments()).toBe(movementsBefore);
        // In step: a second run changes nothing.
        expect(await reconciler.run()).toMatchObject({ balanceCorrected: 0, reservedReset: 0 });
    });

    it("the reconciler leaves a reserve alone while an action is open, and a difference that moves between its two looks", async () => {
        await topUp("acc-1", eur(2));
        const holds = holdsWith();
        const open = await holds.start({ accountId: "acc-1", feature: "open" });
        const db = await getDb();
        await db.collection("credit_accounts").updateOne({ _id: "acc-1" as never }, { $inc: { balanceMicro: eur(0.1) } });
        const { CreditCacheReconciler } = await import("../../../application/billing/CreditCacheReconciler");
        const reconciler = new CreditCacheReconciler({
            accounts, actions,
            ledgerBalance: async (accountId) => (await wallet.balance(accountId)).balance,
            now: () => clock,
            audit: async () => undefined,
            // Between the two looks a charged row lands whose cache write is still in flight: the
            // difference moved, nothing is corrected now.
            sleep: async () => { await chargedRow("acc-1", eur(0.05), "between"); },
        });
        expect(await reconciler.reconcileAccount("acc-1")).toEqual({ balance: "unconfirmed", reserved: "in-step" });
        await open.close();
    });

    describe("the reserve against the open holds (review should-fix 2)", () => {
        async function reconcilerWith(sleep: () => Promise<void>, audit: CreditCacheAuditEntry[] = []) {
            const { CreditCacheReconciler } = await import("../../../application/billing/CreditCacheReconciler");
            return new CreditCacheReconciler({
                accounts, actions,
                ledgerBalance: async (accountId) => (await wallet.balance(accountId)).balance,
                now: () => clock,
                audit: async (entry) => { audit.push(entry); },
                sleep,
            });
        }

        it("leaves the moment between an action's end and its account's release alone: never below zero", async () => {
            await topUp("acc-1", eur(2));
            const holds = holdsWith();
            const action = await holds.start({ accountId: "acc-1", feature: "closing" });
            // The action document is ended; the account's release has not landed yet.
            await actions.end(action.id, "closed", clock);
            const reconciler = await reconcilerWith(async () => { await accounts.release("acc-1", STEP, clock); });
            expect(await reconciler.reconcileAccount("acc-1")).toEqual({ balance: "in-step", reserved: "in-step" });
            expect(await cache("acc-1")).toMatchObject({ reservedMicro: 0n });
        });

        it("sets a stuck reserve to what the open actions hold, not to zero, while an action is open", async () => {
            await topUp("acc-1", eur(2));
            const holds = holdsWith();
            const open = await holds.start({ accountId: "acc-1", feature: "open" });
            const db = await getDb();
            // A step reserved whose action write never landed (an ambiguous addHold).
            await db.collection("credit_accounts").updateOne({ _id: "acc-1" as never }, { $inc: { reservedMicro: STEP } });
            const audit: CreditCacheAuditEntry[] = [];
            const reconciler = await reconcilerWith(async () => undefined, audit);
            expect(await reconciler.reconcileAccount("acc-1")).toEqual({ balance: "in-step", reserved: "reset" });
            expect(await cache("acc-1")).toMatchObject({ reservedMicro: STEP });
            expect(audit[0]!.metadata).toMatchObject({ field: "reservedMicro", oldValue: (STEP * 2n).toString(), newValue: STEP.toString() });
            await open.close();
            expect(await cache("acc-1")).toMatchObject({ reservedMicro: 0n });
        });

        it("leaves the reserve alone when both values moved between the looks, even with the same difference", async () => {
            await topUp("acc-1", eur(2));
            const holds = holdsWith();
            const first = await holds.start({ accountId: "acc-1", feature: "first" });
            const db = await getDb();
            // A stuck step (reserved, never on an action) …
            await db.collection("credit_accounts").updateOne({ _id: "acc-1" as never }, { $inc: { reservedMicro: STEP } });
            // … and, between the reconciler's two looks, another action opens: reserve and holds both grow by one step.
            let second: Awaited<ReturnType<typeof holds.start>> | undefined;
            const audit: CreditCacheAuditEntry[] = [];
            const reconciler = await reconcilerWith(async () => { second = await holds.start({ accountId: "acc-1", feature: "second" }); }, audit);
            expect(await reconciler.reconcileAccount("acc-1")).toEqual({ balance: "in-step", reserved: "in-step" });
            expect(audit).toEqual([]);
            expect(await cache("acc-1")).toMatchObject({ reservedMicro: STEP * 3n });
            await second!.close();
            await first.close();
        });

        it("a reserve below zero never makes credit appear: the next hold counts it as zero", async () => {
            await topUp("acc-1", eur(0.1));
            const holds = holdsWith();
            await (await holds.start({ accountId: "acc-1", feature: "seed" })).close();
            const db = await getDb();
            await db.collection("credit_accounts").updateOne({ _id: "acc-1" as never }, { $set: { reservedMicro: -eur(5) } });
            const action = await holds.start({ accountId: "acc-1", feature: "after" });
            expect(action.heldMicro).toBe(eur(0.1));
            expect(await cache("acc-1")).toMatchObject({ reservedMicro: eur(0.1) });
            await action.close();
        });
    });
});
