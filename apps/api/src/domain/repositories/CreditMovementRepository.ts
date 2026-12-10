import type { CreditMovement } from "../billing/CreditMovement";
import type { MicroCredits } from "../billing/Money";

/**
 * The account's credit movements (`credit_movements`, ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9.5).
 * Append-only: movements are inserted, never updated or deleted, except by `anonymizeAccount`
 * (account deletion, rule 12). The static test `ledgerAppendOnly.test.ts` holds it.
 */
export interface CreditMovementRepository {
    /**
     * Inserts the movement under its `movementId`. Idempotent: when the id exists already the stored
     * movement is returned with `created: false` and nothing is written.
     */
    append(movement: CreditMovement): Promise<{ movement: CreditMovement; created: boolean }>;
    findById(movementId: string): Promise<CreditMovement | null>;
    /** The cancels and restores of these grants (`chainOf` in `grantIds`), any order. */
    listChains(grantIds: readonly string[]): Promise<CreditMovement[]>;
    /** Newest first. */
    listByAccount(accountId: string, limit: number): Promise<CreditMovement[]>;
    /** Σ `amountMicroCredits` of the account's movements (0 when it has none). */
    sumByAccount(accountId: string): Promise<MicroCredits>;
    /** Account deletion: `accountId` → the deleted-user marker, notes cleared; amounts kept. */
    anonymizeAccount(accountId: string): Promise<number>;
}
