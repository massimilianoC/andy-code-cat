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
import { costEstimateOf } from "../cost/CostTransactionService";
import { providerGateway } from "../billing/ProviderGateway";
import { ResourceType } from "../../domain/entities/CostTransaction";
import { resolveProviderAuthHeader } from "../llm/providerAuth";
import { isSpendRefusal } from "../billing/SpendGate";
import { runInCreditAction } from "../billing/creditActionScope";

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
        // One paid user action (C2, ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §10.2): its calls share one prepaid hold.
        return runInCreditAction("image.suggest", async () => {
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

                // One attempt on the cost ledger, whatever its end (C0): the gateway writes the row before
                // this use case hears the result; a network error is rethrown and degrades to the fallback.
                const call = await providerGateway().callJson({
                    userId: input.userId,
                    projectId: input.projectId,
                    resourceType: ResourceType.IMAGE_SUGGEST,
                    resourceSubtype: modelId,
                    provider: providerCatalog.provider,
                    model: modelId,
                    sourceRef: pendingLogId ? { promptExecutionLogId: pendingLogId } : {},
                    meta: {
                        taskKey: TASK_KEY,
                        provider: providerCatalog.provider,
                        model: modelId,
                    },
                }, {
                    endpoint,
                    headers: {
                        "Content-Type": "application/json",
                        ...(authHeader ? { Authorization: authHeader } : {}),
                    },
                    body: buildChatCompletionRequestBody({
                        provider: providerCatalog.provider,
                        model: modelId,
                        maxTokens: Math.min(taskSettings.maxCompletionTokens, env.LLM_MAX_COMPLETION_TOKENS),
                        temperature: taskSettings.temperature,
                        messages: [...messages],
                    }),
                }, {
                    pricing: { kind: "chat", usageFallback: { kind: "estimate", messages: [...messages] } },
                });

                const payload = call.json ?? {};
                if (!call.ok) {
                    throw new Error(`Suggest image provider error ${call.status}`);
                }

                const rawContent = String(payload?.choices?.[0]?.message?.content ?? "").trim();
                const parsed = parseSuggestionPayload(rawContent);
                const suggestion = parsed.suggestion || fallback.suggestion;
                const suggestedPrompt = parsed.prompt || fallback.suggestedPrompt;
                // The ledger row is the gateway's; the journal and the caller get the same tokens and figure.
                const units = call.priced.input.units ?? {};
                const usage: SuggestionUsage = {
                    promptTokens: units.promptTokens ?? 0,
                    completionTokens: units.completionTokens ?? 0,
                    totalTokens: units.totalTokens ?? 0,
                };
                const priced = call.priced;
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
                // A spend refusal reaches the user with its reason, not as a canned suggestion.
                if (isSpendRefusal(error)) throw error;
                return {
                    suggestion: fallback.suggestion,
                    suggestedPrompt: fallback.suggestedPrompt,
                    provider: input.provider ?? taskSettings.provider ?? FALLBACK_PROVIDER,
                    model: input.model ?? taskSettings.model ?? FALLBACK_MODEL,
                    durationMs: Date.now() - startedAt,
                    skipped: true,
                };
            }
        });
    }
}
