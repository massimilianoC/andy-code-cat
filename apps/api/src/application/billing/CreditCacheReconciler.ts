/**
 * Puts the prepaid cache back on the ledger (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §10.1): the
 * ledger is the truth, `credit_accounts` is a cache of it.
 *
 * - **Balance.** For each cached account, the cache is compared with the ledger's aggregation
 *   (Σ movements − Σ charged rows). A difference must be **stable** before it is corrected: it is
 *   measured twice, `confirmDelayMs` apart, with the cache unchanged across each measurement and the
 *   same difference both times — a charge whose row is stored and whose `$inc` is a few milliseconds
 *   behind is not a drift. The correction sets the cached balance only while it still holds the value
 *   measured (one conditional write) and records an audit event (old value, new value, reason,
 *   actor). It **never writes a movement**: adjustments are only for corrections an admin decides.
 * - **Reserved.** The cached reserve must equal what the account's open actions hold (Σ hold −
 *   released). A difference (a process that died between two cache writes, a step whose write was
 *   ambiguous) is corrected the same way: stable on two measurements, conditional write, audit
 *   event. The sweeper releases the holds of expired actions; this only fixes the cache.
 *
 * Run by the worker on a timer and by the operator script `scripts/reconcile-credit-cache.ts`.
 */
import type { CreditAccountStore, CreditActionStore } from "../../domain/billing/ports/CreditHoldStore";

export interface CreditCacheAuditEntry {
    actorUserId: string;
    action: "system_corrected_credit_cache";
    targetUserId: string;
    metadata: Record<string, unknown>;
}

export interface CreditCacheReconcilerDeps {
    accounts: CreditAccountStore;
    actions: Pick<CreditActionStore, "sumOpenHolds">;
    ledgerBalance(accountId: string): Promise<bigint>;
    now(): Date;
    audit(entry: CreditCacheAuditEntry): Promise<void>;
    /** Between the two measurements of a drift (default 5 s). */
    confirmDelayMs?: number;
    sleep?(ms: number): Promise<void>;
}

export interface CreditReconcileReport {
    accounts: number;
    balanceCorrected: number;
    reservedReset: number;
    /** Differences seen once and not confirmed (moving, or gone by the second look). */
    unconfirmed: number;
    failed: number;
}

/** The actor of the reconciler's audit events. */
export const CREDIT_RECONCILER_ACTOR = "system:credit-reconciler";

type Measurement = {
    cached: bigint;
    ledger: bigint;
    balanceStable: boolean;
    reserved: bigint;
    openHolds: bigint;
    reservedStable: boolean;
} | null;

export class CreditCacheReconciler {
    private readonly confirmDelayMs: number;
    private readonly sleep: (ms: number) => Promise<void>;

    constructor(private readonly deps: CreditCacheReconcilerDeps) {
        this.confirmDelayMs = deps.confirmDelayMs ?? 5_000;
        this.sleep = deps.sleep ?? ((ms) => new Promise((resolve) => { setTimeout(resolve, ms).unref?.(); }));
    }

    /** Every cached account, a page at a time. */
    async run(pageSize = 200): Promise<CreditReconcileReport> {
        const report: CreditReconcileReport = { accounts: 0, balanceCorrected: 0, reservedReset: 0, unconfirmed: 0, failed: 0 };
        let after: string | null = null;
        for (;;) {
            const ids = await this.deps.accounts.listAccountIds(after, pageSize);
            if (ids.length === 0) break;
            for (const accountId of ids) {
                report.accounts += 1;
                try {
                    const result = await this.reconcileAccount(accountId);
                    if (result.balance === "corrected") report.balanceCorrected += 1;
                    if (result.balance === "unconfirmed") report.unconfirmed += 1;
                    if (result.reserved === "reset") report.reservedReset += 1;
                } catch (error) {
                    report.failed += 1;
                    console.error("[credit-reconciler] account not reconciled", { accountId, error: error instanceof Error ? error.message : String(error) });
                }
            }
            after = ids[ids.length - 1]!;
            if (ids.length < pageSize) break;
        }
        return report;
    }

