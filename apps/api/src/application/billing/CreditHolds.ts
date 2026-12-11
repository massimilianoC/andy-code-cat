/**
 * Prepaid budgets with reservation (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §1 rules 8–10, §10).
 *
 * Every paid action of a **prepaid** account holds credit before it spends it. `unlimited` accounts
 * never reach this module (the gateway does not call it for them), `blocked` ones are refused by the
 * spend gate before it.
 *
 * - **The cache.** `credit_accounts` keeps, per account, `balanceMicro` (a cache of Σ movements −
 *   Σ charged ledger rows, created lazily from those two aggregations the first time it is needed)
 *   and `reservedMicro` (Σ of what open actions hold). The ledger stays the truth:
 *   `CreditCacheReconciler` corrects a drift with an audit event, never with a movement.
 * - **The hold.** `start` opens an action (`credit_actions`) and takes a first step from what the
 *   account has free: one conditional `findOneAndUpdate` (store.reserve). The action grows its hold
 *   a step at a time (`growTo`, `extend`) while it spends: it is stopped only when an extension
 *   fails. Its lease is renewed on a timer while it is open; the sweeper (`sweepExpired`) releases
 *   the hold of an action whose process died.
 * - **Charges.** A charged ledger row written inside an open action lowers `reserved` by
 *   `min(charge, what is left of the hold)` in the same `$inc` that lowers `balance` (`applyCharge`),
 *   so the spend is not counted twice. Closing the action releases what is left.
 *
 * Every write here is a cache write: a crash between two of them leaves the cache off by at most
 * one step, in the direction of reserving too much (never of spending what is not there), and the
 * reconciler puts it back.
 */
import { randomUUID } from "crypto";
import { CREDIT_MARGIN_MICRO, DEFAULT_ACTION_LEASE_MS, DEFAULT_HOLD_STEP_MICRO, releaseForCharge } from "../../domain/billing/CreditHold";
import type { CreditAccountStore, CreditActionStore } from "../../domain/billing/ports/CreditHoldStore";
import { withinDeadline } from "./deadline";
import { SPEND_CHECK_DEADLINE_MS } from "./SpendModes";

export interface CreditHoldsDeps {
    accounts: CreditAccountStore;
    actions: CreditActionStore;
    /** The ledger's balance of the account (Wallet.balance): seeds the cache the first time. */
    ledgerBalance(accountId: string): Promise<bigint>;
    now(): Date;
    newId?(): string;
    /** One hold step (`CREDIT_HOLD_STEP_EUR`, default 0.20 €). */
    stepMicro?: bigint;
    /** Kept free below every hold and every stop (`SPEND_MARGIN_EUR`, 0.02 €). */
    marginMicro?: bigint;
    /** An action's lease (`CREDIT_ACTION_LEASE_MS`, default 2 min), renewed every third of it. */
    leaseMs?: number;
    /** Deadline of each read or write on the way to a call (money checks fail closed). */
    deadlineMs?: number;
}

export interface StartActionInput {
    accountId: string;
    feature: string;
    /** Default: a new id. A background run's is `run:<runId>:<attempt>`. */
    actionId?: string;
    ref?: Record<string, string>;
}

/** A hold could not be taken or read in time: the caller refuses the paid call (fail closed). */
export class CreditCheckError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "CreditCheckError";
    }
}

export class CreditHolds {
    readonly stepMicro: bigint;
    readonly marginMicro: bigint;
    readonly leaseMs: number;
    private readonly deadlineMs: number;
    /** The actions open in this process, by id: a charge inside one of them lowers its hold. */
    private readonly openActions = new Map<string, CreditAction>();

    constructor(private readonly deps: CreditHoldsDeps) {
        this.stepMicro = deps.stepMicro ?? DEFAULT_HOLD_STEP_MICRO;
        this.marginMicro = deps.marginMicro ?? CREDIT_MARGIN_MICRO;
        this.leaseMs = deps.leaseMs ?? DEFAULT_ACTION_LEASE_MS;
        this.deadlineMs = deps.deadlineMs ?? SPEND_CHECK_DEADLINE_MS;
    }

