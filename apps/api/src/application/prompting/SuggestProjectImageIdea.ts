import type { CostEstimate } from "../../domain/entities/Conversation";
import { resolvePromptTaskSettingFromConfig } from "../../domain/entities/PlatformConfig";
import type { PlatformConfigRepository } from "../../domain/repositories/PlatformConfigRepository";
import type { PromptExecutionLogRepository } from "../../domain/repositories/PromptExecutionLogRepository";
import { env } from "../../config";
import { buildChatCompletionRequestBody } from "../llm/chatRequestAdapter";
import type { GetLlmCatalog } from "../use-cases/GetLlmCatalog";
import { resolveComposerCascade } from "../llm/catalogModels";
import { buildContextAwareImagePrompt, type ImagePromptContextPacket } from "./buildImagePromptContext";
import { buildSuggestImageIdeaRequest } from "./buildSuggestImageIdeaInstruction";
import { llmCallCost } from "../cost/resolveLlmCallCost";
import { CostTransactionService, costEstimateOf } from "../cost/CostTransactionService";
import { ResourceType } from "../../domain/entities/CostTransaction";
import { resolveProviderAuthHeader } from "../llm/providerAuth";

const TASK_KEY = "suggest_image_direction";
const FALLBACK_PROVIDER = "siliconflow";
const FALLBACK_MODEL = "MiniMaxAI/MiniMax-M3";

type SuggestionUsage = {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
};

export interface SuggestProjectImageIdeaResult {
    suggestion: string;
    suggestedPrompt: string;
    provider: string;
    model: string;
    durationMs: number;
    skipped: boolean;
    usage?: SuggestionUsage;
    costEstimate?: CostEstimate;
}

function estimateTokens(input: { messages: Array<{ content: string }>; outputText: string }): SuggestionUsage {
    const promptChars = input.messages.reduce((acc, msg) => acc + msg.content.length, 0);
    const promptTokens = Math.max(1, Math.round(promptChars / 4));
    const completionTokens = Math.max(1, Math.round(input.outputText.length / 4));
    return {
        promptTokens,
        completionTokens,
        totalTokens: promptTokens + completionTokens,
    };
}

function buildFallbackSuggestion(packet: ImagePromptContextPacket, rawPrompt?: string): { suggestion: string; suggestedPrompt: string } {
    const style = packet.styleHints[0] ?? "clean";
    const palette = packet.paletteHints.slice(0, 2).join(", ");
    const readable = rawPrompt?.trim()
        ? `A ${style} ${packet.sectionRole} visual that supports ${rawPrompt.trim()}${palette ? ` with ${palette} tones` : ""}.`
        : `A ${style} ${packet.sectionRole} visual that fits the page tone${palette ? ` with ${palette} tones` : ""}.`;

    const suggestedPrompt = buildContextAwareImagePrompt({
        rawPrompt: rawPrompt?.trim() || readable,
        packet,
    });

    return {
        suggestion: readable.slice(0, 180),
        suggestedPrompt,
    };
}

function parseSuggestionPayload(rawContent: string): { suggestion?: string; prompt?: string } {
    try {
        const parsed = JSON.parse(rawContent) as Record<string, unknown>;
        return {
            suggestion: typeof parsed.suggestion === "string" ? parsed.suggestion.trim() : undefined,
            prompt: typeof parsed.prompt === "string" ? parsed.prompt.trim() : undefined,
        };
    } catch {
        return {};
    }
}

export class SuggestProjectImageIdea {
    constructor(
        private readonly platformConfigRepository: PlatformConfigRepository,
        private readonly promptExecutionLogRepository: PromptExecutionLogRepository,
        private readonly getLlmCatalog: GetLlmCatalog,
    ) { }

