import { call, ApiError, getValidAccessToken, refreshAccessToken } from "./call";
import type { RereadWebReferenceResponse, WebReferenceSummaryDto } from "@andy-code-cat/contracts";

export interface DocumentBriefDto {
    documentType: string;
    detectedTitle: string | null;
    detectedBrandName: string | null;
    purposeSentence: string;
    contentSummary: string;
    mainArgumentOrValue: string | null;
    structureSummary: string | null;
    keyMessages: string[];
    toneLabel: string;
    targetAudience: string | null;
    ctaText: string | null;
    primaryTopics: string[];
    contentLanguage: string;
    suggestedStyleRole: string;
}

export interface ImageDesignSignalsDto {
    imageCategory: string;
    hasText: boolean;
    detectedTextSnippet: string | null;
    hasLogo: boolean;
    hasPeople: boolean;
    hasProduct: boolean;
    layoutStyle: string | null;
    aspectRatioLabel: string | null;
    suggestedWebUse: string[];
    suggestedStyleRole: string;
}

export interface ProjectAssetDto {
    id: string;
    projectId: string;
    scope: "project" | "user" | "global";
    originalName: string;
    mimeType: string;
    fileSize: number;
    source: "user_upload" | "url_reference" | "platform_generated";
    label?: string;
    useInProject?: boolean;
    styleRole?: "inspiration" | "material" | "logo" | "background" | "icon" | "watermark" | "reference";
    descriptionText?: string;
    externalUrl?: string;
    generationStatus?: "queued" | "ready" | "failed";
    generationPrompt?: string;
    generationMetadata?: {
        provider: string;
        model?: string;
        imageSize?: string;
        numInferenceSteps?: number;
        requestedAt: string;
        completedAt?: string;
        latencyMs?: number;
        revisedPrompt?: string;
        finishReason?: string;
        providerRequestId?: string;
        sourceUrl?: string;
        outputMimeType?: string;
        width?: number;
        height?: number;
        conversationId?: string;
        sourceMessageId?: string;
        parentSnapshotId?: string;
        mediaKey?: string;
        semanticQuery?: string;
        resolutionRoute?: string;
        fallbackUsed?: boolean;
        tokenUsage?: {
            promptTokens?: number;
            completionTokens?: number;
            totalTokens?: number;
        };
        cost?: {
            currency: "EUR";
            amount: number;
            source: "provider" | "flat-rate";
            providerCostUsd?: number;
        };
        errorMessage?: string;
        providerResponse?: Record<string, unknown>;
    };
    semanticMetadata?: {
        title: string;
        summary: string;
        description: string;
        tags: string[];
        colors: string[];
        mediaKind: "image" | "background" | "logo" | "icon" | "document" | "reference";
        classifierProvider: string;
        classifierModel: string;
        classifiedAt: string;
    };
    enrichmentTrace?: {
        provenance: {
            enrichmentStatus: "pending" | "ready" | "failed" | "skipped";
            enrichedAt?: string | null;
            errorMessage?: string | null;
        };
        distilledTitle?: string;
        distilledSummary?: string;
        distilledTags?: string[];
        distilledColors?: string[];
        documentBrief?: DocumentBriefDto | null;
        designSignals?: ImageDesignSignalsDto | null;
        dataset?: {
            sourceFormat: "csv" | "xlsx" | "json" | "xml" | "sql";
            tables: Array<{
                name: string;
                sourceFormat: "csv" | "xlsx" | "json" | "xml" | "sql";
                rowCount: number;
                columnCount: number;
                columns: Array<{
                    key: string;
                    label: string;
                    valueType: "string" | "number" | "boolean" | "date" | "unknown";
                    nonNullCount: number;
                    nullCount: number;
                    nullRatio: number;
                    distinctCount: number;
                    sampleValues: string[];
                    min?: number | string | null;
                    max?: number | string | null;
                    mean?: number | null;
                    sum?: number | null;
                    median?: number | null;
                    topValues?: Array<{ value: string; count: number }>;
                    enumCandidate?: boolean;
                    uniqueCandidate?: boolean;
                }>;
                sampleHeaders: string[];
                sampleRows: string[][];
                notes?: string[];
            }>;
            facts: {
                rowCount: number;
                columnCount: number;
                numericColumnCount: number;
                categoricalColumnCount: number;
                booleanColumnCount: number;
                dateColumnCount: number;
                supportedAggregations: Array<"count" | "sum" | "avg" | "min" | "max" | "distinct_count" | "top_values">;
            };
            limitations?: string[];
            llmAppendix?: {
                analyticalSummary: string;
                keySignals: string[];
                suggestedQuestions: string[];
                cautions: string[];
            };
        } | null;
    } | null;
    /** URL references read as style references: what the reading found. */
    webReference?: WebReferenceSummaryDto;
    createdAt: string;
}