    /** Bounded by the money-check deadline; a timeout is a `CreditCheckError`. */
    within<T>(work: Promise<T>, what: string): Promise<T> {
        return withinDeadline(work, this.deadlineMs, what).catch((error: unknown) => {
            throw error instanceof CreditCheckError ? error : new CreditCheckError(`${what}: ${error instanceof Error ? error.message : String(error)}`);
        });
    }

    leaseFrom(now: Date): Date {
        return new Date(now.getTime() + this.leaseMs);
    }

    /**
     * Opens an action and takes its first step. The action is returned even when the account had
     * nothing free (`held === 0n`): the caller decides (the gateway refuses the call). Throws
     * `CreditCheckError` when the hold cannot be taken or read in time.
     */
    async start(input: StartActionInput): Promise<CreditAction> {
        const now = this.deps.now();
        const actionId = input.actionId ?? this.deps.newId?.() ?? randomUUID();
        await this.within(this.deps.actions.open({
            actionId,
            accountId: input.accountId,
            feature: input.feature,
            holdMicro: 0n,
            releasedMicro: 0n,
            chargedMicro: 0n,
            status: "open",
            leaseUntil: this.leaseFrom(now),
            openedAt: now,
            ...(input.ref ? { ref: input.ref } : {}),
        }), "credit action open");
        const action = new CreditAction(this, this.deps, actionId, input.accountId, input.feature);
        this.openActions.set(actionId, action);
        try {
            await action.extend();
        } catch (error) {
            await action.close().catch(() => undefined);
            throw error;
        }
        return action;
    }

    /** Takes one step for `accountId`; creates the cache from the ledger the first time. */
    async reserveStep(accountId: string): Promise<bigint> {
        const granted = await this.within(this.deps.accounts.reserve(accountId, this.stepMicro, this.marginMicro, this.deps.now()), "credit hold");
        if (granted !== null) return granted;
        const balance = await this.within(this.deps.ledgerBalance(accountId), "ledger balance");
        await this.within(this.deps.accounts.createIfAbsent(accountId, balance, this.deps.now()), "credit account create");
        return (await this.within(this.deps.accounts.reserve(accountId, this.stepMicro, this.marginMicro, this.deps.now()), "credit hold")) ?? 0n;
    }

    /** What the account has free beyond the margin, now (0 without a cache document). */
    async freeBeyondMargin(accountId: string): Promise<bigint> {
        const state = await this.within(this.deps.accounts.find(accountId), "credit account read");
        if (!state) return 0n;
        const reserved = state.reservedMicro > 0n ? state.reservedMicro : 0n; // a negative reserve counts as zero
        const free = state.balanceMicro - reserved - this.marginMicro;
        return free > 0n ? free : 0n;
    }

    /** @internal: the action ended; it no longer takes charges in this process. */
    forget(actionId: string): void {
        this.openActions.delete(actionId);
    }

    /**
     * A charged ledger row was stored (once, not on a replay): the cache follows in one `$inc`.
     * Inside an action open in this process the charge also comes off its hold; otherwise (no
     * action, or one already ended) only the balance moves. Never throws: a cache write that fails
     * leaves a drift for the reconciler, the row is stored.
     */
    async applyCharge(accountId: string, chargeMicro: bigint, creditActionId: string | undefined): Promise<void> {
        if (chargeMicro <= 0n) return;
        try {
            const action = creditActionId ? this.openActions.get(creditActionId) : undefined;
            const release = action && action.accountId === accountId ? await action.takeCharge(chargeMicro) : 0n;
            await this.deps.accounts.applyCharge(accountId, chargeMicro, release, this.deps.now());
        } catch (error) {
            console.error("[CreditHolds] cache not moved by a charge; the reconciler will correct it", {
                accountId, chargeMicro: chargeMicro.toString(), error: error instanceof Error ? error.message : String(error),
            });
        }
    }

