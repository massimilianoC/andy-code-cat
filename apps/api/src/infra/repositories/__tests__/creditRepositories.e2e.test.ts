/**
 * The C1 money repositories on a real mongod (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9): amounts are
 * int64 and sum exactly, movements are idempotent on their key, only charged ledger rows debit a
 * balance, rate-card versions are unique and selected by `effectiveFrom`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import type { Db } from "mongodb";
import type { MongoCreditMovementRepository as MovementsClass } from "../MongoCreditMovementRepository";
import type { MongoCostTransactionRepository as LedgerClass } from "../MongoCostTransactionRepository";
import type { MongoRateCardRepository as RateCardsClass } from "../MongoRateCardRepository";
import type { MongoSpendModeRepository as ModesClass } from "../MongoSpendModeRepository";
import { microCredits } from "../../../domain/billing/Money";
import type { CreditMovement } from "../../../domain/billing/CreditMovement";
import type { RateCardVersion } from "../../../domain/billing/RateCard";

process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = "test-access-secret-min-32-chars-!!xyz";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-min-32-chars-!!xy";
process.env.EXPORT_JWT_SECRET = "test-export-secret-min-32-chars-!!xyz";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/placeholder";

let mongod: MongoMemoryServer;
let closeDb: () => Promise<void>;
let getDb: () => Promise<Db>;
let movements: MovementsClass;
let ledger: LedgerClass;
let rateCards: RateCardsClass;
let modes: ModesClass;

const NOW = new Date("2026-12-10T10:00:00Z");

function movement(movementId: string, amount: bigint, accountId = "acc-1"): CreditMovement {
    return {
        movementId, accountId, kind: amount < 0n ? "adjustment" : "topup", amountMicroCredits: microCredits(amount),
        expiresAt: new Date("2126-12-10T10:00:00Z"), note: "hand invoice", createdAt: NOW, createdByUserId: "admin", source: "superadmin",
    };
}

function ledgerRow(attemptId: string, creditsMicro: number, charge: boolean | undefined, userId = "acc-1") {
    return {
        txId: `TX-${attemptId}`, userId, projectId: "p-1", resourceType: "llm.chat" as const,
        providerCostUsd: 0, providerCostEur: 0, infraCostEur: 0, platformMarkupEur: 0, totalEur: creditsMicro / 1e8,
        costBasis: "provider" as const, attemptId, outcome: "succeeded" as const, rateCardVersion: 1, creditsMicro,
        ...(charge !== undefined ? { charge } : {}),
        ratesSnapshot: { usdToEurRate: 0.9, platformMarkupPct: 0.1, infraCostPct: 0.05 } as never,
        units: {}, sourceRef: {}, meta: {}, status: "settled" as const,
    };
}

function rateCard(version: number, effectiveFrom: Date): RateCardVersion {
    return {
        version, effectiveFrom, createdAt: effectiveFrom, source: version === 1 ? "seed" : "superadmin",
        usdToEurRate: 0.9, platformMarkupPct: 0.1, infraCostPct: 0.05, textEurPer1kTokens: 0.005,
        imageEurPerAsset: 0.1, videoEurPerAsset: 0.2, computeEurPerMs: 0, storageEurPerGbMonth: 0,
    };
}

describe("C1 money repositories", () => {
    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        process.env.MONGODB_URI = mongod.getUri();
        ({ closeDb, getDb } = await import("../../db/mongo"));
        movements = new (await import("../MongoCreditMovementRepository")).MongoCreditMovementRepository();
        ledger = new (await import("../MongoCostTransactionRepository")).MongoCostTransactionRepository();
        rateCards = new (await import("../MongoRateCardRepository")).MongoRateCardRepository();
        modes = new (await import("../MongoSpendModeRepository")).MongoSpendModeRepository();
    });

    afterAll(async () => {
        await closeDb();
        await mongod.stop();
    });

    beforeEach(async () => {
        const db = await getDb();
        for (const name of ["credit_movements", "cost_transactions", "rate_card_versions", "account_spend_modes"]) {
            await db.collection(name).deleteMany({});
        }
    });

    it("stores movements as int64 and sums them exactly, beyond 32 bits", async () => {
        await movements.append(movement("m-1", 5_000_000_000_000n));
        await movements.append(movement("m-2", -1n));
        await movements.append(movement("m-3", 7n, "acc-2"));
        expect(await movements.sumByAccount("acc-1")).toBe(4_999_999_999_999n);
        expect(await movements.sumByAccount("nobody")).toBe(0n);
        const db = await getDb();
        expect(await db.collection("credit_movements").countDocuments({ amountMicroCredits: { $type: "long" } })).toBe(3);
    });

    it("is idempotent on the movement id: the second append returns the stored movement", async () => {
        const first = await movements.append(movement("m-1", 100n));
        const second = await movements.append({ ...movement("m-1", 999n) });
        expect(first.created).toBe(true);
        expect(second).toMatchObject({ created: false, movement: { amountMicroCredits: 100n } });
        expect(await movements.listByAccount("acc-1", 10)).toHaveLength(1);
    });

    it("lists a grant's cancel/restore chain through the partial chain index", async () => {
        await movements.ensureIndexes();
        await movements.append(movement("g-1", 100n));
        await movements.append({ ...movement("cancel:g-1:1", -100n), cancelsMovementId: "g-1", chainOf: "g-1", chainStep: 1, cancelScope: "unspent" });
        await movements.append({ ...movement("restore:g-1:1", 100n), kind: "adjustment", restoresMovementId: "cancel:g-1:1", chainOf: "g-1", chainStep: 2 });
        const chain = await movements.listChains(["g-1"]);
        expect(chain.map((m) => [m.movementId, m.chainStep]).sort()).toEqual([["cancel:g-1:1", 1], ["restore:g-1:1", 2]]);
        expect(chain.find((m) => m.chainStep === 1)).toMatchObject({ cancelsMovementId: "g-1", cancelScope: "unspent", amountMicroCredits: -100n });
        // A second movement for the same step is refused by the unique index.
        await expect(movements.append({ ...movement("other-key", -1n), chainOf: "g-1", chainStep: 1 })).rejects.toMatchObject({ code: 11000 });

        const { chainFilter } = await import("../MongoCreditMovementRepository");
        const plan = JSON.stringify(await (await getDb()).collection("credit_movements").find(chainFilter(["g-1"])).explain());
        expect(plan).toContain("credit_movements_chain_step");
        expect(plan).not.toContain("COLLSCAN");
    });

    it("anonymizes an account's movements on deletion, keeping the amounts", async () => {
        await movements.append(movement("m-1", 100n));
        expect(await movements.anonymizeAccount("acc-1")).toBe(1);
        expect(await movements.sumByAccount("acc-1")).toBe(0n);
        const stored = await (await getDb()).collection("credit_movements").findOne({ _id: "m-1" as never });
        expect(stored).toMatchObject({ accountId: "deleted-user" });
        expect(stored).not.toHaveProperty("note");
    });

    it("debits only the account's rows with charge: true", async () => {
        await ledger.create(ledgerRow("a-1", 30_000_000, true));
        await ledger.create(ledgerRow("a-2", 5_000_000, false));
        await ledger.create(ledgerRow("a-3", 7_000_000, undefined));
        await ledger.create(ledgerRow("a-4", 1_000_000, true, "acc-2"));
        expect(await ledger.sumChargedCreditsMicro("acc-1")).toBe(30_000_000n);
        expect(await ledger.sumChargedCreditsMicro("nobody")).toBe(0n);
        const row = await ledger.findById("a-1");
        expect(row).toMatchObject({ creditsMicro: 30_000_000, charge: true, rateCardVersion: 1 });
        const db = await getDb();
        expect(await db.collection("cost_transactions").countDocuments({ creditsMicro: { $type: "long" } })).toBe(4);
    });

    it("keeps one row per rate-card version and selects the highest already effective", async () => {
        expect(await rateCards.insert(rateCard(1, new Date("2026-01-01")))).toBe(true);
        expect(await rateCards.insert(rateCard(1, new Date("2026-02-01")))).toBe(false);
        await rateCards.insert(rateCard(2, new Date("2026-06-01")));
        await rateCards.insert(rateCard(3, new Date("2027-01-01")));
        expect((await rateCards.active(NOW))?.version).toBe(2);
        expect((await rateCards.latest())?.version).toBe(3);
    });

    it("reads no spend-mode record as null and stores a mode per account", async () => {
        expect(await modes.get("acc-1")).toBeNull();
        await modes.set("acc-1", "prepaid", "admin");
        await modes.set("acc-1", "blocked", "admin");
        expect(await modes.get("acc-1")).toBe("blocked");
        await modes.deleteByAccount("acc-1");
        expect(await modes.get("acc-1")).toBeNull();
    });
});
