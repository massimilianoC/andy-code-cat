/**
 * Cancelling and restoring a grant (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9.5): a reversible soft
 * delete written as append-only movements.
 *
 * - Cancel n of grant G: a negative `adjustment` `cancel:<G>:<n>` with `cancelsMovementId = G`.
 * - Restore n: a positive `adjustment` `restore:<G>:<n>` with `restoresMovementId = cancel:<G>:<n>`,
 *   giving back exactly what cancel n removed.
 *
 * Both carry `chainOf = G` and `chainStep` (cancel n = 2n−1, restore n = 2n). A unique index on
 * (chainOf, chainStep) holds one movement per step, and the step's parity is its action, so only a
 * live grant can be cancelled and only a cancelled one restored, whatever the timing of two requests.
 * The grant's state is derived from its chain; nothing is updated.
 */
import { CREDIT_CANCEL_SCOPES, type CreditCancelScopeDto, type CreditGrantStateDto } from "@andy-code-cat/contracts";
import type { CreditMovement } from "./CreditMovement";

export type GrantState = CreditGrantStateDto;
export type CreditCancelScope = CreditCancelScopeDto;
export { CREDIT_CANCEL_SCOPES };

export interface GrantChainState {
    state: GrantState;
    /** Cancels recorded so far; the next cancel is number `cancels + 1`. */
    cancels: number;
    restores: number;
    /** While cancelled: the cancel in force (its amount is negative). */
    activeCancel?: CreditMovement;
}

export const cancelMovementId = (grantId: string, cycle: number) => `cancel:${grantId}:${cycle}`;
export const restoreMovementId = (grantId: string, cycle: number) => `restore:${grantId}:${cycle}`;
export const cancelStep = (cycle: number) => 2 * cycle - 1;
export const restoreStep = (cycle: number) => 2 * cycle;

/** A grant a superadmin may cancel: written by hand, positive, not itself a cancel or a restore. */
export function isCancellableGrant(movement: CreditMovement): boolean {
    return movement.source === "superadmin" && movement.amountMicroCredits > 0n && !movement.chainOf;
}

/** The grant's state from its chain movements (any order). */
export function grantChainState(grantId: string, chain: readonly CreditMovement[]): GrantChainState {
    const steps = chain.filter((movement) => movement.chainOf === grantId && typeof movement.chainStep === "number");
    const cancels = steps.filter((movement) => movement.chainStep! % 2 === 1);
    const restores = steps.filter((movement) => movement.chainStep! % 2 === 0);
    if (cancels.length > restores.length) {
        const activeCancel = cancels.reduce((last, movement) => (movement.chainStep! > last.chainStep! ? movement : last));
        return { state: "cancelled", cancels: cancels.length, restores: restores.length, activeCancel };
    }
    return { state: "live", cancels: cancels.length, restores: restores.length };
}

/**
 * The credit a cancel takes away: the whole grant (`full`), or only what is left of it (`unspent`,
 * the default): min(grant, balance floored at 0). Zero means there is nothing left to cancel.
 */
export function cancelAmount(grantAmount: bigint, balance: bigint, scope: CreditCancelScope): bigint {
    if (scope === "full") return grantAmount;
    const available = balance > 0n ? balance : 0n;
    return available < grantAmount ? available : grantAmount;
}