export interface SuggestProjectImageIdeaInput {
    prompt?: string;
    targetMode?: "foreground" | "background";
    selectedElement?: {
        stableNodeId: string;
        selector: string;
        tag: string;
        textSnippet?: string;
        currentSrc?: string;
        currentAlt?: string;
        backgroundImageUrl?: string;
        mediaMode?: "foreground" | "background" | "none";
        originalWidth?: number;
        originalHeight?: number;
        aspectRatio?: number;
    };
}

export interface SuggestProjectImageIdeaResult {
    suggestion: string;
    suggestedPrompt: string;
    provider: string;
    model: string;
    durationMs: number;
    skipped: boolean;
    usage?: {
        promptTokens: number;
        completionTokens: number;
        totalTokens: number;
    };
    costEstimate?: {
        currency: "EUR";
        amount: number;
        source: "provider" | "flat-rate";
        providerCostUsd?: number;
    };
}

export interface GenerateProjectImageInput {
    prompt: string;
    fileNameHint?: string;
    scope?: "project" | "user";
    provider?: string;
    model?: string;
    imageSize?: string;
    numInferenceSteps?: number;
    targetMode?: "foreground" | "background";
    selectedElement?: {
        stableNodeId: string;
        selector: string;
        tag: string;
        textSnippet?: string;
        currentSrc?: string;
        currentAlt?: string;
        backgroundImageUrl?: string;
        mediaMode?: "foreground" | "background" | "none";
        originalWidth?: number;
        originalHeight?: number;
        aspectRatio?: number;
    };
    mediaConfig?: {
        fit?: "cover" | "contain" | "auto";
        repeat?: "no-repeat" | "repeat" | "repeat-x" | "repeat-y";
        opacity?: number;
        filter?: string;
    };
}

export interface GenerateProjectImageResult {
    taskId: string;
    status: "queued";
    mode: "placeholder" | "live";
    asset: ProjectAssetDto;
    storagePath: string;
    downloadUrl: string;
    cssDefaults: {
        fit: "cover" | "contain" | "auto";
        repeat: "no-repeat" | "repeat" | "repeat-x" | "repeat-y";
        position: "center center";
        opacity: number;
        filter: string;
    };
}

export interface RegenerateStockProjectImageInput {
    query: string;
    width?: number;
    height?: number;
    offset?: number;
    targetSelector?: string;
    targetMode?: "foreground" | "background";
    scope?: "project" | "user";
}

export interface RegenerateStockProjectImageResult {
    asset: ProjectAssetDto;
    assetUrl: string;
    provider: string;
    fallbackUsed: boolean;
    attribution: string;
    attemptedProviders: Array<{
        provider: string;
        status: "success" | "failed" | "skipped";
        reason?: string;
    }>;
}

export interface RegenerateMediaByKeyInput {
    snapshotId?: string;
    width?: number;
    height?: number;
    offset?: number;
    targetSelector?: string;
    targetMode?: "foreground" | "background";
    scope?: "project" | "user";
    /** Search to use when the key has no stored request (a placeholder of an image never found). */
    fallbackQuery?: string;
}

export interface RegenerateMediaByKeyResult extends RegenerateStockProjectImageResult {
    mediaKey: string;
    traceId?: string;
}

export interface StockImageProviderStatus {
    activeProvider: string;
    fallbackMode: "notify";
    fallbackProviders: string[];
    persistenceEnabled: boolean;
    configuredProviders: {
        pexels: boolean;
        pixabay: boolean;
        unsplash: boolean;
        loremflickr: boolean;
        picsum: boolean;
    };
}

export interface AiUsageRecentRequestDto {
    id: string;
    kind: "llm" | "image";
    status: string;
    provider: string;
    model?: string;
    createdAt: string;
    costEur: number;
    totalTokens?: number;
    promptPreview: string;
    /** Whole prompt (bounded server-side), for "copy". */
    prompt?: string;
    imageSize?: string;
    mediaResolution?: {
        resolvedCount: number;
        failedCount: number;
        degraded: boolean;
    };
}

export interface AiUsageAnalyticsDto {
    totals: {
        totalCost: number;
        llmCost: number;
        imageCost: number;
        /** The part of `totalCost` priced at the flat rate: no provider cost existed for those calls. */
        estimatedCost?: number;
        totalTokens: number;
        llmRuns: number;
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
        /** Text models: median and 90th percentile cost per call, median tokens per call. */
        medianCost?: number;
        p90Cost?: number;
        medianTokens?: number;
    }>;
    recentRequests: AiUsageRecentRequestDto[];
}

