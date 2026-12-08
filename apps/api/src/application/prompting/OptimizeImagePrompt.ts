import type { CostEstimate } from "../../domain/entities/Conversation";
import { resolvePromptTaskSettingFromConfig } from "../../domain/entities/PlatformConfig";
import type { PlatformConfigRepository } from "../../domain/repositories/PlatformConfigRepository";
import type { PromptExecutionLogRepository } from "../../domain/repositories/PromptExecutionLogRepository";
import { env } from "../../config";
import { buildChatCompletionRequestBody } from "../llm/chatRequestAdapter";
import type { GetLlmCatalog } from "../use-cases/GetLlmCatalog";
import { resolveComposerCascade } from "../llm/catalogModels";
import { buildContextAwareImagePrompt, type ImagePromptContextPacket } from "./buildImagePromptContext";
import { buildOptimizeImagePromptRequest } from "./optimizeImagePromptInstruction";
import { CostTransactionService, costEstimateOf } from "../cost/CostTransactionService";
import { llmCallCost } from "../cost/resolveLlmCallCost";
import { ResourceType } from "../../domain/entities/CostTransaction";
import { resolveProviderAuthHeader } from "../llm/providerAuth";

const TASK_KEY = "optimize_image_prompt";
const FALLBACK_PROVIDER = "siliconflow";
const FALLBACK_MODEL = "MiniMaxAI/MiniMax-M3";

type OptimizerUsage = {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
};

export interface OptimizeImagePromptResult {
    optimizedPrompt: string;
    provider: string;
    model: string;
    durationMs: number;
    skipped: boolean;
    usage?: OptimizerUsage;
    costEstimate?: CostEstimate;
    rawResponse?: string;
    promptingTrace: {
        systemPrompt: string;
        userPrompt: string;
        fallbackPrompt: string;
        contextSummary: string;
        selectedAssetIds: string[];
    };
}

function estimateTokens(input: { messages: Array<{ content: string }>; outputText: string }): OptimizerUsage {
    const promptChars = input.messages.reduce((acc, msg) => acc + msg.content.length, 0);
    const promptTokens = Math.max(1, Math.round(promptChars / 4));
    const completionTokens = Math.max(1, Math.round(input.outputText.length / 4));
    return {
        promptTokens,
        completionTokens,
        totalTokens: promptTokens + completionTokens,
    };
}

export class OptimizeImagePrompt {
    constructor(
        private readonly platformConfigRepository: PlatformConfigRepository,
        private readonly promptExecutionLogRepository: PromptExecutionLogRepository,
        private readonly getLlmCatalog: GetLlmCatalog,
    ) { }

    async execute(input: {
        projectId: string;
        userId: string;
        productKey: string;
        rawPrompt: string;
        packet: ImagePromptContextPacket;
        projectPresetId?: string;
        usedMoodboard: boolean;
        usedUserProfile: boolean;
        provider?: string;
        model?: string;
    }): Promise<OptimizeImagePromptResult> {
        const startedAt = Date.now();
        const fallbackPrompt = buildContextAwareImagePrompt({
            rawPrompt: input.rawPrompt,
            packet: input.packet,
        });

        const platformConfig = await this.platformConfigRepository.get().catch(() => null);
        const taskSettings = resolvePromptTaskSettingFromConfig(platformConfig, input.productKey, TASK_KEY);
        const { systemPrompt, userPrompt } = buildOptimizeImagePromptRequest({
            rawPrompt: input.rawPrompt,
            packet: input.packet,
            systemTemplate: taskSettings.systemTemplate,
        });

        const baseTrace = {
            systemPrompt,
            userPrompt,
            fallbackPrompt,
            contextSummary: input.packet.contextSummary,
            selectedAssetIds: input.packet.selectedAssetIds,
        };

        const persistFailure = async (errorMessage: string) => {
            await this.promptExecutionLogRepository.create({
                taskKey: TASK_KEY,
                projectId: input.projectId,
                userId: input.userId,
                provider: input.provider ?? taskSettings.provider ?? FALLBACK_PROVIDER,
                model: input.model ?? taskSettings.model ?? FALLBACK_MODEL,
                inputPrompt: input.rawPrompt,
                optimizedPrompt: fallbackPrompt,
                renderedSystemPrompt: systemPrompt,
                renderedUserPrompt: userPrompt,
                contextMeta: {
                    projectPresetId: input.projectPresetId,
                    projectType: input.packet.projectType,
                    detectedDomain: [input.packet.projectName],
                    assetIds: input.packet.selectedAssetIds,
                    usedMoodboard: input.usedMoodboard,
                    usedUserProfile: input.usedUserProfile,
                },
                status: "failed",
                errorMessage,
                durationMs: Date.now() - startedAt,
            }).catch(() => { });
        };

        if (!taskSettings.enabled) {
            return {
                optimizedPrompt: fallbackPrompt,
                provider: input.provider ?? taskSettings.provider ?? FALLBACK_PROVIDER,
                model: input.model ?? taskSettings.model ?? FALLBACK_MODEL,
                durationMs: Date.now() - startedAt,
                skipped: true,
                rawResponse: fallbackPrompt,
                promptingTrace: baseTrace,
            };
        }

        let pendingLogId: string | null = null;
        try {
            const catalog = await this.getLlmCatalog.execute();
            // Single shared cascade (see AGENTS.md Rule Zero's second corollary): a caller-supplied
            // model id is a request, not an authority — resolveComposerCascade verifies it against
            // the active catalog instead of trusting it verbatim.
            const cascade = resolveComposerCascade({
                providers: catalog.providers,
                requestedProvider: input.provider ?? taskSettings.provider,
                requestedModel: input.model?.trim() || taskSettings.model,
                pipelineRole: "dialogue",
                envDefaultProvider: env.LLM_DEFAULT_PROVIDER,
            });

            if (!cascade.providerCatalog || !cascade.roleModel) {
                await persistFailure("No active provider/model configured for image prompt optimization");
                return {
                    optimizedPrompt: fallbackPrompt,
                    provider: FALLBACK_PROVIDER,
                    model: FALLBACK_MODEL,
                    durationMs: Date.now() - startedAt,
                    skipped: true,
                    rawResponse: fallbackPrompt,
                    promptingTrace: baseTrace,
                };
            }

            const providerCatalog = cascade.providerCatalog;
            const modelId = cascade.roleModel.id;

            const authHeader = resolveProviderAuthHeader(providerCatalog.provider, providerCatalog.authType);
            if (!authHeader && providerCatalog.authType !== "none") {
                await persistFailure(`Missing API key for provider ${providerCatalog.provider}`);
                return {
                    optimizedPrompt: fallbackPrompt,
                    provider: providerCatalog.provider,
                    model: modelId,
                    durationMs: Date.now() - startedAt,
                    skipped: true,
                    rawResponse: fallbackPrompt,
                    promptingTrace: baseTrace,
                };
            }

            const messages = [
                { role: "system", content: systemPrompt },
                { role: "user", content: userPrompt },
            ] as const;

            const endpoint = `${providerCatalog.baseUrl.replace(/\/$/, "")}/chat/completions`;
            // Journalled before dispatch (PP-027): a row written only after the call cannot explain a
            // call that never came back. Failing to journal must not fail the optimisation, which
            // already degrades to the fallback prompt on any error.
            pendingLogId = await this.promptExecutionLogRepository.createPending({
                taskKey: TASK_KEY,
                projectId: input.projectId,
                userId: input.userId,
                endpoint,
                provider: providerCatalog.provider,
                model: modelId,
                inputPrompt: input.rawPrompt,
                renderedSystemPrompt: systemPrompt,
                renderedUserPrompt: userPrompt,
                contextMeta: {
                    projectPresetId: input.projectPresetId,
                    projectType: input.packet.projectType,
                    detectedDomain: [input.packet.projectName],
                    assetIds: input.packet.selectedAssetIds,
                    usedMoodboard: input.usedMoodboard,
                    usedUserProfile: input.usedUserProfile,
                },
            }).then((log) => log.id).catch(() => null);

            const response = await fetch(endpoint, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    ...(authHeader ? { Authorization: authHeader } : {}),
                },
                body: JSON.stringify(buildChatCompletionRequestBody({
                    provider: providerCatalog.provider,
                    model: modelId,
                    maxTokens: Math.min(taskSettings.maxCompletionTokens, env.LLM_MAX_COMPLETION_TOKENS),
                    temperature: taskSettings.temperature,
                    messages: [...messages],
                })),
            });

