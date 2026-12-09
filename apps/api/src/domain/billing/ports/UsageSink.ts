/**
 * Where the provider gateway writes the one ledger row of each provider attempt (C0).
 *
 * Every attempt (a call that left for a paid provider, or a refusal before it) gets exactly one
 * immutable row, keyed by the `attemptId` the gateway chose before the call. Writing the same
 * attempt twice is not an error: the second write finds the first and succeeds without a second row,
 * which is what lets the outbox replay a row whose first write may or may not have landed.
 */

import type {
    CostBasis,
    CostRatesSnapshot,
    CostSourceRef,
    CostUnits,
    ResourceType,
} from "../../entities/CostTransaction";

/** What happened to an attempt. Absent on rows written before C0 (read as succeeded). */
export type AttemptOutcome = "succeeded" | "failed" | "interrupted" | "rejected";

/**
 * How the row's amount was obtained. Beyond the priced bases: `none` — nothing was consumed or
 * charged (a refused request, a provider error); `unknown` — the attempt may have cost something
 * nobody reported (an abort before the response). Both carry zero amounts.
 */
export type AttemptCostBasis = CostBasis | "unknown" | "none";

/** The attempt as the ledger knows it before pricing: same shape as the cost service's input. */
export interface UsageAttemptInput {
    userId: string;
    projectId: string;
    actorUserId?: string;
    kioskId?: string;
    resourceType: ResourceType;
    resourceSubtype?: string;
    providerCostUsd?: number;
    providerCostSource?: "provider" | "price-table";
    units?: CostUnits;
    sourceRef?: CostSourceRef;
    meta?: Record<string, unknown>;
}

/** One attempt priced: exactly what its ledger row says. */
export interface UsageAttemptRow {
    /** Chosen by the gateway before the call; the row's identity. */
    attemptId: string;
    outcome: AttemptOutcome;
    /** The user action the attempt served (several attempts may share one). */
    actionId: string;
    /** The provider's own id for the call (OpenRouter `gen-…`, SiliconFlow `id`). */
    providerRequestId?: string;
    input: UsageAttemptInput;
    costBasis: AttemptCostBasis;
    providerCostUsd: number;
    providerCostEur: number;
    infraCostEur: number;
    platformMarkupEur: number;
    totalEur: number;
    ratesSnapshot: CostRatesSnapshot;
}

export interface UsageSink {
    /** Writes the attempt's row; resolves once it is stored. Idempotent on `attemptId`. */
    write(row: UsageAttemptRow): Promise<void>;
}
