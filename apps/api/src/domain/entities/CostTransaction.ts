import type { CostUnits, CostRatesSnapshot, CostSourceRef, CostBasisDto } from "@andy-code-cat/contracts";

// Declarations moved to packages/contracts so the inspector can render a cost row without
// re-declaring its shape.
export type { CostUnits, CostRatesSnapshot, CostSourceRef };

/** How the row's base cost was obtained; see `CostBasisDto`. */
export type CostBasis = CostBasisDto;

/**
 * CostTransaction — immutable ledger record for every billable event, and the only place costs
 * are read from (COST_TRANSACTION_LEDGER_SPEC.md §0).
 *
 * Each event (LLM call, image generation, compute task, platform fee…) creates
 * exactly one CostTransaction.  The collection is append-only: corrections are
 * expressed as new offsetting entries, never as in-place edits.
 *
 * Cost decomposition (all EUR unless noted):
 *   base              = providerCostUsd × usdToEurRate            (costBasis "provider" / "price-table")
 *                     | flat rate × units                         (costBasis "estimate")
 *   providerCostEur   = base
 *   infraCostEur      = base × infraCostPct                       (platform infra share)
 *   platformMarkupEur = (base + infraCostEur) × markupPct + fixedFeeEur
 *   totalEur          = providerCostEur + infraCostEur + platformMarkupEur
 *
 * On an "estimate" row `providerCostUsd` is 0 and `providerCostEur` holds the flat-rate estimate of
 * what the provider would have charged — never a measured figure.
 */

export const ResourceType = {
    // LLM
    LLM_CHAT: "llm.chat",
    LLM_PREPROMPT: "llm.preprompt",
    LLM_PROMPT_OPT: "llm.prompt_opt",
    LLM_TEMPLATE_DRAFT: "llm.template_draft",
    LLM_EMBEDDING: "llm.embedding",
    LLM_BACKGROUND: "llm.background",
    LLM_DIDACTIC_KNOWLEDGE: "llm.didactic.knowledge",
    LLM_DIDACTIC_ASK: "llm.didactic.ask",
    // Image / Video
    IMAGE_GEN: "image.gen",
    IMAGE_PROMPT_OPT: "image.prompt_opt",
    IMAGE_SUGGEST: "image.suggest",
    VIDEO_GEN: "video.gen",
    // Compute / Internal
    COMPUTE_TASK: "compute.task",
    COMPUTE_GPU: "compute.gpu",
    COMPUTE_LAMBDA: "compute.lambda",
    COMPUTE_STORAGE: "compute.storage",
    // Platform fees
    PLATFORM_EXPORT: "platform.export",
    PLATFORM_DOMAIN: "platform.domain",
    PLATFORM_EVENT: "platform.event",
    PLATFORM_FIXED: "platform.fixed",
} as const;

export type ResourceType = (typeof ResourceType)[keyof typeof ResourceType];

/**
 * The resource types whose cost is a generated medium (an image, a video) rather than a text-model
 * call. Every usage view splits "AI" spend into these and the rest — one definition, read by all.
 * The text calls that serve an image (prompt optimisation, idea suggestion) are text-model calls.
 */
export const MEDIA_GENERATION_RESOURCE_TYPES: readonly ResourceType[] = [ResourceType.IMAGE_GEN, ResourceType.VIDEO_GEN];

export interface CostTransaction {
    id: string;
    txId: string;                    // human-readable "TX-YYYYMMDD-XXXXXXXX"

    /** The account that pays: the project's owner (JWT subject on the owner's own calls). */
    userId: string;
    /**
     * Who started the call. Equal to `userId` for every call the owner makes; a kiosk editor acting
     * on the owner's project is recorded here while `userId` stays the owner. Absent on rows
     * written before 2026-12-08 (read as `userId`).
     */
    actorUserId?: string;
    /** The kiosk the call ran for (KIOSK_MODE.md euro budgets). Absent outside kiosks. */
    kioskId?: string;
    /**
     * Spent for an anonymous guest of the kiosk (a guest's run or Sorprendimi proposal): the rows the
     * kiosk's guest spending cap sums. The owner's own runs inside the kiosk carry `kioskId` only.
     */
    kioskGuest?: true;
    projectId: string;

    resourceType: ResourceType;
    resourceSubtype?: string;        // e.g. model id, image size, task key

    /** Raw USD charged by third-party provider (0 if local/internal or estimated). */
    providerCostUsd: number;
    /** The base cost in EUR: the provider charge converted, or the flat-rate estimate. */
    providerCostEur: number;
    /** Infrastructure share (compute, bandwidth). */
    infraCostEur: number;
    /** Platform markup on top of provider + infra, fixed fee included. */
    platformMarkupEur: number;
    /** Total charge = providerCostEur + infraCostEur + platformMarkupEur. */
    totalEur: number;
    /** How the base was obtained. Absent on rows written before 2026-12-08. */
    costBasis?: CostBasis;

    /** Immutable snapshot of rates at creation time — for audit. */
    ratesSnapshot: CostRatesSnapshot;

    units: CostUnits;
    sourceRef: CostSourceRef;
    meta: Record<string, unknown>;

    status: "settled" | "voided";
    voidedByTxId?: string;

    createdAt: Date;
}
