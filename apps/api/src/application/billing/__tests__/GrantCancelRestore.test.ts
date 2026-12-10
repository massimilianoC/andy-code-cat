import { describe, expect, it, vi } from "vitest";
import { AccountCredits } from "../AccountCredits";
import { SpendModes } from "../SpendModes";
import { Wallet } from "../Wallet";
import { microCredits } from "../../../domain/billing/Money";
import { cancelAmount, grantChainState } from "../../../domain/billing/GrantChain";
import { memoryCreditMovements } from "../../../testing/memoryCreditMovements";

/**
 * Cancelling a grant is a reversible soft delete (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9.5):
 * append-only adjustments linked to the grant, a state derived from the chain, idempotent per cycle.
 */
const NOW = new Date("2026-12-10T10:00:00Z");
const EUR = 100_000_000n; // 1 € in micro-credits

function setup(chargedMicro = 0n) {
    const movements = memoryCreditMovements();
    let charged = chargedMicro;
    const wallet = new Wallet({
        movements,
        ledger: { sumChargedCreditsMicro: vi.fn(async () => microCredits(charged)) },
        now: () => NOW,
        paidCreditValidityYears: 100,
    });
    const modes = new SpendModes({
        repository: { get: async () => "prepaid", set: async () => undefined, deleteByAccount: async () => undefined },
        forcePrepaid: false,
        clock: () => 0,
    });
    const audit = vi.fn(async (_entry: { action: string }) => undefined);
    const users = { findById: vi.fn(async (id: string) => (id === "acc" ? { id: "acc" } as never : null)) };
    const credits = new AccountCredits({ users, modes, wallet, audit });
    const grant = (movementId: string, euros: bigint, extra: { source?: "superadmin" | "store" } = {}) => wallet.grant({
        accountId: "acc", movementId, kind: "gift", amount: microCredits(euros * EUR), source: extra.source ?? "superadmin", createdByUserId: "admin", note: "Benvenuto",
    });
    return { credits, wallet, movements, audit, grant, spend: (micro: bigint) => { charged += micro; } };
}

const balance = async (credits: AccountCredits) => BigInt((await credits.adminView("acc")).balanceMicroCredits);
const grantView = async (credits: AccountCredits, id: string) => (await credits.adminView("acc")).movements.find((m) => m.movementId === id)?.grant;

