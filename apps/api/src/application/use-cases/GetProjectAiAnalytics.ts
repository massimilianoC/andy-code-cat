import type { ProjectAssetRepository } from "../../domain/repositories/ProjectAssetRepository";
import type { PromptExecutionLogRepository } from "../../domain/repositories/PromptExecutionLogRepository";
import type {
    ICostTransactionRepository,
    LedgerSourceCosts,
    LedgerUsageSummary,
} from "../../domain/repositories/ICostTransactionRepository";

/**
 * Every AI usage view (project, platform, one user) in one shape.
 *
 * Costs and tokens come from the cost ledger, the single source of truth for costs
 * (COST_TRANSACTION_LEDGER_SPEC.md §0): the same rows the Costs tab, the superadmin cost dashboard
 * and the background-run cost cap read, so the views cannot disagree. Activity — how many
 * generations ran, how many images are queued or failed, what each request asked — comes from the
 * prompt-execution journal and the generated assets, which record what happened, not what it cost.
 */

export interface AiUsageRecentRequest {
    id: string;
    kind: "llm" | "image";
    status: string;
    provider: string;
    model?: string;
    createdAt: string;
    costEur: number;
    totalTokens?: number;
    promptPreview: string;
    /** The whole prompt the model received (the optimised one, when optimisation ran), to copy. */
    prompt: string;
    imageSize?: string;
    mediaResolution?: {
        resolvedCount: number;
        failedCount: number;
        degraded: boolean;
    };
}

export interface AiUsageAnalyticsResult {
    totals: {
        /** Ledger: every settled row of the scope. */
        totalCost: number;
        /** Ledger: every text-model call (generation, optimisation, classification, enrichment...). */
        llmCost: number;
        /** Ledger: image and video generation. */
        imageCost: number;
        /** Ledger: the part of `totalCost` priced at the flat rate because no provider cost existed. */
        estimatedCost: number;
        /** Ledger: tokens of every call. */
        totalTokens: number;
        /** Journal: succeeded generations. */
        llmRuns: number;
        /** Assets: generated images. */
        imageRuns: number;
        queuedImages: number;
        failedImages: number;
    };
    topModels: Array<{
        kind: "llm" | "image";
        provider: string;
        model: string;
        runs: number;
        totalCost: number;
        totalTokens?: number;
        /** Median and 90th percentile cost per call, median tokens per call. */
        medianCost?: number;
        p90Cost?: number;
        medianTokens?: number;
    }>;
    recentRequests: AiUsageRecentRequest[];
}

function clipPrompt(value: string | undefined, max = 140): string {
    const trimmed = value?.trim() ?? "";
    if (!trimmed) return "";
    return trimmed.length > max ? `${trimmed.slice(0, max - 1)}…` : trimmed;
}

/** Whole, but bounded: a prompt pasted from a document stays copyable without bloating the list. */
function fullPrompt(value: string | undefined, max = 20_000): string {
    const trimmed = value?.trim() ?? "";
    return trimmed.length > max ? trimmed.slice(0, max) : trimmed;
}

type LlmSummary = Awaited<ReturnType<PromptExecutionLogRepository["summarizeByProject"]>>;
type LlmEntry = Awaited<ReturnType<PromptExecutionLogRepository["listRecentByProject"]>>[number];
type ImageSummary = Awaited<ReturnType<ProjectAssetRepository["summarizeGenerationByProject"]>>;
type ImageEntry = Awaited<ReturnType<ProjectAssetRepository["listRecentGeneratedByProject"]>>[number];

export interface AiUsageParts {
    /** Journal activity: only `runs` is read. */
    llmSummary: Pick<LlmSummary, "runs">;
    llmRecent: LlmEntry[];
    /** Asset activity: only the counts are read. */
    imageSummary: Pick<ImageSummary, "totalImages" | "queued" | "failed">;
    imageRecent: ImageEntry[];
    /** The ledger's totals and top models of the same scope. */
    ledger: LedgerUsageSummary;
    /** The ledger's cost of each recent request, from `costsForSources`. */
    recentCosts: LedgerSourceCosts;
}

/** The ids whose cost `buildAiUsageAnalytics` looks up in the ledger. */
export function recentSourceIds(llmRecent: Array<{ id: string }>, imageRecent: Array<{ id: string }>) {
    return { promptExecutionLogIds: llmRecent.map((entry) => entry.id), assetIds: imageRecent.map((entry) => entry.id) };
}

