import { afterEach, describe, expect, it, vi } from "vitest";
import { Readable } from "stream";

vi.mock("../../../config", () => ({
    env: {
        enrichmentEnabled: true,
        enrichmentInjectLayerD: true,
        providerApiKeys: {},
        LLM_DEFAULT_PROVIDER: "siliconflow",
        LLM_MAX_COMPLETION_TOKENS: 32000,
        COST_POLICY_TEXT_EUR_PER_1K_TOKENS: 0.002,
        COST_POLICY_IMAGE_EUR_PER_ASSET: 0.02,
        COST_POLICY_VIDEO_EUR_PER_ASSET: 0.2,
        COST_POLICY_USD_TO_EUR_RATE: 0.92,
        COST_POLICY_PROVIDER_MARKUP_FACTOR: 1.2,
    },
}));

import { OptimizeUserPrompt } from "../OptimizeUserPrompt";

function streamResponse(lines: string[]) {
    const encoder = new TextEncoder();
    return new Response(
        new ReadableStream({
            start(controller) {
                controller.enqueue(encoder.encode(lines.join("\n")));
                controller.close();
            },
        }),
        { status: 200 },
    );
}

function makeReadyTrace() {
    return {
        assetId: "asset-1",
        projectId: "project-1",
        userId: "user-1",
        assetKind: "txt",
        provenance: {
            traceVersion: 1,
            enrichmentStatus: "ready",
            enrichedAt: new Date(),
            processingMs: 25,
            parserName: "text",
            parserVersion: "1.0.0",
            llmProvider: null,
            llmModel: null,
            llmTokensUsed: null,
            llmCostEur: null,
            errorMessage: null,
        },
        textLayer: {
            wordCount: 12,
            charCount: 72,
            languageHint: "it",
            pageCount: 1,
            sectionCount: 1,
            extractedTextSnippet: "Contesto allegato: usare il catalogo Jazz Milano e il tono premium.",
            fullTextStored: false,
        },
        documentBrief: null,
        structuredData: null,
        colorPalette: null,
        visualAnalysis: null,
        designSignals: null,
        distilledTitle: "Brand Brief",
        distilledSummary: "Documento guida per il brand.",
        distilledTags: ["brand"],
        distilledColors: [],
        renderedFragment: null,
    };
}

function createUseCase(platformConfig: unknown = null, overrides?: {
    assets?: any[];
    assetRepository?: { listByProject: ReturnType<typeof vi.fn> };
    storageText?: string;
    catalog?: unknown;
    resolvePipelineModelLock?: { dispatch: ReturnType<typeof vi.fn>; createRun: ReturnType<typeof vi.fn> };
}) {
    const projectRepository = {
        findByIdForUser: vi.fn(async () => ({
            id: "project-1",
            ownerUserId: "user-1",
            name: "Studio Demo",
            presetId: "landing_page",
            createdAt: new Date(),
            updatedAt: new Date(),
        })),
    };
    const moodboardRepository = { findByProjectId: vi.fn(async () => null) };
    const userStyleProfileRepository = { findByUserId: vi.fn(async () => null) };
    const assetRepository = overrides?.assetRepository ?? { listByProject: vi.fn(async () => overrides?.assets ?? []) };
    const platformConfigRepository = { get: vi.fn(async () => platformConfig) };
    const userRepository = { incrementTokensConsumed: vi.fn(async () => undefined) };
    const promptExecutionLogRepository = {
        create: vi.fn(async () => undefined),
        createPending: vi.fn(async () => ({ id: "log-1" })),
        complete: vi.fn(async () => ({ id: "log-1" })),
    };
    const getLlmCatalog = {
        execute: vi.fn(async () => overrides?.catalog ?? {
            source: "env",
            providers: [{
                provider: "siliconflow",
                baseUrl: "https://llm.test/v1",
                apiType: "openai-compatible",
                authType: "none",
                isActive: true,
                models: [{
                    id: "MiniMaxAI/MiniMax-M2.5",
                    provider: "siliconflow",
                    role: "dialogue",
                    capabilities: ["chat"],
                    isDefault: true,
                    isFallback: false,
                    isActive: true,
                }],
                createdAt: new Date(),
                updatedAt: new Date(),
            }],
        }),
    };
    const storage = {
        uploadFilePath: vi.fn((_userId: string, _projectId: string, storedFilename: string) => storedFilename),
        createReadStream: vi.fn(async () => Readable.from([overrides?.storageText ?? ""])),
    };
    const resolvePipelineModelLock = overrides?.resolvePipelineModelLock ?? {
        dispatch: vi.fn(async () => {
            throw new Error("resolvePipelineModelLock.dispatch should not be called on the legacy path");
        }),
        createRun: vi.fn(),
    };

    return {
        useCase: new OptimizeUserPrompt(
            projectRepository as any,
            moodboardRepository as any,
            userStyleProfileRepository as any,
            assetRepository as any,
            platformConfigRepository as any,
            userRepository as any,
            promptExecutionLogRepository as any,
            getLlmCatalog as any,
            resolvePipelineModelLock as any,
            storage as any,
        ),
        promptExecutionLogRepository,
        resolvePipelineModelLock,
    };
}