describe("cancel and restore a grant", () => {
    it("cancel → restore → cancel: each step a linked adjustment, the state derived from the chain, audited", async () => {
        const { credits, movements, audit, grant } = setup();
        await grant("grant-0001", 5n);

        const cancel1 = await credits.adminCancelGrant("acc", "grant-0001", { cycle: 1 }, "admin");
        expect(cancel1).toMatchObject({ created: true, balanceMicroCredits: "0", movement: { movementId: "cancel:grant-0001:1", kind: "adjustment", link: "cancel", cancelsMovementId: "grant-0001", cancelScope: "unspent", amountMicroCredits: (-5n * EUR).toString() } });
        expect(await grantView(credits, "grant-0001")).toEqual({ state: "cancelled", cancels: 1, restores: 0, cancelledMicroCredits: (5n * EUR).toString() });

        const restore1 = await credits.adminRestoreGrant("acc", "grant-0001", { cycle: 1 }, "admin");
        expect(restore1).toMatchObject({ created: true, balanceMicroCredits: (5n * EUR).toString(), movement: { movementId: "restore:grant-0001:1", link: "restore", restoresMovementId: "cancel:grant-0001:1" } });
        expect(await grantView(credits, "grant-0001")).toEqual({ state: "live", cancels: 1, restores: 1 });

        const cancel2 = await credits.adminCancelGrant("acc", "grant-0001", { cycle: 2, scope: "full" }, "admin");
        expect(cancel2.movement.movementId).toBe("cancel:grant-0001:2");
        expect(await grantView(credits, "grant-0001")).toMatchObject({ state: "cancelled", cancels: 2, restores: 1 });

        // Append-only: the grant is untouched, three movements were added.
        expect(movements.rows.map((row) => row.movementId)).toEqual(["grant-0001", "cancel:grant-0001:1", "restore:grant-0001:1", "cancel:grant-0001:2"]);
        expect(movements.rows[0]).toMatchObject({ amountMicroCredits: 5n * EUR, note: "Benvenuto" });
        expect(audit.mock.calls.map(([entry]) => entry.action)).toEqual(["admin_cancelled_credit", "admin_restored_credit", "admin_cancelled_credit"]);
    });

    it("a double click records one cancel and one restore, and audits each once", async () => {
        const { credits, movements, audit, grant } = setup();
        await grant("grant-0002", 2n);
        const [first, second] = await Promise.all([
            credits.adminCancelGrant("acc", "grant-0002", { cycle: 1 }, "admin"),
            credits.adminCancelGrant("acc", "grant-0002", { cycle: 1 }, "admin"),
        ]);
        expect([first.created, second.created].sort()).toEqual([false, true]);
        const again = await credits.adminCancelGrant("acc", "grant-0002", { cycle: 1 }, "admin");
        expect(again).toMatchObject({ created: false, movement: { movementId: "cancel:grant-0002:1" } });

        await credits.adminRestoreGrant("acc", "grant-0002", { cycle: 1 }, "admin");
        const restoreAgain = await credits.adminRestoreGrant("acc", "grant-0002", { cycle: 1 }, "admin");
        expect(restoreAgain.created).toBe(false);
        // Cancel 1 again, now that it was restored: not a replay, the state moved on.
        await expect(credits.adminCancelGrant("acc", "grant-0002", { cycle: 1 }, "admin")).rejects.toMatchObject({ statusCode: 409, code: "CREDIT_GRANT_STATE_CHANGED" });

        expect(movements.rows).toHaveLength(3);
        expect(audit).toHaveBeenCalledTimes(2);
        // Restore 1 again after cancel 2: not a replay either.
        await credits.adminCancelGrant("acc", "grant-0002", { cycle: 2 }, "admin");
        await expect(credits.adminRestoreGrant("acc", "grant-0002", { cycle: 1 }, "admin")).rejects.toMatchObject({ code: "CREDIT_GRANT_STATE_CHANGED" });
    });

    it("the default cancel takes only the unspent part, and its restore gives back exactly that", async () => {
        const { credits, grant, spend } = setup();
        await grant("grant-0003", 5n);
        spend(3n * EUR); // 3 € of the 5 € spent: 2 € left
        const cancel = await credits.adminCancelGrant("acc", "grant-0003", { cycle: 1 }, "admin");
        expect(cancel.movement.amountMicroCredits).toBe((-2n * EUR).toString());
        expect(await balance(credits)).toBe(0n);
        spend(0n);
        const restore = await credits.adminRestoreGrant("acc", "grant-0003", { cycle: 1 }, "admin");
        expect(restore.movement.amountMicroCredits).toBe((2n * EUR).toString());
        expect(await balance(credits)).toBe(2n * EUR);
    });

    it("a full cancel may take the balance below zero (the account is then refused)", async () => {
        const { credits, grant, spend } = setup();
        await grant("grant-0004", 5n);
        spend(3n * EUR);
        await credits.adminCancelGrant("acc", "grant-0004", { cycle: 1, scope: "full" }, "admin");
        expect(await balance(credits)).toBe(-3n * EUR);
    });

    it("refuses invalid transitions", async () => {
        const { credits, wallet, grant, spend } = setup();
        await grant("grant-0005", 1n);
        await grant("store-0001", 1n, { source: "store" });

        // Restore of a live grant.
        await expect(credits.adminRestoreGrant("acc", "grant-0005", { cycle: 1 }, "admin")).rejects.toMatchObject({ statusCode: 409, code: "CREDIT_GRANT_NOT_CANCELLED" });
        await credits.adminCancelGrant("acc", "grant-0005", { cycle: 1 }, "admin");
        // A second cancel without a restore.
        await expect(credits.adminCancelGrant("acc", "grant-0005", { cycle: 2 }, "admin")).rejects.toMatchObject({ statusCode: 409, code: "CREDIT_GRANT_ALREADY_CANCELLED" });
        // A cycle that skips ahead, or one from a stale view.
        await expect(credits.adminRestoreGrant("acc", "grant-0005", { cycle: 3 }, "admin")).rejects.toMatchObject({ statusCode: 409, code: "CREDIT_GRANT_STATE_CHANGED" });
        await credits.adminRestoreGrant("acc", "grant-0005", { cycle: 1 }, "admin");
        await expect(credits.adminCancelGrant("acc", "grant-0005", { cycle: 5 }, "admin")).rejects.toMatchObject({ code: "CREDIT_GRANT_STATE_CHANGED" });

        // Cancelling a cancel, a store grant, an unknown movement.
        await expect(credits.adminCancelGrant("acc", "cancel:grant-0005:1", { cycle: 1 }, "admin")).rejects.toMatchObject({ statusCode: 400, code: "CREDIT_GRANT_NOT_CANCELLABLE" });
        await expect(credits.adminCancelGrant("acc", "store-0001", { cycle: 1 }, "admin")).rejects.toMatchObject({ code: "CREDIT_GRANT_NOT_CANCELLABLE" });
        await expect(credits.adminCancelGrant("acc", "grant-none", { cycle: 1 }, "admin")).rejects.toMatchObject({ statusCode: 404 });

        // Nothing left to take back with the default scope.
        spend(5n * EUR);
        await expect(credits.adminCancelGrant("acc", "grant-0005", { cycle: 2 }, "admin")).rejects.toMatchObject({ code: "CREDIT_NOTHING_TO_CANCEL" });
        expect((await wallet.grantStates(await wallet.movements("acc"))).get("grant-0005")).toMatchObject({ state: "live", cancels: 1, restores: 1 });
    });

    it("a grant cannot take a chain key, and a foreign movement under one is never taken for the step", async () => {
        const { credits, wallet, movements, grant } = setup();
        await grant("grant-0007", 1n);
        // The server refuses the reserved prefixes (the contract does too).
        await expect(grant("cancel:grant-0007:1", 1n)).rejects.toMatchObject({ statusCode: 400, code: "CREDIT_MOVEMENT_ID_RESERVED" });
        await expect(grant("Restore:grant-0007:1", 1n)).rejects.toMatchObject({ code: "CREDIT_MOVEMENT_ID_RESERVED" });

        // A movement already stored under the key (written before the refusal existed).
        movements.rows.push({ ...movements.rows[0]!, movementId: "cancel:grant-0007:1" });
        await expect(credits.adminCancelGrant("acc", "grant-0007", { cycle: 1 }, "admin")).rejects.toMatchObject({ statusCode: 409, code: "CREDIT_CHAIN_KEY_TAKEN" });
        expect((await wallet.grantStates(await wallet.movements("acc"))).get("grant-0007")).toMatchObject({ state: "live", cancels: 0 });
    });

    it("two unspent-part cancels of different grants do not both take the same leftover", async () => {
        const { credits, grant, spend } = setup();
        await grant("grant-0008", 1n);
        await grant("grant-0009", 1n);
        spend(EUR); // 1 € left of 2 €
        const results = await Promise.allSettled([
            credits.adminCancelGrant("acc", "grant-0008", { cycle: 1 }, "admin"),
            credits.adminCancelGrant("acc", "grant-0009", { cycle: 1 }, "admin"),
        ]);
        expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
        expect(results.find((result) => result.status === "rejected")).toMatchObject({ reason: { code: "CREDIT_NOTHING_TO_CANCEL" } });
        expect(await balance(credits)).toBe(0n);
    });

    it("the customer sees the state and the linked rows, never notes", async () => {
        const { credits, grant } = setup();
        await grant("grant-0006", 1n);
        await credits.adminCancelGrant("acc", "grant-0006", { cycle: 1, note: "Errore di accredito" }, "admin");
        const mine = await credits.myCredits("acc");
        expect(mine.movements).toEqual([
            expect.objectContaining({ movementId: "cancel:grant-0006:1", link: "cancel" }),
            expect.objectContaining({ movementId: "grant-0006", grantState: "cancelled" }),
        ]);
        expect(JSON.stringify(mine)).not.toContain("Errore");
        expect(JSON.stringify(mine)).not.toContain("Benvenuto");
    });
});

describe("grant chain (domain)", () => {
    it("derives the state from the steps and computes the unspent part", () => {
        expect(grantChainState("g", [])).toEqual({ state: "live", cancels: 0, restores: 0 });
        expect(cancelAmount(500n, 200n, "unspent")).toBe(200n);
        expect(cancelAmount(500n, -50n, "unspent")).toBe(0n);
        expect(cancelAmount(500n, 900n, "unspent")).toBe(500n);
        expect(cancelAmount(500n, 0n, "full")).toBe(500n);
    });
});
