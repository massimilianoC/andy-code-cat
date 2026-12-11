/**
 * What a unit of work may still spend, carried along it like the cost attribution
 * (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §1 rule 9).
 *
 * A background run's engine opens one before each step; the provider gateway reads it, stops a
 * streaming call that would cross it, and subtracts every attempt it writes. Outside a
 * `runWithSpendBudget` nothing is read and nothing changes: interactive calls carry no budget.
 */
import { AsyncLocalStorage } from "node:async_hooks";

export interface SpendBudget {
    /** What the work may still spend, EUR, in the ledger's own figure (total with markup). The gateway lowers it as attempts are written. */
    remainingEur: number;
    /** Set by the gateway when it stopped a stream because of this budget. */
    exhausted?: boolean;
    /**
     * Which limit stopped it: this budget (`ceiling`, the run's cost ceiling) or the paying
     * account's prepaid credit (`credit`, C2 §10.6), whichever was narrower.
     */
    exhaustedBy?: "ceiling" | "credit";
}

const storage = new AsyncLocalStorage<SpendBudget>();

/** Runs `work` with `budget` as the ambient budget of every provider call it makes. */
export function runWithSpendBudget<T>(budget: SpendBudget, work: () => T): T {
    return storage.run(budget, work);
}

/** The ambient budget, if any. */
export function currentSpendBudget(): SpendBudget | undefined {
    return storage.getStore();
}
