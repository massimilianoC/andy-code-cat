import type { CreditMovement } from "../domain/billing/CreditMovement";
import { microCredits } from "../domain/billing/Money";
import type { CreditMovementRepository } from "../domain/repositories/CreditMovementRepository";

/**
 * In-memory credit movements for unit tests: idempotent on movementId and one movement per
 * (chainOf, chainStep), like the Mongo repository and its unique indexes.
 */
export function memoryCreditMovements(): CreditMovementRepository & { rows: CreditMovement[] } {
    const rows: CreditMovement[] = [];
    return {
        rows,
        async append(movement) {
            const existing = rows.find((row) => row.movementId === movement.movementId);
            if (existing) return { movement: existing, created: false };
            if (movement.chainOf && rows.some((row) => row.chainOf === movement.chainOf && row.chainStep === movement.chainStep)) {
                throw Object.assign(new Error("duplicate chain step"), { code: 11000 });
            }
            rows.push(movement);
            return { movement, created: true };
        },
        async findById(movementId) {
            return rows.find((row) => row.movementId === movementId) ?? null;
        },
        async listChains(grantIds) {
            return rows.filter((row) => row.chainOf !== undefined && grantIds.includes(row.chainOf));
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