            const payload = await response.json().catch(() => ({}));
            if (!response.ok) {
                throw new Error(`Image prompt optimizer provider error ${response.status}`);
            }

            const optimizedPrompt = String(payload?.choices?.[0]?.message?.content ?? "").trim() || fallbackPrompt;
            const usage = payload?.usage
                ? {
                    promptTokens: Number(payload.usage.prompt_tokens ?? 0),
                    completionTokens: Number(payload.usage.completion_tokens ?? 0),
                    totalTokens: Number(payload.usage.total_tokens ?? 0),
                }
                : estimateTokens({ messages: [...messages], outputText: optimizedPrompt });

            // ── Cost ledger: the one row of this call, priced once; the journal shows the same figure ──
            const priced = CostTransactionService.instance.record({
                userId: input.userId,
                projectId: input.projectId,
                resourceType: ResourceType.IMAGE_PROMPT_OPT,
                resourceSubtype: modelId,
                ...llmCallCost({ provider: providerCatalog.provider, modelId, providerUsage: payload?.usage, usage }),
                sourceRef: pendingLogId ? { promptExecutionLogId: pendingLogId } : {},
                meta: {
                    taskKey: TASK_KEY,
                    provider: providerCatalog.provider,
                    model: modelId,
                },
            });
            const costEstimate = costEstimateOf(priced);

            if (pendingLogId) {
                await this.promptExecutionLogRepository.complete(pendingLogId, {
                    status: "succeeded",
                    usage,
                    costEstimate,
                    optimizedPrompt,
                    durationMs: Date.now() - startedAt,
                    finishReason: payload?.choices?.[0]?.finish_reason ?? undefined,
                    rawResponse: String(payload?.choices?.[0]?.message?.content ?? ""),
                }).catch(() => { });
            }

            return {
                optimizedPrompt,
                provider: providerCatalog.provider,
                model: modelId,
                durationMs: Date.now() - startedAt,
                skipped: false,
                usage,
                costEstimate,
                rawResponse: String(payload?.choices?.[0]?.message?.content ?? optimizedPrompt),
                promptingTrace: baseTrace,
            };
        } catch (error) {
            const message = error instanceof Error ? error.message : "Image prompt optimization failed";
            if (pendingLogId) {
                await this.promptExecutionLogRepository.complete(pendingLogId, {
                    status: "failed",
                    errorMessage: message,
                    optimizedPrompt: fallbackPrompt,
                    durationMs: Date.now() - startedAt,
                }).catch(() => { });
            } else {
                await persistFailure(message);
            }
            return {
                optimizedPrompt: fallbackPrompt,
                provider: input.provider ?? taskSettings.provider ?? FALLBACK_PROVIDER,
                model: input.model ?? taskSettings.model ?? FALLBACK_MODEL,
                durationMs: Date.now() - startedAt,
                skipped: true,
                rawResponse: fallbackPrompt,
                promptingTrace: baseTrace,
            };
        }
    }
}