    /** A movement was appended (once): the cached balance follows. Never throws (see applyCharge). */
    async applyMovement(accountId: string, amountMicro: bigint): Promise<void> {
        try {
            await this.deps.accounts.applyMovement(accountId, amountMicro, this.deps.now());
        } catch (error) {
            console.error("[CreditHolds] cache not moved by a movement; the reconciler will correct it", {
                accountId, amountMicro: amountMicro.toString(), error: error instanceof Error ? error.message : String(error),
            });
        }
    }

    /** Releases the holds of actions whose lease ended (their process died); returns how many. */
    async sweepExpired(limit = 200): Promise<number> {
        const now = this.deps.now();
        const ids = await this.deps.actions.listExpired(now, limit);
        let swept = 0;
        for (const id of ids) {
            const ended = await this.deps.actions.end(id, "expired", now);
            if (!ended) continue;
            const left = ended.holdMicro - ended.releasedMicro;
            if (left > 0n) await this.deps.accounts.release(ended.accountId, left, now);
            this.openActions.get(id)?.markEnded();
            this.forget(id);
            swept += 1;
            console.warn("[CreditHolds] action lease expired; its hold was released", { actionId: id, accountId: ended.accountId, releasedMicro: left.toString() });
        }
        return swept;
    }
}

/**
 * What one call of an action is spending and has not been charged for yet: its live meter, or the
 * price it holds up front (an image, a single answer, a reasoning stream). Released once the call's
 * row is written (its charge has then come off the hold).
 */
export interface CreditClaim {
    readonly micro: bigint;
    /** Raises the claim to `micro` (a claim never shrinks while the call runs). */
    raise(micro: bigint): void;
    release(): void;
}

/**
 * One open action of a prepaid account in this process. Its local figures are this process's view;
 * the action document is authoritative for what was released (every write to it is conditional on
 * the action being open, so the sweeper and this process never both release the same hold).
 */
export class CreditAction {
    /** Σ granted into the action. */
    private held = 0n;
    /** Σ given back off the account's `reserved` by charges inside the action. */
    private released = 0n;
    private ended = false;
    /** An extension failed: the account has nothing more to give. */
    exhausted = false;
    private readonly renewTimer: ReturnType<typeof setInterval>;
    private extending: Promise<boolean> | null = null;
    /**
     * The calls in flight inside this action and what each is spending, uncharged: concurrent calls
     * of one action compare their **sum** with the hold, never each its own meter (review B2).
     */
    private readonly claims = new Set<{ micro: bigint }>();

    constructor(
        private readonly holds: CreditHolds,
        private readonly deps: CreditHoldsDeps,
        readonly id: string,
        readonly accountId: string,
        readonly feature: string,
    ) {
        this.renewTimer = setInterval(() => { void this.renew(); }, Math.max(1_000, Math.floor(holds.leaseMs / 3)));
        this.renewTimer.unref?.();
    }

    get isOpen(): boolean {
        return !this.ended;
    }

    get heldMicro(): bigint {
        return this.held;
    }

    /** What the hold still covers: granted − what charges took off it. */
    get remainingMicro(): bigint {
        return this.held - this.released;
    }

    /** Σ of what the calls in flight are spending and has not been charged yet. */
    get inFlightMicro(): bigint {
        let sum = 0n;
        for (const claim of this.claims) sum += claim.micro;
        return sum;
    }

    /** How many calls of this action are in flight. */
    get inFlightCount(): number {
        return this.claims.size;
    }

    /** The hold left once the calls in flight are paid: what one more call may still count on. */
    get uncommittedMicro(): bigint {
        return this.remainingMicro - this.inFlightMicro;
    }

    /** Registers one call in flight, spending `micro` so far. */
    claim(micro = 0n): CreditClaim {
        const entry = { micro: micro > 0n ? micro : 0n };
        this.claims.add(entry);
        return {
            get micro() { return entry.micro; },
            raise: (value: bigint) => { if (value > entry.micro) entry.micro = value; },
            release: () => { this.claims.delete(entry); },
        };
    }