export function listProjectAssets(token: string, projectId: string) {
    return call<{ assets: ProjectAssetDto[] }>(
        "GET",
        `/v1/projects/${projectId}/assets`,
        undefined,
        { Authorization: `Bearer ${token}`, "x-project-id": projectId }
    );
}

export function getProjectAsset(token: string, projectId: string, assetId: string) {
    return call<{ asset: ProjectAssetDto }>(
        "GET",
        `/v1/projects/${projectId}/assets/${assetId}`,
        undefined,
        { Authorization: `Bearer ${token}`, "x-project-id": projectId }
    );
}

export async function uploadProjectAsset(
    token: string,
    projectId: string,
    file: File,
    meta?: {
        label?: string;
        scope?: "project" | "user";
        useInProject?: boolean;
        styleRole?: string;
        descriptionText?: string;
        conversationId?: string;
        messageId?: string;
    }
): Promise<{
    asset: ProjectAssetDto;
    warnings?: string[];
    attachmentPolicy?: {
        maxAttachmentsPerPrompt: number;
        maxFileSizeBytes: number;
        maxTotalBytes: number;
        warningThresholdBytes: number;
    };
    usage?: {
        totalBytes: number;
        maxTotalBytes: number;
        warningThresholdBytes: number;
    };
}> {
    const baseUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

    function buildFormData() {
        const formData = new FormData();
        formData.append("file", file);
        if (meta?.label) formData.append("label", meta.label);
        if (meta?.scope) formData.append("scope", meta.scope);
        if (meta?.useInProject !== undefined) formData.append("useInProject", String(meta.useInProject));
        if (meta?.styleRole) formData.append("styleRole", meta.styleRole);
        if (meta?.descriptionText) formData.append("descriptionText", meta.descriptionText);
        if (meta?.conversationId) formData.append("conversationId", meta.conversationId);
        if (meta?.messageId) formData.append("messageId", meta.messageId);
        return formData;
    }

    async function postUpload(accessToken: string): Promise<Response> {
        return fetch(`${baseUrl}/v1/projects/${projectId}/assets`, {
            method: "POST",
            cache: "no-store",
            headers: { Authorization: `Bearer ${accessToken}`, "x-project-id": projectId },
            body: buildFormData(),
        });
    }

    let res = await postUpload(await getValidAccessToken(token));
    if (res.status === 401) {
        res = await postUpload(await refreshAccessToken());
    }

    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(res.status, json);
    return json as {
        asset: ProjectAssetDto;
        warnings?: string[];
        attachmentPolicy?: {
            maxAttachmentsPerPrompt: number;
            maxFileSizeBytes: number;
            maxTotalBytes: number;
            warningThresholdBytes: number;
        };
        usage?: {
            totalBytes: number;
            maxTotalBytes: number;
            warningThresholdBytes: number;
        };
    };
}

export function addUrlReference(
    token: string,
    projectId: string,
    data: { url: string; label?: string; scope?: "project" | "user"; useInProject?: boolean; styleRole?: string; descriptionText?: string }
) {
    return call<{ asset: ProjectAssetDto }>(
        "POST",
        `/v1/projects/${projectId}/assets/url`,
        data,
        { Authorization: `Bearer ${token}`, "x-project-id": projectId }
    );
}

/** "Rileggi": a new reading of a link of the project now (429 over the daily limit). */
export function rereadWebReference(token: string, projectId: string, assetId: string) {
    return call<RereadWebReferenceResponse>(
        "POST",
        `/v1/projects/${encodeURIComponent(projectId)}/assets/${encodeURIComponent(assetId)}/web-reference/read`,
        {},
        { Authorization: `Bearer ${token}`, "x-project-id": projectId },
        false,
        60_000,
    );
}

/** The stored desktop screenshot of a read link, as a data URL (authenticated). */
export async function downloadWebReferenceScreenshotDataUrl(token: string, projectId: string, assetId: string): Promise<string> {
    const baseUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
    const url = `${baseUrl}/v1/projects/${encodeURIComponent(projectId)}/assets/${encodeURIComponent(assetId)}/web-reference/screenshot`;
    const fetchShot = async (accessToken: string) => fetch(url, { cache: "no-store", headers: { Authorization: `Bearer ${accessToken}`, "x-project-id": projectId } });
    let res = await fetchShot(await getValidAccessToken(token));
    if (res.status === 401) res = await fetchShot(await refreshAccessToken());
    if (!res.ok) throw new ApiError(res.status, undefined);
    const blob = await res.blob();
    return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error("Unable to read the screenshot"));
        reader.onloadend = () => resolve(String(reader.result ?? ""));
        reader.readAsDataURL(blob);
    });
}

