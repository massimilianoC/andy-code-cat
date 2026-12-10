/**
 * Cost transaction contracts — shared DTOs for API responses consumed by the frontend.
 * All monetary values are in EUR unless noted.
 */
import type { KioskCostMonthDto } from "./kioskActivity";

export interface CostUnitsDto {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
    imageCount?: number;
    videoSeconds?: number;
    computeMs?: number;
    storageBytes?: number;
}

export interface CostSourceRefDto {
    conversationId?: string;
    messageId?: string;
    backgroundTaskId?: string;
    promptExecutionLogId?: string;
    assetId?: string;
    backgroundJobId?: string;
    exportId?: string;
    sessionId?: string;
}

/**
 * How a ledger row's base cost was obtained:
 * - "provider": the provider reported what it charged (e.g. OpenRouter `usage.cost`);
 * - "price-table": computed from the provider's published per-model prices (SiliconFlow);
 * - "estimate": nobody could say, so the platform's flat rate was applied to the units;
 * - "unknown": the attempt may have cost something nobody can measure (aborted before the response,
 *   no usage reported); recorded at €0 and kept out of every customer figure;
 * - "none": the attempt cost nothing (refused, provider error, usage reported as zero); €0 as well.
 *
 * Rows written before 2026-12-08 carry no basis until `backfill-cost-ledger-fields` fills it.
 * Customer views and statements read only billable rows: every basis except "unknown" and "none"
 * (a row with no basis counts as billable).
 */
export type CostBasisDto = "provider" | "price-table" | "estimate" | "unknown" | "none";

/**
 * How one provider attempt ended. Absent on rows written before C0: read as "succeeded", or as
 * "interrupted" when `meta.interrupted` is true.
 */
export type CostAttemptOutcomeDto = "succeeded" | "failed" | "interrupted" | "rejected";

export interface CostTransactionDto {
    id: string;
    txId: string;
    /** The account that pays: the project's owner. */
    userId: string;
    /** Who started the call: the owner, unless someone else (a kiosk editor) acted on the project. */
    actorUserId?: string;
    /** The kiosk the call ran for, when it ran for one. */
    kioskId?: string;
    /** A kiosk guest's work (a guest run or proposal), not the owner's: the guests' spending cap's rows. */
    kioskGuest?: true;
    projectId: string;
    resourceType: string;
    resourceSubtype?: string;
    providerCostUsd: number;
    providerCostEur: number;
    infraCostEur: number;
    platformMarkupEur: number;
    totalEur: number;
    costBasis?: CostBasisDto;
    /** The provider attempt this row records (one row per attempt). Absent on rows before C0. */
    attemptId?: string;
    /** How the attempt ended; absent on rows before C0 (see `CostAttemptOutcomeDto`). */
    outcome?: CostAttemptOutcomeDto;
    /** The user action (request, background run) the attempt served. */
    actionId?: string;
    /** The provider's own id of the request (OpenRouter `gen-…`, SiliconFlow `id`). */
    providerRequestId?: string;
    /** The rate-card version that priced the row (0 = environment defaults). Absent on rows before C1. */
    rateCardVersion?: number;
    /** The row's customer price in micro-credits (1 € = 100 credits = 10^8). Absent on rows before C1. */
    creditsMicro?: number;
    /** True when the row consumed the paying account's prepaid credit. Absent on rows before C1. */
    charge?: boolean;
    units: CostUnitsDto;
    sourceRef: CostSourceRefDto;
    meta: Record<string, unknown>;
    status: "settled" | "voided";
    createdAt: string;
}

export interface CostSummaryDto {
    totalEur: number;
    providerCostEur: number;
    infraCostEur: number;
    platformMarkupEur: number;
    /** The part of `totalEur` priced at the flat rate because no provider cost existed. */
    estimatedEur?: number;
    txCount: number;
}

export interface CostTypeBreakdownDto {
    resourceType: string;
    totalEur: number;
    providerCostEur: number;
    infraCostEur: number;
    platformMarkupEur: number;
    txCount: number;
}

export interface CostTrendPointDto {
    date: string;
    totalEur: number;
    txCount: number;
}

export interface ProjectCostSummaryDto {
    summary: CostSummaryDto;
    breakdown: CostTypeBreakdownDto[];
    trend: CostTrendPointDto[];
    /** On a kiosk only: its month to date against the guests' caps (KIOSK_MODE.md §11). */
    kiosk?: KioskCostMonthDto;
}

export interface UserCostSummaryDto {
    summary: CostSummaryDto;
    breakdown: CostTypeBreakdownDto[];
    trend: CostTrendPointDto[];
    topProjects: Array<{ projectId: string; totalEur: number }>;
}

export interface AdminCostDashboardDto {
    summary: CostSummaryDto;
    breakdown: CostTypeBreakdownDto[];
    trend: CostTrendPointDto[];
    topProjects: Array<{ projectId: string; totalEur: number }>;
    currentRates: CostRatesDto | null;
}

/**
 * Per-resource-type cost policy override.
 * Unset fields fall back to the global PlatformCostRates defaults.
 */
export interface ResourceTypeCostPolicyDto {
    /** Percentage markup override for this type (e.g. 0.15 = 15%). Unset = use global. */
    markupPct?: number;
    /** Infra cost share override (e.g. 0.05 = 5%). Unset = use global. */
    infraPct?: number;
    /** Fixed fee in EUR added per transaction, regardless of usage volume. */
    fixedFeeEur?: number;
    /** For LLM types: base token rate (EUR per 1 000 tokens). Unset = use global textEurPer1kTokens. */
    tokenRateEurPer1k?: number;
    /** For image / video types: base rate per generated asset (EUR). Unset = use global imageEurPerAsset / videoEurPerAsset. */
    assetRateEur?: number;
    /** When true AND the provider reports actual cost (e.g. OpenRouter), that is used as the base instead of flat-rate. */
    useProviderCost?: boolean;
    /** Informational note shown in the admin UI — not used in cost computation. */
    note?: string;
}

export interface CostRatesDto {
    /** The rate-card version these rates are (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9.2); 0 = environment defaults. */
    version?: number;
    /** From when the version prices calls. */
    effectiveFrom?: string;
    usdToEurRate: number;
    platformMarkupPct: number;
    infraCostPct: number;
    textEurPer1kTokens: number;
    imageEurPerAsset: number;
    videoEurPerAsset: number;
    computeEurPerMs: number;
    storageEurPerGbMonth: number;
    /** Per-resource-type policy overrides. Keys are ResourceType string values (e.g. "llm.chat"). */
    perType?: Record<string, ResourceTypeCostPolicyDto>;
    updatedAt: string;
    updatedByUserId?: string;
}

export interface PagedCostTransactionsDto {
    items: CostTransactionDto[];
    total: number;
    page: number;
    limit: number;
}
