import type { ArtifactMediaRequest } from "@andy-code-cat/contracts";
import type { ProjectAsset } from "../../domain/entities/ProjectAsset";
import type { MediaResolutionTraceRepository } from "../../domain/repositories/MediaResolutionTraceRepository";
import type { MediaResolutionTrace } from "../../domain/entities/MediaResolutionTrace";
import type { CreateMediaResolutionTraceInput } from "../../domain/repositories/MediaResolutionTraceRepository";

type StockRegenerator = {
    execute(input: {
        projectId: string;
        userId: string;
        query: string;
        width?: number;
        height?: number;
        offset?: number;
        targetSelector?: string;
        targetMode?: "foreground" | "background";
        scope?: "project" | "user";
        suppressNotifications?: boolean;
        allowFallback?: boolean;
        lineage?: {
            conversationId?: string;
            sourceMessageId?: string;
            parentSnapshotId?: string;
            mediaKey?: string;
            semanticQuery?: string;
            resolutionRoute?: string;
        };
    }): Promise<{
        asset: ProjectAsset;
        assetUrl: string;
        provider: string;
        fallbackUsed: boolean;
        attribution: string;
        attemptedProviders: Array<{ provider: string; status: "success" | "failed" | "skipped"; reason?: string }>;
    }>;
};

function isArtifactMediaRequest(value: Record<string, unknown>): value is ArtifactMediaRequest {
    return typeof value.key === "string"
        && typeof value.semanticQuery === "string"
        && typeof value.sourceStrategy === "string";
}

export class RegenerateMediaByKey {
    constructor(
        private readonly traceRepository: MediaResolutionTraceRepository,
        private readonly stockRegenerator: StockRegenerator,
        /**
         * The search the model wrote for the key (its media manifest, in English), as the version
         * that generated it recorded it even when no image was found (mediaResolution.directives).
         */
        private readonly findRequestedQuery: (projectId: string, mediaKey: string) => Promise<string | undefined> = async () => undefined,
    ) { }

    async execute(input: {
        projectId: string;
        userId: string;
        mediaKey: string;
        snapshotId?: string;
        offset?: number;
        width?: number;
        height?: number;
        targetSelector?: string;
        targetMode?: "foreground" | "background";
        scope?: "project" | "user";
        /** Search used when the key has no stored request (see below). */
        fallbackQuery?: string;
    }) {
        const previousTrace = await this.traceRepository.findLatestByMediaKey({
            projectId: input.projectId,
            userId: input.userId,
            mediaKey: input.mediaKey,
            snapshotId: input.snapshotId,
        });

        // An image no source could fill during the generation became a neutral placeholder and has
        // no trace: search with what the model asked for (English, stock libraries answer best in
        // English), else the element's description, else the key's words, so "regenerate" fills
        // the placeholder instead of answering 404 (owner, 2026-12-04).
        if (!previousTrace) {
            const requested = (await this.findRequestedQuery(input.projectId, input.mediaKey).catch(() => undefined))?.trim();
            const query = requested || input.fallbackQuery?.trim() || input.mediaKey.replace(/-/g, " ");
            return this.searchAndRecord(input, {
                request: {
                    key: input.mediaKey,
                    kind: input.targetMode === "background" ? "background" : "image",
                    role: "section",
                    sourceStrategy: "stock",
                    semanticQuery: query.slice(0, 300),
                    alt: query.slice(0, 300),
                    priority: 0,
                },
                strategy: "stock",
                providerKind: "stock",
                parentSnapshotId: input.snapshotId,
                targetSelector: input.targetSelector,
            });
        }

        if (!isArtifactMediaRequest(previousTrace.request)) {
            throw Object.assign(new Error(`Stored media request for "${input.mediaKey}" cannot be regenerated`), { statusCode: 409 });
        }

        if (previousTrace.strategy !== "auto" && previousTrace.strategy !== "stock") {
            throw Object.assign(new Error(`Media strategy "${previousTrace.strategy}" is not supported by stock regeneration`), { statusCode: 409 });
        }

        return this.searchAndRecord(input, {
            request: previousTrace.request,
            strategy: previousTrace.strategy,
            providerKind: previousTrace.providerKind,
            conversationId: previousTrace.conversationId,
            parentSnapshotId: input.snapshotId ?? previousTrace.snapshotId,
            targetSelector: input.targetSelector ?? previousTrace.sourceContext.selectedElementSelector,
        });
    }

    /** One stock search for the key, recorded as a new trace (the next regenerate starts from it). */
    private async searchAndRecord(
        input: Parameters<RegenerateMediaByKey["execute"]>[0],
        ctx: {
            request: ArtifactMediaRequest;
            strategy: MediaResolutionTrace["strategy"];
            providerKind: MediaResolutionTrace["providerKind"];
            conversationId?: string;
            parentSnapshotId?: string;
            targetSelector?: string;
        },
    ) {
        const request = ctx.request;
        const result = await this.stockRegenerator.execute({
            projectId: input.projectId,
            userId: input.userId,
            query: request.semanticQuery,
            width: input.width ?? request.width,
            height: input.height ?? request.height,
            offset: input.offset,
            targetSelector: ctx.targetSelector,
            targetMode: input.targetMode,
            scope: input.scope,
            suppressNotifications: true,
            allowFallback: false,
            lineage: {
                conversationId: ctx.conversationId,
                parentSnapshotId: ctx.parentSnapshotId,
                mediaKey: input.mediaKey,
                semanticQuery: request.semanticQuery,
                resolutionRoute: "edit-regenerate-media-key",
            },
        });

        const traceInput: CreateMediaResolutionTraceInput = {
            projectId: input.projectId,
            userId: input.userId,
            parentSnapshotId: ctx.parentSnapshotId,
            conversationId: ctx.conversationId,
            mediaKey: input.mediaKey,
            request,
            resolvedAssetId: result.asset.id,
            strategy: ctx.strategy,
            providerKind: ctx.providerKind,
            requestedProvider: result.attemptedProviders[0]?.provider,
            finalProvider: result.provider,
            fallbackUsed: result.fallbackUsed,
            attemptedProviders: result.attemptedProviders,
            status: result.fallbackUsed ? "fallback_resolved" : "resolved",
            sourceContext: {
                route: "edit-regenerate-media-key",
                selectedElementSelector: ctx.targetSelector,
            },
        };

        const [trace] = await this.traceRepository.createMany([traceInput]);

        return {
            ...result,
            mediaKey: input.mediaKey,
            traceId: trace?.id,
        };
    }
}
