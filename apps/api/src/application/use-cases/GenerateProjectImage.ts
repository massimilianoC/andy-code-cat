import { ResolveGuideContext, withGuideStyle } from "../guide/ResolveGuideContext";
import { randomUUID } from "crypto";
import type { LlmFocusContext } from "@andy-code-cat/contracts";
import type { AssetGenerationMetadata, ProjectAsset } from "../../domain/entities/ProjectAsset";
import type { ProjectAssetRepository } from "../../domain/repositories/ProjectAssetRepository";
import type { ProjectRepository } from "../../domain/repositories/ProjectRepository";
import type { ProjectMoodboardRepository } from "../../domain/repositories/ProjectMoodboardRepository";
import type { UserStyleProfileRepository } from "../../domain/repositories/UserStyleProfileRepository";
import type { IFileStorage } from "../../infra/storage/IFileStorage";
import { env } from "../../config";
import { estimateCost } from "../llm/costPolicy";
import { resolveStoredAssetNames } from "../media/assetMime";
import { generateImageWithSiliconFlow, resolveSiliconFlowImageEndpoint } from "../media/generateImageWithSiliconFlow";
import {
    buildAssetSemanticMetadata,
    buildDeferredSvgPlaceholder,
    guessStyleRole,
    safeAssetLabelFromText,
} from "../media/projectAssetSemantics";
import { ExecutionLogger } from "../services/ExecutionLogger";
import { CostTransactionService } from "../cost/CostTransactionService";
import { ResourceType } from "../../domain/entities/CostTransaction";
import { buildContextAwareImagePrompt, buildImagePromptContextPacket } from "../prompting/buildImagePromptContext";
import type { OptimizeImagePrompt } from "../prompting/OptimizeImagePrompt";
import { SavePlatformAsset } from "./SavePlatformAsset";
import type { PromptExecutionLogRepository } from "../../domain/repositories/PromptExecutionLogRepository";

/** SESSION_TRACING_EXECUTION_PLAN.md (retired) WP4b — journal task key for this use case. */
const TASK_KEY = "generate_project_image";

function inferImageSizeFromElement(
    requestedSize: string | undefined,
    selectedElement?: LlmFocusContext["selectedElement"],
): string {
    const trimmed = requestedSize?.trim();
    if (trimmed) return trimmed;

    const ratio = typeof selectedElement?.aspectRatio === "number" && Number.isFinite(selectedElement.aspectRatio)
        ? selectedElement.aspectRatio
        : undefined;

    if (!ratio) return env.SILICONFLOW_IMAGE_SIZE;
    if (ratio >= 1.45) return "1280x720";
    if (ratio <= 0.8) return "720x1280";
    return "1024x1024";
}

function composeImageGenerationPrompt(input: {
    optimizedPrompt: string;
    targetMode: "foreground" | "background";
    selectedElement?: LlmFocusContext["selectedElement"];
    contextSummary?: string;
}): string {
    const ratio = typeof input.selectedElement?.aspectRatio === "number" && Number.isFinite(input.selectedElement.aspectRatio)
        ? input.selectedElement.aspectRatio
        : undefined;
    const roundedRatio = ratio ? Math.round(ratio * 100) / 100 : undefined;

    const layoutLine = input.targetMode === "background"
        ? "Designed for a website background, with clean negative space and no layout-disrupting focal clutter."
        : "Designed for a foreground media slot, preserving the original framing and visual balance of the page.";

    return [
        input.optimizedPrompt.trim(),
        layoutLine,
        roundedRatio
            ? `Keep the composition safe for an aspect ratio close to ${roundedRatio}.`
            : "Keep the composition safe for responsive web use.",
        input.contextSummary ? `Project context: ${input.contextSummary}.` : "",
        "No text overlay, watermark, fake UI, or embedded branding unless explicitly requested.",
    ].filter(Boolean).join(" ").trim();
}

export class GenerateProjectImage {
    constructor(
        private readonly assetRepository: ProjectAssetRepository,
        private readonly storage: IFileStorage,
        private readonly projectRepository?: ProjectRepository,
        private readonly moodboardRepository?: ProjectMoodboardRepository,
        private readonly userStyleProfileRepository?: UserStyleProfileRepository,
        private readonly optimizeImagePrompt?: OptimizeImagePrompt,
        /**
         * Optional so existing callers and tests keep working, but production wiring should pass
         * it: without it an image call that cost money and took 30 seconds leaves no record of
         * what prompt produced it (SESSION_TRACING_EXECUTION_PLAN.md (retired) WP4b).
         */
        private readonly promptExecutionLogRepository?: PromptExecutionLogRepository,
    ) { }