    /**
     * One account: the cached balance against the ledger, the cached reserve against what its open
     * actions hold. Each field is corrected only when it differs by the same amount on two
     * measurements `confirmDelayMs` apart, the cache unchanged around each (review should-fix 2: an
     * action ended a moment before its account was released is not a drift).
     */
    async reconcileAccount(accountId: string): Promise<{ balance: "in-step" | "corrected" | "unconfirmed"; reserved: "in-step" | "reset" }> {
        const first = await this.measure(accountId);
        if (first && first.balanceStable && first.cached === first.ledger && first.reservedStable && first.reserved === first.openHolds) {
            return { balance: "in-step", reserved: "in-step" };
        }
        await this.sleep(this.confirmDelayMs);
        const second = await this.measure(accountId);
        const balance = await this.settleBalance(accountId, first, second);
        const reserved = await this.settleReserved(accountId, first, second);
        return { balance, reserved };
    }

    /**
     * The cache, the ledger and the open holds, with the cache read on both sides of the aggregations:
     * a field that moved meanwhile is not stable and is not judged on this measurement.
     */
    private async measure(accountId: string): Promise<Measurement> {
        const before = await this.deps.accounts.find(accountId);
        if (!before) return null;
        const [ledger, openHolds] = await Promise.all([this.deps.ledgerBalance(accountId), this.deps.actions.sumOpenHolds(accountId)]);
        const after = await this.deps.accounts.find(accountId);
        if (!after) return null;
        return {
            cached: after.balanceMicro,
            ledger,
            balanceStable: after.balanceMicro === before.balanceMicro,
            reserved: after.reservedMicro,
            openHolds,
            reservedStable: after.reservedMicro === before.reservedMicro,
        };
    }

    private async settleBalance(accountId: string, first: Measurement, second: Measurement): Promise<"in-step" | "corrected" | "unconfirmed"> {
        if (second?.balanceStable && second.cached === second.ledger) return "in-step";
        if (!first?.balanceStable || !second?.balanceStable) return "unconfirmed";
        if (second.ledger - second.cached !== first.ledger - first.cached) return "unconfirmed";
        const corrected = await this.deps.accounts.correctBalance(accountId, second.cached, second.ledger, this.deps.now());
        if (!corrected) return "unconfirmed";
        await this.audit(accountId, "balanceMicro", second.cached, second.ledger, "cache differed from the ledger (Σ movements − Σ charged rows) on two measurements");
        console.warn("[credit-reconciler] cached balance corrected from the ledger", { accountId, oldValue: second.cached.toString(), newValue: second.ledger.toString() });
        return "corrected";
    }

    private async settleReserved(accountId: string, first: Measurement, second: Measurement): Promise<"in-step" | "reset"> {
        if (!first?.reservedStable || !second?.reservedStable) return "in-step";
        if (second.reserved === second.openHolds) return "in-step";
        // Both values, not only their difference, must hold still between the two measurements:
        // otherwise two different actions caught in the same kind of gap (e.g. reserve → addHold)
        // would read as a stable drift and the reset would undercount a pending hold.
        if (second.reserved !== first.reserved || second.openHolds !== first.openHolds) return "in-step";
        // Conditional on the value read: an action that moved it since makes the write a no-op.
        const reset = await this.deps.accounts.correctReserved(accountId, second.reserved, second.openHolds, this.deps.now());
        if (!reset) return "in-step";
        await this.audit(accountId, "reservedMicro", second.reserved, second.openHolds, "reserve differed from what the open actions hold (Σ hold − released) on two measurements: a process ended between two cache writes");
        console.warn("[credit-reconciler] reserved credit set to what the open actions hold", { accountId, oldValue: second.reserved.toString(), newValue: second.openHolds.toString() });
        return "reset";
    }

    private async audit(accountId: string, field: "balanceMicro" | "reservedMicro", oldValue: bigint, newValue: bigint, reason: string): Promise<void> {
        await this.deps.audit({
            actorUserId: CREDIT_RECONCILER_ACTOR,
            action: "system_corrected_credit_cache",
            targetUserId: accountId,
            metadata: { field, oldValue: oldValue.toString(), newValue: newValue.toString(), reason },
        }).catch((error: unknown) => console.error("[credit-reconciler] audit event not written", { accountId, error: error instanceof Error ? error.message : String(error) }));
    }
}