    async execute(input: {
        projectId: string;
        userId: string;
        productKey: string;
        rawPrompt?: string;
        packet: ImagePromptContextPacket;
        projectPresetId?: string;
        usedMoodboard: boolean;
        usedUserProfile: boolean;
        provider?: string;
        model?: string;
    }): Promise<SuggestProjectImageIdeaResult> {
        const startedAt = Date.now();
        const fallback = buildFallbackSuggestion(input.packet, input.rawPrompt);
        const platformConfig = await this.platformConfigRepository.get().catch(() => null);
        const taskSettings = resolvePromptTaskSettingFromConfig(platformConfig, input.productKey, TASK_KEY);
        const { systemPrompt, userPrompt } = buildSuggestImageIdeaRequest({
            rawPrompt: input.rawPrompt,
            packet: input.packet,
            systemTemplate: taskSettings.systemTemplate,
        });

        const contextMeta = {
            projectPresetId: input.projectPresetId,
            projectType: input.packet.projectType,
            detectedDomain: [input.packet.projectName],
            assetIds: input.packet.selectedAssetIds,
            usedMoodboard: input.usedMoodboard,
            usedUserProfile: input.usedUserProfile,
        };
        /** A refusal before any call was dispatched (no provider, no key): one failed row. */
        const persistRefusal = async (suggestion: string, errorMessage: string, provider?: string, model?: string) => {
            await this.promptExecutionLogRepository.create({
                taskKey: TASK_KEY,
                projectId: input.projectId,
                userId: input.userId,
                provider: provider ?? input.provider ?? taskSettings.provider ?? FALLBACK_PROVIDER,
                model: model ?? input.model ?? taskSettings.model ?? FALLBACK_MODEL,
                inputPrompt: input.rawPrompt ?? "",
                optimizedPrompt: suggestion,
                renderedSystemPrompt: systemPrompt,
                renderedUserPrompt: userPrompt,
                contextMeta,
                status: "failed",
                errorMessage,
                durationMs: Date.now() - startedAt,
            }).catch(() => { });
        };

        if (!taskSettings.enabled) {
            return {
                suggestion: fallback.suggestion,
                suggestedPrompt: fallback.suggestedPrompt,
                provider: input.provider ?? taskSettings.provider ?? FALLBACK_PROVIDER,
                model: input.model ?? taskSettings.model ?? FALLBACK_MODEL,
                durationMs: Date.now() - startedAt,
                skipped: true,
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
                await persistRefusal(fallback.suggestion, "No active provider/model configured for suggestion");
                return {
                    suggestion: fallback.suggestion,
                    suggestedPrompt: fallback.suggestedPrompt,
                    provider: FALLBACK_PROVIDER,
                    model: FALLBACK_MODEL,
                    durationMs: Date.now() - startedAt,
                    skipped: true,
                };
            }

            const providerCatalog = cascade.providerCatalog;
            const modelId = cascade.roleModel.id;

            const authHeader = resolveProviderAuthHeader(providerCatalog.provider, providerCatalog.authType);
            if (!authHeader && providerCatalog.authType !== "none") {
                await persistRefusal(fallback.suggestion, `Missing API key for provider ${providerCatalog.provider}`, providerCatalog.provider, modelId);
                return {
                    suggestion: fallback.suggestion,
                    suggestedPrompt: fallback.suggestedPrompt,
                    provider: providerCatalog.provider,
                    model: modelId,
                    durationMs: Date.now() - startedAt,
                    skipped: true,
                };
            }

            const messages = [
                { role: "system", content: systemPrompt },
                { role: "user", content: userPrompt },
            ] as const;

            const endpoint = `${providerCatalog.baseUrl.replace(/\/$/, "")}/chat/completions`;
            // Journalled before dispatch (PP-027). Failing to journal must not fail the suggestion,
            // which already degrades to the fallback on any error.
            pendingLogId = await this.promptExecutionLogRepository.createPending({
                taskKey: TASK_KEY,
                projectId: input.projectId,
                userId: input.userId,
                endpoint,
                provider: providerCatalog.provider,
                model: modelId,
                inputPrompt: input.rawPrompt ?? "",
                renderedSystemPrompt: systemPrompt,
                renderedUserPrompt: userPrompt,
                contextMeta,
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
                throw new Error(`Suggest image provider error ${response.status}`);
            }

            const rawContent = String(payload?.choices?.[0]?.message?.content ?? "").trim();
            const parsed = parseSuggestionPayload(rawContent);
            const suggestion = parsed.suggestion || fallback.suggestion;
            const suggestedPrompt = parsed.prompt || fallback.suggestedPrompt;
            const usage = payload?.usage
                ? {
                    promptTokens: Number(payload.usage.prompt_tokens ?? 0),
                    completionTokens: Number(payload.usage.completion_tokens ?? 0),
                    totalTokens: Number(payload.usage.total_tokens ?? 0),
                }
                : estimateTokens({ messages: [...messages], outputText: rawContent || suggestion });

            // ── Cost ledger: the call was paid for; this flow used to write no row at all ──
            const priced = CostTransactionService.instance.record({
                userId: input.userId,
                projectId: input.projectId,
                resourceType: ResourceType.IMAGE_SUGGEST,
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
                    optimizedPrompt: suggestion,
                    durationMs: Date.now() - startedAt,
                    finishReason: payload?.choices?.[0]?.finish_reason ?? undefined,
                    rawResponse: rawContent,
                }).catch(() => { });
            }

            return {
                suggestion,
                suggestedPrompt,
                provider: providerCatalog.provider,
                model: modelId,
                durationMs: Date.now() - startedAt,
                skipped: false,
                usage,
                costEstimate,
            };
        } catch (error) {
            const message = error instanceof Error ? error.message : "Image suggestion failed";
            if (pendingLogId) {
                await this.promptExecutionLogRepository.complete(pendingLogId, {
                    status: "failed",
                    errorMessage: message,
                    optimizedPrompt: fallback.suggestion,
                    durationMs: Date.now() - startedAt,
                }).catch(() => { });
            } else {
                await persistRefusal(fallback.suggestion, message);
            }
            return {
                suggestion: fallback.suggestion,
                suggestedPrompt: fallback.suggestedPrompt,
                provider: input.provider ?? taskSettings.provider ?? FALLBACK_PROVIDER,
                model: input.model ?? taskSettings.model ?? FALLBACK_MODEL,
                durationMs: Date.now() - startedAt,
                skipped: true,
            };
        }
    }
}
