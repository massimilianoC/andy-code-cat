/**
 * Where prepaid holds live (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §10): one cache document per
 * account and one document per open action. Both are **mutable by design** and both are caches of
 * the truth, which stays the ledger (`credit_movements` − charged `cost_transactions` rows):
 *
 * - the account's `balanceMicro` is moved with `$inc` by the same code path that writes a movement
 *   or a charged ledger row; a reconciler corrects it when it drifts (with an audit event, never a
 *   movement);
 * - `reservedMicro` is the sum of the holds of the account's open actions.
 *
 * Amounts are micro-credits, int64 in the store.
 */

export interface CreditAccountState {
    accountId: string;
    /** Cache of Σ movements − Σ charged ledger rows. */
    balanceMicro: bigint;
    /** Σ of what the account's open actions hold and have not yet charged or released. */
    reservedMicro: bigint;
    updatedAt: Date;
}

export interface CreditAccountStore {
    find(accountId: string): Promise<CreditAccountState | null>;
    /**
     * Creates the account's cache with `balanceMicro` (the ledger's figure) and nothing reserved,
     * unless it exists; returns what is stored either way.
     */
    createIfAbsent(accountId: string, balanceMicro: bigint, now: Date): Promise<CreditAccountState>;
    /**
     * THE hold: ONE conditional `findOneAndUpdate` with a pipeline update, no read before it and no
     * version filter. Matches only while `balance − reserved > marginMicro`, and then adds
     * `min(balance − reserved, stepMicro)` to `reserved`.
     * Returns what was granted; `0n` when the account has no more than the margin free; `null` when
     * the account has no cache document yet.
     */
    reserve(accountId: string, stepMicro: bigint, marginMicro: bigint, now: Date): Promise<bigint | null>;
    /** `reserved −= amount` (a hold given back). No document → nothing. */
    release(accountId: string, amountMicro: bigint, now: Date): Promise<void>;
    /** One `$inc`: `balance −= charge`, `reserved −= release`. No document → nothing (the ledger has it). */
    applyCharge(accountId: string, chargeMicro: bigint, releaseMicro: bigint, now: Date): Promise<void>;
    /** `balance += amount` (a movement was appended). No document → nothing. */
    applyMovement(accountId: string, amountMicro: bigint, now: Date): Promise<void>;
    /** Sets `balanceMicro` to `value` only while it still is `expected`; true when written. */
    correctBalance(accountId: string, expected: bigint, value: bigint, now: Date): Promise<boolean>;
    /** Sets `reservedMicro` to `value` only while it still is `expected`; true when written. */
    correctReserved(accountId: string, expected: bigint, value: bigint, now: Date): Promise<boolean>;
    /** Account ids with a cache document, in id order, after `afterId`. */
    listAccountIds(afterId: string | null, limit: number): Promise<string[]>;
}

export type CreditActionStatus = "open" | "closed" | "expired";

export interface CreditActionRecord {
    actionId: string;
    accountId: string;
    /** What the action is ("generation", "vibe.classify", "background-run", …). */
    feature: string;
    /** Σ granted into the action from the account's free credit. */
    holdMicro: bigint;
    /** Σ given back off the account's `reserved` (by charges inside the action and by its close). */
    releasedMicro: bigint;
    /** Σ of the charged rows written inside the action. */
    chargedMicro: bigint;
    status: CreditActionStatus;
    /** Renewed while the action runs; past it the sweeper releases the hold. */
    leaseUntil: Date;
    openedAt: Date;
    closedAt?: Date;
    /** What the action belongs to (a background run), for the operator. */
    ref?: Record<string, string>;
}

export interface CreditActionStore {
    open(record: CreditActionRecord): Promise<void>;
    /** `hold += amount` and the lease moved, only while the action is open; false otherwise. */
    addHold(actionId: string, amountMicro: bigint, leaseUntil: Date): Promise<boolean>;
    /** `charged += charge`, `released += release`, only while the action is open; false otherwise. */
    recordCharge(actionId: string, chargeMicro: bigint, releaseMicro: bigint): Promise<boolean>;
    /** Moves the lease, only while the action is open; false otherwise. */
    renew(actionId: string, leaseUntil: Date): Promise<boolean>;
    /**
     * Ends an open action (`closed`, or `expired` by the sweeper: only while its lease has ended
     * before `now`) in one conditional update that also counts what it still held as released, and
     * returns it as it was just before (so `hold − released` is what the caller gives back to the
     * account). Null when it was not open (or, for `expired`, when its lease was renewed).
     */
    end(actionId: string, status: Exclude<CreditActionStatus, "open">, now: Date): Promise<CreditActionRecord | null>;
    /** Ids of open actions whose lease ended before `now`. */
    listExpired(now: Date, limit: number): Promise<string[]>;
    /** How many actions of the account are open. */
    countOpen(accountId: string): Promise<number>;
    /** Σ (hold − released) of the account's open actions: what its cached reserve should be. */
    sumOpenHolds(accountId: string): Promise<bigint>;
}
