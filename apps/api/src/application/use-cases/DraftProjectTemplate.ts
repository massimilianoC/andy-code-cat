import type { ProjectPreset } from "../../domain/entities/ProjectPreset";
import { resolvePromptTaskSettingFromConfig } from "../../domain/entities/PlatformConfig";
import type { PlatformConfigRepository } from "../../domain/repositories/PlatformConfigRepository";
import type { PromptExecutionLogRepository } from "../../domain/repositories/PromptExecutionLogRepository";
import type { UserRepository } from "../../domain/repositories/UserRepository";
import type { GetLlmCatalog } from "./GetLlmCatalog";
import { resolveComposerCascade } from "../llm/catalogModels";
import { buildDraftProjectTemplateRequest } from "../prompting/draftProjectTemplateInstruction";
import type { CostEstimate } from "../../domain/entities/Conversation";
import { buildChatCompletionRequestBody } from "../llm/chatRequestAdapter";
import { resolveProviderAuthHeader } from "../llm/providerAuth";
import { env } from "../../config";
import { CostTransactionService, costEstimateOf } from "../cost/CostTransactionService";
import { llmCallCost } from "../cost/resolveLlmCallCost";
import { ResourceType } from "../../domain/entities/CostTransaction";

const TASK_KEY = "draft_template_model";
const INTERNAL_PROJECT_ID = "admin-template-registry";

interface DraftTemplateUsage {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
}

export interface DraftProjectTemplateResult {
    draft: Partial<ProjectPreset>;
    provider: string;
    model: string;
    usage?: DraftTemplateUsage;
    costEstimate?: CostEstimate;
    durationMs: number;
    rawResponse?: string;
}

function estimateTokens(messages: Array<{ content: string }>, outputText: string): DraftTemplateUsage {
    const promptChars = messages.reduce((acc, msg) => acc + msg.content.length, 0);
    const promptTokens = Math.max(1, Math.round(promptChars / 4));
    const completionTokens = Math.max(1, Math.round(outputText.length / 4));
    return {
        promptTokens,
        completionTokens,
        totalTokens: promptTokens + completionTokens,
    };
}