describe("OptimizeUserPrompt", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });

    it("uses streamed reasoning text as the optimized prompt when content chunks are empty", async () => {
        vi.stubGlobal("fetch", vi.fn(async () => streamResponse([
            'data: {"choices":[{"delta":{"reasoning_content":"<think>analisi interna</think>Landing page concreta con hero fotografico e CTA chiara."}}]}',
            'data: {"choices":[{"finish_reason":"stop"}],"usage":{"prompt_tokens":10,"completion_tokens":5,"total_tokens":15}}',
            "data: [DONE]",
            "",
        ])));

        const { useCase, promptExecutionLogRepository } = createUseCase();
        const thinkingChunks: string[] = [];
        const answerChunks: string[] = [];

        const result = await useCase.executeStream({
            projectId: "project-1",
            userId: "user-1",
            rawPrompt: "Landing page",
        }, {
            onThinking: (chunk) => thinkingChunks.push(chunk),
            onAnswer: (chunk) => answerChunks.push(chunk),
        });

        expect(result.optimizedPrompt).toBe("Landing page concreta con hero fotografico e CTA chiara.");
        expect(result.rawResponse).toContain("Landing page concreta");
        expect(thinkingChunks.join("")).toContain("Landing page concreta");
        expect(answerChunks).toEqual([]);
        // Journalled before dispatch, completed after: never a single post-call write.
        expect(promptExecutionLogRepository.createPending).toHaveBeenCalledOnce();
        expect(promptExecutionLogRepository.create).not.toHaveBeenCalled();
        expect(promptExecutionLogRepository.complete).toHaveBeenCalledWith("log-1", expect.objectContaining({
            optimizedPrompt: "Landing page concreta con hero fotografico e CTA chiara.",
            status: "succeeded",
        }));
    });

    it("sends the expanded budget for a persisted legacy zero-effort optimizer setting", async () => {
        const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => new Response(JSON.stringify({
            choices: [{
                message: { content: "Prompt ottimizzato completo." },
                finish_reason: "stop",
            }],
            usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
        }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
        }));
        vi.stubGlobal("fetch", fetchMock);

        const { useCase } = createUseCase({
            governanceByProduct: {
                default: {
                    promptTaskSettings: {
                        zero_effort_optimize: {
                            maxCompletionTokens: 1200,
                        },
                    },
                },
            },
        });

        await useCase.execute({
            projectId: "project-1",
            userId: "user-1",
            rawPrompt: "Landing page",
            taskKey: "zero_effort_optimize",
        });

        const requestBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
        expect(requestBody.max_tokens).toBe(32000);
    });

    it("waits for pending Layer D document enrichment before zero-effort optimization", async () => {
        vi.useFakeTimers();
        const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => new Response(JSON.stringify({
            choices: [{
                message: { content: "Prompt ottimizzato con il contesto allegato." },
                finish_reason: "stop",
            }],
            usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
        }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
        }));
        vi.stubGlobal("fetch", fetchMock);

        const pendingAsset = {
            id: "asset-1",
            projectId: "project-1",
            userId: "user-1",
            originalName: "brand-brief.txt",
            mimeType: "text/plain",
            fileSize: 120,
            source: "upload",
            scope: "project",
            storedFilename: "brand-brief.txt",
            label: null,
            useInProject: true,
            styleRole: undefined,
            descriptionText: null,
            externalUrl: null,
            generationStatus: null,
            generationPrompt: null,
            generationMetadata: null,
            semanticMetadata: null,
            enrichmentTrace: null,
            createdAt: new Date(),
        };
        const readyAsset = { ...pendingAsset, enrichmentTrace: makeReadyTrace() };
        const assetRepository = {
            listByProject: vi.fn()
                .mockResolvedValueOnce([pendingAsset])
                .mockResolvedValue([readyAsset]),
        };
        const { useCase } = createUseCase(null, {
            assetRepository,
        });

        const pending = useCase.execute({
            projectId: "project-1",
            userId: "user-1",
            rawPrompt: "Crea una landing per eventi musicali",
            taskKey: "zero_effort_optimize",
        });
        await vi.advanceTimersByTimeAsync(1_500);
        await pending;

        expect(assetRepository.listByProject).toHaveBeenCalledTimes(2);
        const requestBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
        const messages = requestBody.messages as Array<{ role: string; content: string }>;
        expect(messages.map((message) => message.content).join("\n")).toContain("LAYER D");
        expect(messages.map((message) => message.content).join("\n")).toContain("catalogo Jazz Milano");
    });

    // ── resolveModelSelection pin: byte-identical (provider, model) vs. pre-refactor inline cascade ──

    // DELIBERATE BEHAVIOR CHANGE, 2026-09-07. This used to assert the KNOWN-DIVERGENCE: an
    // override model was forwarded to the provider without ever checking it was in the catalog.
    // The workspace sends the user's live selection to this call, so that meant the user's prompt
    // could be optimized by a model id no provider offers. The catalog is now verified, and a
    // choice that cannot be honored is refused instead of substituted.
    it("model resolution: refuses an override model that is not in the catalog, and says which", async () => {
        const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
        vi.stubGlobal("fetch", fetchMock);

        const { useCase } = createUseCase();

        await expect(useCase.execute({
            projectId: "project-1",
            userId: "user-1",
            rawPrompt: "Landing page",
            provider: "siliconflow",
            model: "some-other-model-not-in-catalog",
        })).rejects.toMatchObject({
            statusCode: 409,
            code: "SELECTED_MODEL_UNAVAILABLE",
        });

        // Refused before spending anything: no request ever reached the provider.
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("model resolution: the refusal journals the model that was actually asked for", async () => {
        // persistFailureLog falls back to the hardcoded FALLBACK_PROVIDER/FALLBACK_MODEL when no
        // execution context exists yet, so a throw that does not carry the attempted target makes
        // the journal claim the call aimed at siliconflow/MiniMax-M3 — a model nobody named.
        vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
        const { useCase, promptExecutionLogRepository } = createUseCase();

        await expect(useCase.execute({
            projectId: "project-1",
            userId: "user-1",
            rawPrompt: "Landing page",
            provider: "openrouter",
            model: "definitely/not-real",
        })).rejects.toMatchObject({ code: "SELECTED_MODEL_UNAVAILABLE" });

        const logged = (promptExecutionLogRepository.create as unknown as { mock: { calls: unknown[][] } }).mock.calls.at(-1)?.[0] as
            { provider?: string; model?: string; status?: string } | undefined;
        expect(logged?.status).toBe("failed");
        expect(logged?.provider).toBe("openrouter");
        expect(logged?.model).toBe("definitely/not-real");
    });

    it("model resolution: no override falls through to the active dialogue-role default model", async () => {
        const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => new Response(JSON.stringify({
            choices: [{ message: { content: "Prompt ottimizzato." }, finish_reason: "stop" }],
            usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
        }), { status: 200, headers: { "Content-Type": "application/json" } }));
        vi.stubGlobal("fetch", fetchMock);

        const { useCase } = createUseCase();

        await useCase.execute({
            projectId: "project-1",
            userId: "user-1",
            rawPrompt: "Landing page",
        });

        const requestBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
        expect(requestBody.model).toBe("MiniMaxAI/MiniMax-M2.5");
    });

    it("model resolution: task-setting model wins over the catalog default when active in the catalog", async () => {
        const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => new Response(JSON.stringify({
            choices: [{ message: { content: "Prompt ottimizzato." }, finish_reason: "stop" }],
            usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
        }), { status: 200, headers: { "Content-Type": "application/json" } }));
        vi.stubGlobal("fetch", fetchMock);

        const catalog = {
            source: "env",
            providers: [{
                provider: "siliconflow",
                baseUrl: "https://llm.test/v1",
                apiType: "openai-compatible",
                authType: "none",
                isActive: true,
                models: [
                    {
                        id: "MiniMaxAI/MiniMax-M2.5",
                        provider: "siliconflow",
                        role: "dialogue",
                        capabilities: ["chat"],
                        isDefault: true,
                        isFallback: false,
                        isActive: true,
                    },
                    {
                        id: "deepseek-ai/DeepSeek-V3",
                        provider: "siliconflow",
                        role: "dialogue",
                        capabilities: ["chat"],
                        isDefault: false,
                        isFallback: false,
                        isActive: true,
                    },
                ],
                createdAt: new Date(),
                updatedAt: new Date(),
            }],
        };
        const { useCase } = createUseCase({
            governanceByProduct: {
                default: {
                    promptTaskSettings: {
                        optimize_user_prompt: {
                            provider: "siliconflow",
                            model: "deepseek-ai/DeepSeek-V3",
                        },
                    },
                },
            },
        }, { catalog });

        await useCase.execute({
            projectId: "project-1",
            userId: "user-1",
            rawPrompt: "Landing page",
            taskKey: "optimize_user_prompt",
        });

        const requestBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
        expect(requestBody.model).toBe("deepseek-ai/DeepSeek-V3");
    });

    // ── I13 strict cutover wave 1: pipelineRunId governs dispatch instead of the legacy cascade ──

    it("strict dispatch: uses the PipelineRun's locked provider/model and never calls the legacy cascade", async () => {
        const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => new Response(JSON.stringify({
            choices: [{ message: { content: "Prompt ottimizzato." }, finish_reason: "stop" }],
            usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
        }), { status: 200, headers: { "Content-Type": "application/json" } }));
        vi.stubGlobal("fetch", fetchMock);

        const dispatch = vi.fn(async () => ({
            run: {
                id: "run-1",
                modelLock: {
                    policy: "strict",
                    requested: { providerId: "siliconflow", modelId: "MiniMaxAI/MiniMax-M2.5", catalogRevision: "rev-1" },
                    effective: { providerId: "siliconflow", modelId: "MiniMaxAI/MiniMax-M2.5" },
                    selectedAt: new Date().toISOString(),
                    selectedBy: "catalog-proposal",
                },
            },
            blocked: null,
            lockApplies: true,
        }));
        const resolvePipelineModelLock = { dispatch, createRun: vi.fn() };

        const { useCase } = createUseCase(null, { resolvePipelineModelLock });

        await useCase.execute({
            projectId: "project-1",
            userId: "user-1",
            rawPrompt: "Landing page",
            pipelineRunId: "run-1",
        });

        expect(dispatch).toHaveBeenCalledWith({ runId: "run-1", ownerUserId: "user-1", projectId: "project-1", stage: "optimize" });
        const requestBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
        expect(requestBody.model).toBe("MiniMaxAI/MiniMax-M2.5");
    });

    it("strict dispatch: throws a 409 and never calls the provider when the lock is blocked", async () => {
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);

        const resolvePipelineModelLock = {
            dispatch: vi.fn(async () => ({
                run: {
                    id: "run-1",
                    modelLock: {
                        effective: { providerId: "openrouter", modelId: "moonshotai/Kimi-K3" },
                    },
                },
                blocked: { code: "MODEL_LOCK_UNAVAILABLE", stage: "optimize", at: new Date() },
            })),
            createRun: vi.fn(),
        };

        const { useCase, promptExecutionLogRepository } = createUseCase(null, { resolvePipelineModelLock });

        await expect(useCase.execute({
            projectId: "project-1",
            userId: "user-1",
            rawPrompt: "Landing page",
            pipelineRunId: "run-1",
        })).rejects.toMatchObject({ statusCode: 409, code: "MODEL_LOCK_UNAVAILABLE" });

        expect(fetchMock).not.toHaveBeenCalled();
        // I14.1 hardening: the audit journal must record the LOCKED model that failed to
        // dispatch, not the hardcoded FALLBACK_PROVIDER/FALLBACK_MODEL — a blocked strict
        // dispatch never even resolved a PreparedExecutionContext, so before this fix
        // persistFailureLog silently fabricated a model that was never actually targeted.
        expect(promptExecutionLogRepository.create).toHaveBeenCalledWith(expect.objectContaining({
            provider: "openrouter",
            model: "moonshotai/Kimi-K3",
            status: "failed",
        }));
    });

    it("strict dispatch: throws a 409 when the locked provider is no longer in the active catalog", async () => {
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);

        const resolvePipelineModelLock = {
            dispatch: vi.fn(async () => ({
                run: {
                    id: "run-1",
                    modelLock: {
                        policy: "strict",
                        requested: { providerId: "openrouter", modelId: "some/model", catalogRevision: "rev-1" },
                        effective: { providerId: "openrouter", modelId: "some/model" },
                        selectedAt: new Date().toISOString(),
                        selectedBy: "catalog-proposal",
                    },
                },
                blocked: null,
                lockApplies: true,
            })),
            createRun: vi.fn(),
        };

        const { useCase } = createUseCase(null, { resolvePipelineModelLock });

        await expect(useCase.execute({
            projectId: "project-1",
            userId: "user-1",
            rawPrompt: "Landing page",
            pipelineRunId: "run-1",
        })).rejects.toMatchObject({ statusCode: 409, code: "MODEL_LOCK_UNAVAILABLE" });

        expect(fetchMock).not.toHaveBeenCalled();
    });

});