    async execute(input: {
        projectId: string;
        userId: string;
        prompt: string;
        fileNameHint?: string;
        scope?: "project" | "user";
        provider?: string;
        model?: string;
        imageSize?: string;
        numInferenceSteps?: number;
        targetMode: "foreground" | "background";
        selectedElement?: LlmFocusContext["selectedElement"];
        mediaConfig?: {
            fit?: "cover" | "contain" | "auto";
            repeat?: "no-repeat" | "repeat" | "repeat-x" | "repeat-y";
            opacity?: number;
            filter?: string;
        };
        prePromptTemplate?: string;
        /** Correlation keys — see docs/specs/WORK_SESSION_TRACING_SPEC.md §3. */
        workSessionId?: string;
        pipelineRunId?: string;
    }): Promise<{
        taskId: string;
        status: "queued";
        mode: "placeholder";
        asset: ProjectAsset;
        storagePath: string;
        cssDefaults: {
            fit: "cover" | "contain" | "auto";
            repeat: "no-repeat" | "repeat" | "repeat-x" | "repeat-y";
            position: "center center";
            opacity: number;
            filter: string;
        };
    }> {
        const taskId = randomUUID();
        const requestedAt = new Date();
        const provider = input.provider ?? (env.hasSiliconFlowApiKey ? "siliconflow" : "system");
        const model = input.model?.trim() || (provider === "siliconflow" ? env.SILICONFLOW_IMAGE_MODEL : "local-placeholder-svg");
        const imageSize = inferImageSizeFromElement(input.imageSize, input.selectedElement);
        const numInferenceSteps = input.numInferenceSteps ?? env.SILICONFLOW_IMAGE_STEPS;

        let optimizedUserPrompt = input.prompt.trim();
        let contextSummary: string | undefined;
        let promptOptimizationTrace: Record<string, unknown> | undefined;

        if (this.projectRepository && this.moodboardRepository && this.userStyleProfileRepository) {
            const project = await this.projectRepository.findByIdForUser(input.projectId, input.userId).catch(() => null);

            if (project) {
                const [ownMoodboard, userProfile, allAssets, guide] = await Promise.all([
                    this.moodboardRepository.findByProjectId(input.projectId).catch(() => null),
                    this.userStyleProfileRepository.findByUserId(input.userId).catch(() => null),
                    this.assetRepository.listByProject(input.projectId, input.userId).catch(() => []),
                    new ResolveGuideContext(this.projectRepository, this.moodboardRepository)
                        .execute({ userId: input.userId, project })
                        .catch(() => null),
                ]);
                // A guide project's style (KIOSK_MODE.md §9.1) reaches images too, where the project is silent.
                const moodboard = withGuideStyle(ownMoodboard, guide?.moodboard ?? null);

                const packet = buildImagePromptContextPacket({
                    project,
                    moodboard,
                    userProfile,
                    assets: allAssets,
                    targetMode: input.targetMode,
                    selectedElement: input.selectedElement,
                    prePromptTemplate: input.prePromptTemplate,
                });

                contextSummary = packet.contextSummary;

                if (this.optimizeImagePrompt) {
                    const optimization = await this.optimizeImagePrompt.execute({
                        projectId: input.projectId,
                        userId: input.userId,
                        productKey: project.presetId ?? "default",
                        rawPrompt: input.prompt,
                        packet,
                        projectPresetId: project.presetId,
                        usedMoodboard: Boolean(moodboard),
                        usedUserProfile: Boolean(userProfile),
                    });

                    optimizedUserPrompt = optimization.optimizedPrompt;
                    promptOptimizationTrace = {
                        optimizerProvider: optimization.provider,
                        optimizerModel: optimization.model,
                        optimizerSkipped: optimization.skipped,
                        optimizerDurationMs: optimization.durationMs,
                        optimizerUsage: optimization.usage,
                        optimizerCostEstimate: optimization.costEstimate,
                        optimizerPromptingTrace: optimization.promptingTrace,
                        paletteHints: packet.paletteHints,
                        styleHints: packet.styleHints,
                        brandContextHints: packet.brandContextHints,
                        compositionHints: packet.compositionHints,
                        selectedAssetIds: packet.selectedAssetIds,
                    };
                } else {
                    optimizedUserPrompt = buildContextAwareImagePrompt({ rawPrompt: input.prompt, packet });
                    promptOptimizationTrace = {
                        paletteHints: packet.paletteHints,
                        styleHints: packet.styleHints,
                        brandContextHints: packet.brandContextHints,
                        compositionHints: packet.compositionHints,
                        selectedAssetIds: packet.selectedAssetIds,
                        contextSummary: packet.contextSummary,
                    };
                }
            }
        }

        const effectivePrompt = composeImageGenerationPrompt({
            optimizedPrompt: optimizedUserPrompt,
            targetMode: input.targetMode,
            selectedElement: input.selectedElement,
            contextSummary,
        });
        const label = safeAssetLabelFromText(input.fileNameHint || input.prompt, "generated-image");
        const semanticMetadata = buildAssetSemanticMetadata({
            promptOrName: input.prompt,
            mimeType: "image/svg+xml",
            mediaKind: input.targetMode === "background" ? "background" : "image",
            classifierProvider: provider,
            classifierModel: provider === "siliconflow" ? model : "heuristic-media-classifier-v1",
        });

        const placeholder = buildDeferredSvgPlaceholder({
            title: label,
            prompt: input.prompt,
            mode: input.targetMode,
            phase: "queued",
        });

        const saver = new SavePlatformAsset(this.assetRepository, this.storage);
        const created = await saver.execute({
            projectId: input.projectId,
            userId: input.userId,
            originalName: `${label}.svg`,
            mimeType: "image/svg+xml",
            buffer: placeholder,
            label,
            scope: input.scope ?? "project",
        });

        const queuedMetadata: AssetGenerationMetadata = {
            provider,
            model,
            imageSize,
            numInferenceSteps,
            requestedAt,
            finishReason: "queued",
            revisedPrompt: effectivePrompt,
            providerResponse: {
                promptingTrace: {
                    originalUserPrompt: input.prompt,
                    optimizedUserPrompt,
                    finalRenderPrompt: effectivePrompt,
                    contextSummary,
                    ...(promptOptimizationTrace ?? {}),
                },
            },
        };

        const asset = (await this.assetRepository.update(created.id, input.projectId, input.userId, {
            label,
            useInProject: true,
            styleRole: guessStyleRole(semanticMetadata.mediaKind),
            descriptionText: `Prompt: ${input.prompt}`.slice(0, 500),
            generationStatus: "queued",
            generationPrompt: input.prompt,
            generationMetadata: queuedMetadata,
            semanticMetadata,
        })) ?? created;

        setTimeout(() => {
            void (async () => {
                // Tracing must never fail a generation: the pending id stays optional from here
                // on, and every journal call below is `.catch()`-guarded so a missing or throwing
                // repository degrades to "untraced", never to a failed image.
                let pendingLogId: string | null = null;
                try {
                    let finalBuffer = buildDeferredSvgPlaceholder({
                        title: label,
                        prompt: input.prompt,
                        mode: input.targetMode,
                        phase: "ready",
                    });
                    let finalMimeType = "image/svg+xml";
                    let finalMetadata: AssetGenerationMetadata;

                    if (provider === "siliconflow" && env.hasSiliconFlowApiKey) {
                        const imageEndpoint = resolveSiliconFlowImageEndpoint();

                        // Journalled before dispatch, never after — a record written only on
                        // success cannot explain a call that never came back. Same reasoning as
                        // VibeClassify.execute(); see docs/specs/WORK_SESSION_TRACING_SPEC.md §2.
                        pendingLogId = this.promptExecutionLogRepository
                            ? await this.promptExecutionLogRepository.createPending({
                                taskKey: TASK_KEY,
                                projectId: input.projectId,
                                userId: input.userId,
                                workSessionId: input.workSessionId,
                                pipelineRunId: input.pipelineRunId,
                                pipelineStage: "image_generation",
                                endpoint: imageEndpoint,
                                provider,
                                model,
                                inputPrompt: effectivePrompt,
                                renderedUserPrompt: effectivePrompt,
                                contextMeta: { usedMoodboard: false, usedUserProfile: false },
                            }).then((log) => log.id).catch(() => null)
                            : null;

                        const liveResult = await generateImageWithSiliconFlow({
                            prompt: effectivePrompt,
                            model,
                            imageSize,
                            numInferenceSteps,
                        });
                        finalBuffer = liveResult.buffer;
                        finalMimeType = liveResult.outputMimeType;

                        const cost = estimateCost(
                            {
                                capability: "image_generation",
                                imageCount: 1,
                                tokenUsage: liveResult.tokenUsage ? {
                                    promptTokens: liveResult.tokenUsage.promptTokens ?? 0,
                                    completionTokens: liveResult.tokenUsage.completionTokens ?? 0,
                                    totalTokens: liveResult.tokenUsage.totalTokens ?? 0,
                                } : undefined,
                                providerCostUsd: liveResult.providerCostUsd,
                            },
                            {
                                textEurPer1kTokens: env.COST_POLICY_TEXT_EUR_PER_1K_TOKENS,
                                imageEurPerAsset: env.COST_POLICY_IMAGE_EUR_PER_ASSET,
                                videoEurPerAsset: env.COST_POLICY_VIDEO_EUR_PER_ASSET,
                                usdToEurRate: env.COST_POLICY_USD_TO_EUR_RATE,
                                providerMarkupFactor: env.COST_POLICY_PROVIDER_MARKUP_FACTOR,
                            }
                        );

                        finalMetadata = {
                            provider: liveResult.provider,
                            model: liveResult.model,
                            imageSize: liveResult.imageSize,
                            numInferenceSteps: liveResult.numInferenceSteps,
                            requestedAt: liveResult.requestedAt,
                            completedAt: liveResult.completedAt,
                            latencyMs: liveResult.latencyMs,
                            revisedPrompt: liveResult.revisedPrompt ?? effectivePrompt,
                            finishReason: liveResult.finishReason,
                            providerRequestId: liveResult.providerRequestId,
                            sourceUrl: liveResult.sourceUrl,
                            outputMimeType: liveResult.outputMimeType,
                            width: liveResult.width,
                            height: liveResult.height,
                            tokenUsage: liveResult.tokenUsage,
                            cost: {
                                currency: cost.currency,
                                amount: cost.amount,
                                source: cost.source,
                                providerCostUsd: cost.providerCostUsd,
                            },
                            providerResponse: {
                                ...liveResult.providerResponse,
                                promptingTrace: {
                                    originalUserPrompt: input.prompt,
                                    optimizedUserPrompt,
                                    effectivePrompt,
                                    contextSummary,
                                    prePromptApplied: Boolean(input.prePromptTemplate?.trim()),
                                    ...(promptOptimizationTrace ?? {}),
                                },
                            },
                        };

                        if (pendingLogId) {
                            // `rawResponse` is the provider's own JSON with base64 image bytes
                            // already stripped by sanitizeProviderResponse — this is a prompt
                            // journal, not asset storage, and the asset already carries those
                            // bytes on disk.
                            await this.promptExecutionLogRepository!.complete(pendingLogId, {
                                status: "succeeded",
                                durationMs: liveResult.latencyMs,
                                costEstimate: cost,
                                rawResponse: JSON.stringify(liveResult.providerResponse ?? {}),
                            }).catch(() => undefined);
                        }
                    } else {
                        const completedAt = new Date();
                        const cost = estimateCost(
                            { capability: "image_generation", imageCount: 1 },
                            {
                                textEurPer1kTokens: env.COST_POLICY_TEXT_EUR_PER_1K_TOKENS,
                                imageEurPerAsset: env.COST_POLICY_IMAGE_EUR_PER_ASSET,
                                videoEurPerAsset: env.COST_POLICY_VIDEO_EUR_PER_ASSET,
                                usdToEurRate: env.COST_POLICY_USD_TO_EUR_RATE,
                                providerMarkupFactor: env.COST_POLICY_PROVIDER_MARKUP_FACTOR,
                            }
                        );

                        finalMetadata = {
                            provider: "system",
                            model: "local-placeholder-svg",
                            imageSize,
                            numInferenceSteps,
                            requestedAt,
                            completedAt,
                            latencyMs: completedAt.getTime() - requestedAt.getTime(),
                            finishReason: "placeholder-ready",
                            revisedPrompt: effectivePrompt,
                            outputMimeType: finalMimeType,
                            width: 1280,
                            height: 720,
                            cost: {
                                currency: cost.currency,
                                amount: cost.amount,
                                source: cost.source,
                                providerCostUsd: cost.providerCostUsd,
                            },
                            providerResponse: {
                                mode: "fallback",
                                reason: env.hasSiliconFlowApiKey ? "system-provider-requested" : "missing-siliconflow-key",
                                promptingTrace: {
                                    originalUserPrompt: input.prompt,
                                    optimizedUserPrompt,
                                    effectivePrompt,
                                    contextSummary,
                                    prePromptApplied: Boolean(input.prePromptTemplate?.trim()),
                                    ...(promptOptimizationTrace ?? {}),
                                },
                            },
                        };
                    }

                    const finalNames = resolveStoredAssetNames({
                        originalName: created.originalName,
                        storedFilename: created.storedFilename,
                        mimeType: finalMimeType,
                    });

                    await this.storage.saveUpload(
                        input.userId,
                        input.projectId,
                        finalNames.storedFilename,
                        finalBuffer,
                        finalMimeType,
                    );

                    if (finalNames.storedFilename !== created.storedFilename) {
                        await this.storage.deleteUpload(input.userId, input.projectId, created.storedFilename).catch(() => { });
                    }

                    await this.assetRepository.update(created.id, input.projectId, input.userId, {
                        originalName: finalNames.originalName,
                        storedFilename: finalNames.storedFilename,
                        mimeType: finalMimeType,
                        fileSize: finalBuffer.byteLength,
                        generationStatus: "ready",
                        generationMetadata: finalMetadata,
                        semanticMetadata: {
                            ...semanticMetadata,
                            summary: `${semanticMetadata.summary} · ${finalMetadata.provider} · selector ${input.selectedElement?.selector ?? "n/a"}`.slice(0, 180),
                            classifiedAt: new Date(),
                        },
                    });

                    ExecutionLogger.instance.emit({
                        projectId: input.projectId,
                        domain: "system",
                        eventType: "image_generation_completed",
                        level: "info",
                        status: "success",
                        durationMs: finalMetadata.latencyMs ?? 0,
                        metadata: {
                            assetId: created.id,
                            provider: finalMetadata.provider,
                            model: finalMetadata.model,
                            imageSize: finalMetadata.imageSize,
                            cost: finalMetadata.cost,
                            tokenUsage: finalMetadata.tokenUsage,
                            targetMode: input.targetMode,
                        },
                    });

                    // Cost ledger (fire-and-forget)
                    CostTransactionService.instance.record({
                        userId: input.userId,
                        projectId: input.projectId,
                        resourceType: ResourceType.IMAGE_GEN,
                        resourceSubtype: finalMetadata.model,
                        providerCostUsd: finalMetadata.cost?.providerCostUsd,
                        precomputedTotalEur: finalMetadata.cost?.amount,
                        units: { imageCount: 1 },
                        sourceRef: { assetId: created.id },
                        meta: {
                            provider: finalMetadata.provider,
                            model: finalMetadata.model,
                            imageSize: finalMetadata.imageSize,
                            targetMode: input.targetMode,
                        },
                    });
                } catch (error) {
                    const completedAt = new Date();
                    const message = error instanceof Error ? error.message : "Image generation failed";

                    if (pendingLogId) {
                        await this.promptExecutionLogRepository!.complete(pendingLogId, {
                            status: "failed",
                            durationMs: completedAt.getTime() - requestedAt.getTime(),
                            errorMessage: message,
                        }).catch(() => undefined);
                    }

                    const failedPlaceholder = buildDeferredSvgPlaceholder({
                        title: label,
                        prompt: input.prompt,
                        mode: input.targetMode,
                        phase: "failed",
                    });

                    await this.storage.saveUpload(
                        input.userId,
                        input.projectId,
                        created.storedFilename,
                        failedPlaceholder,
                        "image/svg+xml",
                    ).catch(() => { });
                    await this.assetRepository.update(created.id, input.projectId, input.userId, {
                        mimeType: "image/svg+xml",
                        fileSize: failedPlaceholder.byteLength,
                        generationStatus: "failed",
                        generationMetadata: {
                            provider,
                            model,
                            imageSize,
                            numInferenceSteps,
                            requestedAt,
                            completedAt,
                            latencyMs: completedAt.getTime() - requestedAt.getTime(),
                            finishReason: "failed",
                            errorMessage: message,
                        },
                    }).catch(() => { });

                    ExecutionLogger.instance.emit({
                        projectId: input.projectId,
                        domain: "system",
                        eventType: "image_generation_failed",
                        level: "error",
                        status: "failure",
                        durationMs: completedAt.getTime() - requestedAt.getTime(),
                        metadata: {
                            assetId: created.id,
                            provider,
                            model,
                            error: message,
                            targetMode: input.targetMode,
                        },
                    });
                }
            })().catch(() => { });
        }, 50);

        return {
            taskId,
            status: "queued",
            mode: "placeholder",
            asset,
            storagePath: this.storage.uploadFilePath(input.userId, input.projectId, created.storedFilename),
            cssDefaults: {
                fit: input.mediaConfig?.fit ?? "cover",
                repeat: input.mediaConfig?.repeat ?? "no-repeat",
                position: "center center",
                opacity: typeof input.mediaConfig?.opacity === "number" ? input.mediaConfig.opacity : 1,
                filter: input.mediaConfig?.filter ?? "none",
            },
        };
    }
}
