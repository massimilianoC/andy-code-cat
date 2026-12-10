import { describe, expect, it, vi } from "vitest";
import { IdempotencyKeyReusedError, Wallet } from "../Wallet";
import { CreditMovementError, type CreditMovement } from "../../../domain/billing/CreditMovement";
import { microCredits, type MicroCredits } from "../../../domain/billing/Money";
import type { CreditMovementRepository } from "../../../domain/repositories/CreditMovementRepository";

const NOW = new Date("2026-12-10T10:00:00Z");

/** In memory, idempotent on movementId like the Mongo repository. */
function memoryMovements(): CreditMovementRepository & { rows: CreditMovement[] } {
    const rows: CreditMovement[] = [];
    return {
        rows,
        async append(movement) {
            const existing = rows.find((row) => row.movementId === movement.movementId);
            if (existing) return { movement: existing, created: false };
            rows.push(movement);
            return { movement, created: true };
        },
        async listByAccount(accountId, limit) {
            return rows.filter((row) => row.accountId === accountId).reverse().slice(0, limit);
        },
        async sumByAccount(accountId) {
            return microCredits(rows.filter((row) => row.accountId === accountId).reduce((sum, row) => sum + row.amountMicroCredits, 0n));
        },
        async anonymizeAccount() { return 0; },
    };
}

/** A ledger whose charged sum is computed from rows, `charge: false` ones ignored, like the Mongo aggregation. */
function ledger(rows: Array<{ userId: string; creditsMicro: number; charge?: boolean }>) {
    return {
        sumChargedCreditsMicro: vi.fn(async (userId: string): Promise<MicroCredits> => microCredits(
            rows.filter((row) => row.userId === userId && row.charge === true).reduce((sum, row) => sum + BigInt(row.creditsMicro), 0n),
        )),
    };
}

function wallet(rows: Array<{ userId: string; creditsMicro: number; charge?: boolean }> = []) {
    const movements = memoryMovements();
    const charged = ledger(rows);
    return { wallet: new Wallet({ movements, ledger: charged, now: () => NOW, paidCreditValidityYears: 100 }), movements, charged };
}

const grant = { accountId: "acc", movementId: "grant-0001", kind: "promo" as const, amount: microCredits(100_000_000n), source: "superadmin" as const, createdByUserId: "admin" };

describe("wallet", () => {
    it("balance = movements − charged ledger rows; rows with charge false (or none) are ignored", async () => {
        const { wallet: w } = wallet([
            { userId: "acc", creditsMicro: 30_000_000, charge: true },
            { userId: "acc", creditsMicro: 5_000_000, charge: false },
            { userId: "acc", creditsMicro: 7_000_000 },
            { userId: "other", creditsMicro: 1_000_000_000, charge: true },
        ]);
        await w.grant(grant);
        expect(await w.balance("acc")).toEqual({ balance: 70_000_000n, credited: 100_000_000n, charged: 30_000_000n });
    });

    it("can go below zero (no reservation in C1 minimal)", async () => {
        const { wallet: w } = wallet([{ userId: "acc", creditsMicro: 150_000_000, charge: true }]);
        await w.grant(grant);
        expect((await w.balance("acc")).balance).toBe(-50_000_000n);
    });

    it("records one movement for the same key sent twice", async () => {
        const { wallet: w, movements } = wallet();
        const first = await w.grant(grant);
        const second = await w.grant(grant);
        expect(first.created).toBe(true);
        expect(second.created).toBe(false);
        expect(movements.rows).toHaveLength(1);
        expect((await w.balance("acc")).balance).toBe(100_000_000n);
    });

    it("refuses a key reused with a different amount, kind or account", async () => {
        const { wallet: w } = wallet();
        await w.grant(grant);
        await expect(w.grant({ ...grant, amount: microCredits(1n) })).rejects.toBeInstanceOf(IdempotencyKeyReusedError);
        await expect(w.grant({ ...grant, kind: "gift" })).rejects.toBeInstanceOf(IdempotencyKeyReusedError);
        await expect(w.grant({ ...grant, accountId: "other" })).rejects.toBeInstanceOf(IdempotencyKeyReusedError);
    });

    it("checks each kind's sign", async () => {
        const { wallet: w } = wallet();
        await expect(w.grant({ ...grant, amount: microCredits(0n) })).rejects.toBeInstanceOf(CreditMovementError);
        await expect(w.grant({ ...grant, amount: microCredits(-1n) })).rejects.toBeInstanceOf(CreditMovementError);
        await expect(w.grant({ ...grant, movementId: "rev-0001", kind: "reversal", amount: microCredits(1n) })).rejects.toBeInstanceOf(CreditMovementError);
        expect((await w.grant({ ...grant, movementId: "adj-0001", kind: "adjustment", amount: microCredits(-5n) })).created).toBe(true);
    });

    it("records the paid-credit expiry (100 years), or a shorter grant validity", async () => {
        const { wallet: w } = wallet();
        const paid = await w.grant({ ...grant, kind: "topup" });
        expect(paid.movement.expiresAt.toISOString()).toBe("2126-12-10T10:00:00.000Z");
        const promo = await w.grant({ ...grant, movementId: "grant-0002", validityDays: 30 });
        expect(promo.movement.expiresAt.toISOString()).toBe("2027-01-09T10:00:00.000Z");
    });
});
