import { buildChatCompletionRequestBody } from "../llm/chatRequestAdapter";
import { buildDidacticPrompt } from "../llm/didacticPrompts";
import { costEstimateOf } from "../cost/CostTransactionService";
import { providerGateway } from "../billing/ProviderGateway";
import { ResourceType } from "../../domain/entities/CostTransaction";
import type { PreviewSnapshot } from "../../domain/entities/PreviewSnapshot";
import type { DidacticQnaEntry, DidacticQnaFocus } from "../../domain/entities/DidacticQnaEntry";
import type { DidacticQnaRepository } from "../../domain/repositories/DidacticQnaRepository";
import type { PromptExecutionLogRepository } from "../../domain/repositories/PromptExecutionLogRepository";
import { runInCreditAction } from "../billing/creditActionScope";
import { CreditStoppedError } from "../billing/SpendGate";

const TASK_KEY = "didactic_ask";

interface LlmContext {
    provider: string;
    model: string;
    baseUrl: string;
    apiKey: string;
    temperature: number;
    maxTokens: number;
}

interface Input {
    projectId: string;
    userId: string;
    snapshotId: string;
    snapshot: PreviewSnapshot;
    question: string;
    focus?: DidacticQnaFocus;
    uiLanguage: "it" | "en";
    llmContext: LlmContext;
    /** Correlation keys — see docs/specs/WORK_SESSION_TRACING_SPEC.md §3. */
    workSessionId?: string;
    pipelineRunId?: string;
}

interface Output {
    answer: string;
    usage?: { promptTokens: number; completionTokens: number; totalTokens: number };
    model: string;
    provider: string;
}

export class AskDidacticQuestion {
    constructor(
        private repo: DidacticQnaRepository,
        /**
         * Optional so existing callers and tests keep working, but every production wiring should
         * pass it: without it this call records its cost and nothing else — we would know what the
         * Q&A cost and nothing about what was asked or what the model answered
         * (docs/specs/WORK_SESSION_TRACING_SPEC.md §2).
         */
        private readonly promptExecutionLogRepository?: PromptExecutionLogRepository,
    ) {}

