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
 * - **Reserved.** With no open action on the account, nothing can be reserved: a `reservedMicro`
 *   left above zero (a process that died between two cache writes) is reset to zero the same way,
 *   with an audit event. While actions are open the sweeper releases expired holds instead.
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
    actions: Pick<CreditActionStore, "countOpen">;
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

type Measurement = { cached: bigint; ledger: bigint; reserved: bigint } | null;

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

    /** One account: the balance against the ledger, then a reserve left with no open action. */
    async reconcileAccount(accountId: string): Promise<{ balance: "in-step" | "corrected" | "unconfirmed"; reserved: "in-step" | "reset" }> {
        const balance = await this.reconcileBalance(accountId);
        const reserved = await this.reconcileReserved(accountId);
        return { balance, reserved };
    }

    /** The cache and the ledger, read with the cache unchanged on both sides of the aggregation; null when it moved. */
    private async measure(accountId: string): Promise<Measurement> {
        const before = await this.deps.accounts.find(accountId);
        if (!before) return null;
        const ledger = await this.deps.ledgerBalance(accountId);
        const after = await this.deps.accounts.find(accountId);
        if (!after || after.balanceMicro !== before.balanceMicro) return null;
        return { cached: after.balanceMicro, ledger, reserved: after.reservedMicro };
    }

    private async reconcileBalance(accountId: string): Promise<"in-step" | "corrected" | "unconfirmed"> {
        const first = await this.measure(accountId);
        if (first && first.cached === first.ledger) return "in-step";
        await this.sleep(this.confirmDelayMs);
        const second = await this.measure(accountId);
        if (!first || !second) return "unconfirmed";
        if (second.cached === second.ledger) return "in-step";
        if (second.ledger - second.cached !== first.ledger - first.cached) return "unconfirmed";
        const corrected = await this.deps.accounts.correctBalance(accountId, second.cached, second.ledger, this.deps.now());
        if (!corrected) return "unconfirmed";
        await this.deps.audit({
            actorUserId: CREDIT_RECONCILER_ACTOR,
            action: "system_corrected_credit_cache",
            targetUserId: accountId,
            metadata: {
                field: "balanceMicro",
                oldValue: second.cached.toString(),
                newValue: second.ledger.toString(),
                reason: "cache differed from the ledger (Σ movements − Σ charged rows) on two measurements",
            },
        }).catch((error: unknown) => console.error("[credit-reconciler] audit event not written", { accountId, error: error instanceof Error ? error.message : String(error) }));
        console.warn("[credit-reconciler] cached balance corrected from the ledger", { accountId, oldValue: second.cached.toString(), newValue: second.ledger.toString() });
        return "corrected";
    }

    private async reconcileReserved(accountId: string): Promise<"in-step" | "reset"> {
        const state = await this.deps.accounts.find(accountId);
        if (!state || state.reservedMicro === 0n) return "in-step";
        if (await this.deps.actions.countOpen(accountId) > 0) return "in-step";
        // Conditional on the value read: an action that opened since has moved it, and the reset is skipped.
        const reset = await this.deps.accounts.correctReserved(accountId, state.reservedMicro, 0n, this.deps.now());
        if (!reset) return "in-step";
        await this.deps.audit({
            actorUserId: CREDIT_RECONCILER_ACTOR,
            action: "system_corrected_credit_cache",
            targetUserId: accountId,
            metadata: {
                field: "reservedMicro",
                oldValue: state.reservedMicro.toString(),
                newValue: "0",
                reason: "credit reserved with no open action (a process ended between two cache writes)",
            },
        }).catch((error: unknown) => console.error("[credit-reconciler] audit event not written", { accountId, error: error instanceof Error ? error.message : String(error) }));
        console.warn("[credit-reconciler] reserved credit with no open action reset", { accountId, oldValue: state.reservedMicro.toString() });
        return "reset";
    }
}