/** One shape for every AI usage view (project, platform, user): totals, top models, latest requests. */
export function buildAiUsageAnalytics(parts: AiUsageParts, limits: { recent: number; topModels: number }): AiUsageAnalyticsResult {
    const { llmSummary, llmRecent, imageSummary, imageRecent, ledger, recentCosts } = parts;
    const recentRequests: AiUsageRecentRequest[] = [
        ...llmRecent.map((entry) => ({
            id: entry.id,
            kind: "llm" as const,
            status: entry.status,
            provider: entry.provider,
            model: entry.model,
            createdAt: entry.createdAt.toISOString(),
            // The ledger row written for this call. A call journalled before ledger rows carried
            // their journal id has none; it shows the figure its journal row recorded at the time.
            costEur: recentCosts.byPromptExecutionLogId[entry.id] ?? entry.costEstimate?.amount ?? 0,
            totalTokens: entry.usage?.totalTokens,
            promptPreview: clipPrompt(entry.inputPrompt),
            prompt: fullPrompt(entry.inputPrompt),
            mediaResolution: entry.mediaResolutionSummary
                ? {
                    resolvedCount: entry.mediaResolutionSummary.resolvedCount,
                    failedCount: entry.mediaResolutionSummary.failedCount,
                    degraded: entry.mediaResolutionSummary.degraded,
                }
                : undefined,
        })),
        ...imageRecent.map((entry) => ({
            id: entry.id,
            kind: "image" as const,
            status: entry.generationStatus ?? "ready",
            provider: entry.generationMetadata?.provider ?? "system",
            model: entry.generationMetadata?.model,
            createdAt: entry.createdAt.toISOString(),
            // A placeholder image wrote no ledger row: nothing was spent on it.
            costEur: recentCosts.byAssetId[entry.id] ?? entry.generationMetadata?.cost?.amount ?? 0,
            totalTokens: entry.generationMetadata?.tokenUsage?.totalTokens,
            promptPreview: clipPrompt(entry.generationPrompt ?? entry.label ?? entry.originalName),
            prompt: fullPrompt(entry.generationPrompt),
            imageSize: entry.generationMetadata?.imageSize,
        })),
    ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .slice(0, limits.recent);

    return {
        totals: {
            totalCost: ledger.totalEur,
            llmCost: ledger.textEur,
            imageCost: ledger.mediaEur,
            estimatedCost: ledger.estimatedEur,
            totalTokens: ledger.totalTokens,
            llmRuns: llmSummary.runs,
            imageRuns: imageSummary.totalImages,
            queuedImages: imageSummary.queued,
            failedImages: imageSummary.failed,
        },
        topModels: ledger.topModels
            .map((entry) => ({
                kind: entry.kind === "media" ? "image" as const : "llm" as const,
                provider: entry.provider,
                model: entry.model,
                runs: entry.calls,
                totalCost: entry.totalEur,
                totalTokens: entry.kind === "media" ? undefined : entry.totalTokens,
                ...(entry.medianEur !== undefined ? { medianCost: entry.medianEur } : {}),
                ...(entry.p90Eur !== undefined ? { p90Cost: entry.p90Eur } : {}),
                ...(entry.kind !== "media" && entry.medianTokens !== undefined ? { medianTokens: entry.medianTokens } : {}),
            }))
            .sort((a, b) => b.totalCost - a.totalCost || b.runs - a.runs)
            .slice(0, limits.topModels),
        recentRequests,
    };
}

type LedgerReads = Pick<ICostTransactionRepository, "usageSummary" | "costsForSources">;

export class GetProjectAiAnalytics {
    constructor(
        private readonly promptExecutionLogRepository: PromptExecutionLogRepository,
        private readonly projectAssetRepository: ProjectAssetRepository,
        private readonly costLedger: LedgerReads,
    ) { }

    async execute(projectId: string, userId: string): Promise<AiUsageAnalyticsResult> {
        const [llmSummary, llmRecent, imageSummary, imageRecent, ledger] = await Promise.all([
            this.promptExecutionLogRepository.summarizeByProject(projectId, userId),
            this.promptExecutionLogRepository.listRecentByProject(projectId, userId, 8),
            this.projectAssetRepository.summarizeGenerationByProject(projectId, userId),
            this.projectAssetRepository.listRecentGeneratedByProject(projectId, userId, 8),
            this.costLedger.usageSummary({ projectId, userId }, 8),
        ]);
        const recentCosts = await this.costLedger.costsForSources(recentSourceIds(llmRecent, imageRecent));
        return buildAiUsageAnalytics({ llmSummary, llmRecent, imageSummary, imageRecent, ledger, recentCosts }, { recent: 12, topModels: 8 });
    }
}

export class GetAdminAiAnalytics {
    constructor(
        private readonly promptExecutionLogRepository: PromptExecutionLogRepository,
        private readonly projectAssetRepository: ProjectAssetRepository,
        private readonly costLedger: LedgerReads,
    ) { }

    async execute(): Promise<AiUsageAnalyticsResult> {
        const [llmSummary, llmRecent, imageSummary, imageRecent, ledger] = await Promise.all([
            this.promptExecutionLogRepository.summarizeAll(),
            this.promptExecutionLogRepository.listRecentAll(10),
            this.projectAssetRepository.summarizeGenerationAll(),
            this.projectAssetRepository.listRecentGeneratedAll(10),
            this.costLedger.usageSummary({}, 10),
        ]);
        const recentCosts = await this.costLedger.costsForSources(recentSourceIds(llmRecent, imageRecent));
        return buildAiUsageAnalytics({ llmSummary, llmRecent, imageSummary, imageRecent, ledger, recentCosts }, { recent: 15, topModels: 10 });
    }
}