    async streamTokens(
        input: Input,
        onToken: (delta: string) => void
    ): Promise<{ fullAnswer: string; usage?: { promptTokens: number; completionTokens: number; totalTokens: number }; model: string; provider: string }> {
        // One paid user action (C2, ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §10.2): its calls share one prepaid hold.
        return runInCreditAction("didactic.ask", async () => {
            const { snapshot, llmContext, uiLanguage, question, focus } = input;

            const { system, user } = buildDidacticPrompt({
                mode: "ask",
                artifacts: snapshot.artifacts,
                promptingTrace: snapshot.metadata?.promptingTrace,
                focus: focus
                    ? {
                          kind: focus.kind,
                          pfId: focus.pfId,
                          outerHtml: focus.outerHtml,
                          lineRange: focus.lineRange,
                          selectedText: focus.selectedText,
                      }
                    : undefined,
                question,
                uiLanguage,
            });

            const body = buildChatCompletionRequestBody({
                provider: llmContext.provider,
                model: llmContext.model,
                messages: [
                    { role: "system", content: system },
                    { role: "user", content: user },
                ],
                maxTokens: llmContext.maxTokens,
                temperature: llmContext.temperature,
            });

            const url = `${llmContext.baseUrl}/chat/completions`;
            const headers: Record<string, string> = {
                "Content-Type": "application/json",
                Authorization: `Bearer ${llmContext.apiKey}`,
            };

            const startedAt = Date.now();

            // Journalled before dispatch, never after: a record written only on success cannot explain a
            // call that never came back. Failing to journal must not fail the answer — the id is optional
            // from here on (docs/specs/WORK_SESSION_TRACING_SPEC.md §2).
            const pendingLogId = this.promptExecutionLogRepository && input.projectId && input.userId
                ? await this.promptExecutionLogRepository.createPending({
                    taskKey: TASK_KEY,
                    projectId: input.projectId,
                    userId: input.userId,
                    workSessionId: input.workSessionId,
                    pipelineRunId: input.pipelineRunId,
                    pipelineStage: "didactic_ask",
                    endpoint: url,
                    provider: llmContext.provider,
                    model: llmContext.model,
                    inputPrompt: question.slice(0, 2000),
                    renderedSystemPrompt: system,
                    renderedUserPrompt: user,
                    contextMeta: { usedMoodboard: false, usedUserProfile: false },
                }).then((log) => log.id).catch(() => null)
                : null;

            try {
                // One attempt on the cost ledger, whatever its end (C0): the gateway writes the row, at
                // the provider's own figure when it reports one (OpenRouter sends `usage.cost` in the
                // final chunk). It never throws for an HTTP or read error; those become the same thrown
                // errors as before, after their row (failed, or interrupted and priced on the partial
                // reply) is written. No abort is added: a closed client does not stop this call.
                let fullAnswer = "";
                const streamed = await providerGateway().callStream({
                    userId: input.userId,
                    projectId: input.projectId,
                    resourceType: ResourceType.LLM_DIDACTIC_ASK,
                    resourceSubtype: llmContext.model,
                    provider: llmContext.provider,
                    model: llmContext.model,
                    sourceRef: pendingLogId ? { promptExecutionLogId: pendingLogId } : {},
                    meta: { provider: llmContext.provider, model: llmContext.model, snapshotId: input.snapshotId },
                }, {
                    endpoint: url,
                    headers,
                    body: { ...body, stream: true },
                }, {
                    answer: (delta) => {
                        fullAnswer += delta;
                        onToken(delta);
                    },
                }, {
                    usageFallback: { kind: "zero" },
                });

                if (streamed.kind === "http-error") {
                    throw new Error(`LLM request failed: ${streamed.status} ${streamed.errorBody || "unknown"}`);
                }
                if (streamed.kind === "read-error") throw streamed.error;
                // The account's prepaid credit ran out mid-answer (C2 §10.6): the partial reached the
                // user as it streamed, its row is written, and the error says why it stopped.
                if (streamed.kind === "stopped" && streamed.budgetStop === "credit") throw new CreditStoppedError();

                const usage = streamed.usage
                    ? {
                          promptTokens: streamed.usage.promptTokens,
                          completionTokens: streamed.usage.completionTokens,
                          totalTokens: streamed.usage.totalTokens,
                      }
                    : undefined;
                const finishReason = streamed.finishReason;
                const priced = streamed.priced;

                if (pendingLogId) {
                    const costEstimate = costEstimateOf(priced);

                    // `rawResponse` is the streamed reply exactly as accumulated from the provider's own
                    // deltas — nothing here re-renders or repairs it before it is journalled.
                    await this.promptExecutionLogRepository!.complete(pendingLogId, {
                        status: "succeeded",
                        durationMs: Date.now() - startedAt,
                        usage,
                        costEstimate,
                        finishReason,
                        rawResponse: fullAnswer,
                    }).catch(() => undefined);
                }

                return { fullAnswer, usage, model: llmContext.model, provider: llmContext.provider };
            } catch (error) {
                if (pendingLogId) {
                    await this.promptExecutionLogRepository!.complete(pendingLogId, {
                        status: "failed",
                        durationMs: Date.now() - startedAt,
                        errorMessage: error instanceof Error ? error.message : String(error),
                    }).catch(() => undefined);
                }
                throw error;
            }
        });
    }

    async persist(input: Input & Output): Promise<DidacticQnaEntry> {
        const entry: DidacticQnaEntry = {
            id: crypto.randomUUID(),
            projectId: input.projectId,
            userId: input.userId,
            snapshotId: input.snapshotId,
            focus: input.focus,
            question: input.question,
            answer: input.answer,
            model: input.model,
            provider: input.provider,
            usage: input.usage,
            createdAt: new Date(),
        };
        return this.repo.insert(entry);
    }
}
