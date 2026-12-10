/**
 * Where the provider gateway writes the one ledger row of each provider attempt (C0).
 *
 * Every attempt (a call that left for a paid provider, or a refusal before it) gets exactly one
 * immutable row, keyed by the `attemptId` the gateway chose before the call. Writing the same
 * attempt twice is not an error: the second write finds the first and succeeds without a second row,
 * which is what lets the outbox replay a row whose first write may or may not have landed.
 */

import type {
    AttemptOutcome,
    CostBasis,
    CostRatesSnapshot,
    CostSourceRef,
    CostUnits,
    ResourceType,
} from "../../entities/CostTransaction";

/** The attempt as the ledger knows it before pricing: the cost service's input, identity included. */
export interface UsageAttemptInput {
    userId: string;
    projectId: string;
    actorUserId?: string;
    kioskId?: string;
    resourceType: ResourceType;
    resourceSubtype?: string;
    providerCostUsd?: number;
    providerCostSource?: "provider" | "price-table";
    forcedBasis?: "none" | "unknown";
    units?: CostUnits;
    sourceRef?: CostSourceRef;
    meta?: Record<string, unknown>;
    /** Chosen by the gateway before the call; the row's identity. */
    attemptId: string;
    outcome: AttemptOutcome;
    /** The user action the attempt served (several attempts may share one). */
    actionId: string;
    /** The provider's own id for the call (OpenRouter `gen-…`, SiliconFlow `id`). */
    providerRequestId?: string;
    /** When the attempt happened: the row's time, kept on a replay. */
    occurredAt?: Date;
    /** The row consumes the paying account's prepaid credit (domain/billing/WhoPays.ts). */
    charge?: boolean;
    /**
     * The prepaid credit action the attempt spent from (C2): a charged row written while it is open
     * also comes off its hold. Not a ledger column (the row's `meta` carries it for the operator).
     */
    creditActionId?: string;
}

/** One attempt priced: exactly what its ledger row says. */
export interface UsageAttemptRow {
    input: UsageAttemptInput;
    costBasis: CostBasis;
    providerCostUsd: number;
    providerCostEur: number;
    infraCostEur: number;
    platformMarkupEur: number;
    totalEur: number;
    ratesSnapshot: CostRatesSnapshot;
    /** The rate-card version that priced it (0 = environment defaults); absent on rows spooled before C1. */
    rateCardVersion?: number;
    /** The customer price in micro-credits, from the unrounded price; absent on rows spooled before C1. */
    creditsMicro?: number;
}

export interface UsageSink {
    /** Writes the attempt's row; resolves once it is stored, rejects when it is not. Idempotent on `input.attemptId`. */
    write(row: UsageAttemptRow): Promise<void>;
}