    /** Grows the hold until it covers the calls in flight plus `extraMicro`; false when it cannot. */
    async cover(extraMicro: bigint): Promise<boolean> {
        while (this.uncommittedMicro < extraMicro) {
            if (!(await this.extend())) return this.uncommittedMicro >= extraMicro;
        }
        return true;
    }

    /**
     * Grows the hold by one step. False when the account has no more than the margin free (or the
     * action ended): that is the only reason to stop a paid call for credit. Concurrent calls share
     * one extension.
     */
    extend(): Promise<boolean> {
        if (!this.extending) {
            this.extending = this.extendOnce().finally(() => { this.extending = null; });
        }
        return this.extending;
    }

    private async extendOnce(): Promise<boolean> {
        if (this.ended) return false;
        const granted = await this.holds.reserveStep(this.accountId);
        if (granted <= 0n) {
            this.exhausted = true;
            return false;
        }
        const now = this.deps.now();
        const added = await this.holds.within(this.deps.actions.addHold(this.id, granted, this.holds.leaseFrom(now)), "credit action hold")
            .catch((error: unknown) => {
                // Ambiguous (a timeout, a lost reply): the step may be on the action document already.
                // Releasing it here, and again at close or sweep, would release it twice and leave
                // `reservedMicro` too low (review should-fix 1). The action is abandoned instead: it is
                // no longer renewed or closed by this process, so the sweeper ends it when its lease
                // passes and releases what its document holds; a step that never reached the document
                // is put right by the reconciler (reserved against the open holds).
                this.exhausted = true;
                this.markEnded();
                throw error;
            });
        if (!added) {
            // The action ended meanwhile (swept): the step goes back to the account.
            await this.deps.accounts.release(this.accountId, granted, now).catch(() => undefined);
            this.markEnded();
            return false;
        }
        this.held += granted;
        return true;
    }

    /** Grows the hold until it covers `needMicro`; false when it cannot. */
    async growTo(needMicro: bigint): Promise<boolean> {
        while (this.remainingMicro < needMicro) {
            if (!(await this.extend())) return this.remainingMicro >= needMicro;
        }
        return true;
    }

    /**
     * What this action can still reach for one call: its hold left, plus what the account has free
     * beyond the margin now (one read). Used to clamp `max_tokens` of a stream that grows its hold.
     */
    async reachableMicro(): Promise<bigint> {
        if (this.ended) return 0n;
        return this.uncommittedMicro + await this.holds.freeBeyondMargin(this.accountId);
    }

    /** @internal: a charge of this action was stored; returns what comes off the account's `reserved`. */
    async takeCharge(chargeMicro: bigint): Promise<bigint> {
        if (this.ended) return 0n;
        const release = releaseForCharge(chargeMicro, this.remainingMicro);
        this.released += release;
        const recorded = await this.deps.actions.recordCharge(this.id, chargeMicro, release);
        if (!recorded) {
            // Ended meanwhile (swept): the sweeper already released the whole hold that was left.
            this.released -= release;
            this.markEnded();
            return 0n;
        }
        return release;
    }

    private async renew(): Promise<void> {
        if (this.ended) return;
        try {
            const renewed = await this.deps.actions.renew(this.id, this.holds.leaseFrom(this.deps.now()));
            if (!renewed) this.markEnded();
        } catch (error) {
            console.warn("[CreditHolds] action lease not renewed", { actionId: this.id, error: error instanceof Error ? error.message : String(error) });
        }
    }

    /** @internal */
    markEnded(): void {
        this.ended = true;
        clearInterval(this.renewTimer);
        this.holds.forget(this.id);
    }

    /** Ends the action and gives back what is left of its hold. Idempotent. */
    async close(): Promise<void> {
        if (this.ended) return;
        this.markEnded();
        const now = this.deps.now();
        const before = await this.deps.actions.end(this.id, "closed", now);
        if (!before) return;
        const left = before.holdMicro - before.releasedMicro;
        if (left > 0n) await this.deps.accounts.release(this.accountId, left, now);
    }
}