export function updateProjectAsset(
    token: string,
    projectId: string,
    assetId: string,
    data: { label?: string; useInProject?: boolean; styleRole?: string; descriptionText?: string }
) {
    return call<{ asset: ProjectAssetDto }>(
        "PATCH",
        `/v1/projects/${projectId}/assets/${assetId}`,
        data,
        { Authorization: `Bearer ${token}`, "x-project-id": projectId }
    );
}

export function deleteProjectAsset(token: string, projectId: string, assetId: string) {
    return call<void>(
        "DELETE",
        `/v1/projects/${projectId}/assets/${assetId}`,
        undefined,
        { Authorization: `Bearer ${token}`, "x-project-id": projectId }
    );
}

export function suggestProjectImageIdea(token: string, projectId: string, data: SuggestProjectImageIdeaInput) {
    return call<SuggestProjectImageIdeaResult>(
        "POST",
        `/v1/projects/${projectId}/assets/suggest-image`,
        data,
        { Authorization: `Bearer ${token}`, "x-project-id": projectId }
    );
}

export function generateProjectImage(token: string, projectId: string, data: GenerateProjectImageInput) {
    return call<GenerateProjectImageResult>(
        "POST",
        `/v1/projects/${projectId}/assets/generate-image`,
        data,
        { Authorization: `Bearer ${token}`, "x-project-id": projectId }
    );
}

export function regenerateStockProjectImage(token: string, projectId: string, data: RegenerateStockProjectImageInput) {
    return call<RegenerateStockProjectImageResult>(
        "POST",
        `/v1/projects/${projectId}/images/regenerate-stock`,
        data,
        { Authorization: `Bearer ${token}`, "x-project-id": projectId }
    );
}

export function regenerateMediaByKey(token: string, projectId: string, mediaKey: string, data: RegenerateMediaByKeyInput) {
    return call<RegenerateMediaByKeyResult>(
        "POST",
        `/v1/projects/${projectId}/media/${encodeURIComponent(mediaKey)}/regenerate`,
        data,
        { Authorization: `Bearer ${token}`, "x-project-id": projectId }
    );
}

export function getStockImageProviderStatus(token: string, projectId: string) {
    return call<StockImageProviderStatus>(
        "GET",
        `/v1/projects/${projectId}/images/provider-status`,
        undefined,
        { Authorization: `Bearer ${token}`, "x-project-id": projectId }
    );
}

export function getProjectAiAnalytics(token: string, projectId: string) {
    return call<AiUsageAnalyticsDto>(
        "GET",
        `/v1/projects/${projectId}/assets/analytics`,
        undefined,
        { Authorization: `Bearer ${token}`, "x-project-id": projectId }
    );
}

export async function downloadProjectAssetDataUrl(token: string, projectId: string, assetId: string): Promise<string> {
    async function fetchAsset(accessToken: string): Promise<Response> {
        return fetch(getAssetDownloadUrl(projectId, assetId), {
            cache: "no-store",
            headers: { Authorization: `Bearer ${accessToken}`, "x-project-id": projectId },
        });
    }

    let res = await fetchAsset(await getValidAccessToken(token));
    if (res.status === 401) {
        res = await fetchAsset(await refreshAccessToken());
    }

    const json = await res.clone().json().catch(() => undefined);
    if (!res.ok) throw new ApiError(res.status, json);

    const blob = await res.blob();
    return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error("Unable to read asset preview"));
        reader.onloadend = () => resolve(String(reader.result ?? ""));
        reader.readAsDataURL(blob);
    });
}

/** Returns a public (no-auth) URL for serving an asset file inline. */
export function getPublicAssetUrl(assetId: string): string {
    const baseUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
    return `${baseUrl}/p/media/${encodeURIComponent(assetId)}`;
}

/** Returns the download URL for an asset (use with fetch + Authorization header). */
export function getAssetDownloadUrl(projectId: string, assetId: string): string {
    const baseUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
    return `${baseUrl}/v1/projects/${encodeURIComponent(projectId)}/assets/${encodeURIComponent(assetId)}/download`;
}

/** Lists all assets owned by the current user across all projects (user media library). */
export function listUserMediaLibrary(token: string) {
    return call<{ assets: ProjectAssetDto[] }>(
        "GET",
        "/v1/users/me/media-library",
        undefined,
        { Authorization: `Bearer ${token}` }
    );
}