function stripCodeFences(text: string): string {
    return text
        .replace(/^```json\s*/i, "")
        .replace(/^```\s*/i, "")
        .replace(/```$/i, "")
        .trim();
}

function parseDraft(text: string, fallbackCategory?: string): Partial<ProjectPreset> {
    const cleaned = stripCodeFences(text);
    const candidate = cleaned.match(/\{[\s\S]*\}/)?.[0] ?? cleaned;

    try {
        const parsed = JSON.parse(candidate) as Partial<ProjectPreset>;
        return {
            ...parsed,
            category: parsed.category ?? fallbackCategory ?? "custom",
            tags: Array.isArray(parsed.tags) ? parsed.tags.filter(Boolean) : [],
            briefGuideQuestions: Array.isArray(parsed.briefGuideQuestions) ? parsed.briefGuideQuestions.filter(Boolean).slice(0, 8) : [],
        };
    } catch {
        return {
            category: fallbackCategory ?? "custom",
            hint: "AI draft generated — review before publishing",
            tags: fallbackCategory ? [fallbackCategory] : [],
            briefTemplate: cleaned.slice(0, 2000),
            styleTemplate: "Refine visual direction after review.",
            briefGuideQuestions: [],
            outputSpec: {
                pageModel: "single_page",
                sectionModel: "scroll",
                printReady: false,
                systemPromptModule: cleaned.slice(0, 4000),
            },
        };
    }
}

export class DraftProjectTemplate {
    constructor(
        private readonly platformConfigRepository: PlatformConfigRepository,
        private readonly promptExecutionLogRepository: PromptExecutionLogRepository,
        private readonly userRepository: UserRepository,
        private readonly getLlmCatalog: GetLlmCatalog,
    ) { }

    async execute(input: {
        userId: string;
        instructions: string;
        category?: string;
        labelHint?: string;
        existingDraft?: {
            label?: string;
            hint?: string;
            category?: string;
            tags?: string[];
            briefTemplate?: string;
            styleTemplate?: string;
            outputSpec?: Partial<ProjectPreset["outputSpec"]>;
        } | null;
    }): Promise<DraftProjectTemplateResult> {
        const startedAt = Date.now();
        const platformConfig = await this.platformConfigRepository.get().catch(() => null);
        const taskSettings = resolvePromptTaskSettingFromConfig(platformConfig, "default", TASK_KEY);
        const { systemPrompt, userPrompt } = buildDraftProjectTemplateRequest({
            instructions: input.instructions,
            category: input.category,
            labelHint: input.labelHint,
            existingDraft: input.existingDraft,
            taskSettings,
        });

        const catalog = await this.getLlmCatalog.execute();
        // Single shared cascade (see AGENTS.md Rule Zero's second corollary) — routes through the
        // same verified resolution the rest of the composer uses instead of a private reimplementation.
        const cascade = resolveComposerCascade({
            providers: catalog.providers,
            requestedProvider: taskSettings.provider,
            requestedModel: taskSettings.model,
            pipelineRole: "dialogue",
            envDefaultProvider: env.LLM_DEFAULT_PROVIDER,
        });

        if (!cascade.providerCatalog || !cascade.roleModel) {
            throw new Error("No active LLM provider/model configured for template drafting");
        }

        const providerCatalog = cascade.providerCatalog;
        const modelId = cascade.roleModel.id;

        const authHeader = resolveProviderAuthHeader(providerCatalog.provider, providerCatalog.authType);
        if (!authHeader && providerCatalog.authType !== "none") {
            throw new Error(`Missing API key for provider ${providerCatalog.provider}`);
        }

        const messages = [
            { role: "system" as const, content: systemPrompt },
            { role: "user" as const, content: userPrompt },
        ];

        const endpoint = `${providerCatalog.baseUrl.replace(/\/$/, "")}/chat/completions`;
        // Journalled before dispatch (PP-027); failing to journal does not block the draft.
        const pendingLogId = await this.promptExecutionLogRepository.createPending({
            taskKey: TASK_KEY,
            projectId: INTERNAL_PROJECT_ID,
            userId: input.userId,
            endpoint,
            provider: providerCatalog.provider,
            model: modelId,
            inputPrompt: input.instructions,
            renderedSystemPrompt: systemPrompt,
            renderedUserPrompt: userPrompt,
            contextMeta: {
                projectType: input.labelHint,
                detectedDomain: [input.category ?? "template-model"].filter(Boolean),
                assetIds: [],
                usedMoodboard: false,
                usedUserProfile: false,
            },
        }).then((log) => log.id).catch(() => null);
        const failJournal = async (errorMessage: string, rawResponse?: string) => {
            if (!pendingLogId) return;
            await this.promptExecutionLogRepository.complete(pendingLogId, {
                status: "failed",
                errorMessage,
                durationMs: Date.now() - startedAt,
                ...(rawResponse ? { rawResponse } : {}),
            }).catch(() => undefined);
        };

        let payload: Record<string, any>;
        try {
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
                    messages,
                })),
            });
            payload = await response.json().catch(() => ({}));
            if (!response.ok) {
                throw new Error(`Template drafting provider error ${response.status}`);
            }
        } catch (error) {
            await failJournal(error instanceof Error ? error.message : "Template drafting call failed");
            throw error;
        }

        const rawResponse = String(payload?.choices?.[0]?.message?.content ?? "").trim();
        const usage = payload?.usage
            ? {
                promptTokens: Number(payload.usage.prompt_tokens ?? 0),
                completionTokens: Number(payload.usage.completion_tokens ?? 0),
                totalTokens: Number(payload.usage.total_tokens ?? 0),
            }
            : estimateTokens(messages, rawResponse);

        this.userRepository.incrementTokensConsumed(input.userId, usage.totalTokens).catch(() => undefined);

        // Cost ledger: the provider answered, so the call is paid for whether or not the draft parses.
        const priced = CostTransactionService.instance.record({
            userId: input.userId,
            projectId: INTERNAL_PROJECT_ID,
            resourceType: ResourceType.LLM_TEMPLATE_DRAFT,
            resourceSubtype: modelId,
            ...llmCallCost({ provider: providerCatalog.provider, modelId, providerUsage: payload?.usage, usage }),
            sourceRef: pendingLogId ? { promptExecutionLogId: pendingLogId } : {},
            meta: {
                taskKey: TASK_KEY,
                provider: providerCatalog.provider,
                model: modelId,
                category: input.category,
            },
        });
        const costEstimate = costEstimateOf(priced);

        let draft: Partial<ProjectPreset>;
        try {
            draft = parseDraft(rawResponse, input.category);
        } catch (error) {
            await failJournal(error instanceof Error ? error.message : "Template draft could not be parsed", rawResponse);
            throw error;
        }

        if (pendingLogId) {
            await this.promptExecutionLogRepository.complete(pendingLogId, {
                status: "succeeded",
                usage,
                costEstimate,
                optimizedPrompt: JSON.stringify(draft),
                durationMs: Date.now() - startedAt,
                rawResponse,
            }).catch(() => undefined);
        }

        return {
            draft,
            provider: providerCatalog.provider,
            model: modelId,
            usage,
            costEstimate,
            durationMs: Date.now() - startedAt,
            rawResponse,
        };
    }
}
