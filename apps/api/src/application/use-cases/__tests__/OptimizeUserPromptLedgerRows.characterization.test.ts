import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Readable } from "stream";

/**
 * The cost-ledger row a successful prompt optimization writes (plain and streamed), pinned so the
 * move of both calls onto the provider gateway (C0 M2) can be proven to keep it. Rows are read from
 * whichever writer the code under test uses: the cost service's `record` (hand-written record) or
 * the gateway's test ledger.
 */
vi.mock("../../../config", () => ({
    env: {
        enrichmentEnabled: true,
        enrichmentInjectLayerD: true,
        providerApiKeys: { openrouter: "test-key" },
        LLM_DEFAULT_PROVIDER: "siliconflow",
        LLM_MAX_COMPLETION_TOKENS: 32000,
        COST_POLICY_TEXT_EUR_PER_1K_TOKENS: 0.002,
        COST_POLICY_IMAGE_EUR_PER_ASSET: 0.02,
        COST_POLICY_VIDEO_EUR_PER_ASSET: 0.2,
        COST_POLICY_USD_TO_EUR_RATE: 0.92,
        COST_POLICY_PROVIDER_MARKUP_FACTOR: 1.2,
    },
}));

import { CostTransactionService } from "../../cost/CostTransactionService";
import { testLedger } from "../../../testing/providerGatewaySetup";
import { OptimizeUserPrompt } from "../OptimizeUserPrompt";

function streamResponse(lines: string[]) {
    const encoder = new TextEncoder();
    return new Response(new ReadableStream({
        start(controller) {
            controller.enqueue(encoder.encode(lines.join("\n")));
            controller.close();
        },
    }), { status: 200 });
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

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let handRows: Array<any> = [];

function rows() {
    return [...handRows, ...testLedger.rows].map((priced) => ({
        resourceType: priced.input.resourceType,
        resourceSubtype: priced.input.resourceSubtype,
        units: priced.input.units,
        providerCostUsd: priced.providerCostUsd,
        costBasis: priced.costBasis,
        sourceRef: priced.input.sourceRef,
        meta: { taskKey: priced.input.meta?.taskKey, provider: priced.input.meta?.provider, model: priced.input.meta?.model },
        totalEur: priced.totalEur,
    }));
}

const catalogOf = (provider: "siliconflow" | "openrouter") => ({
    source: "env",
    providers: [{
        provider, baseUrl: "https://llm.test/v1", apiType: "openai-compatible",
        authType: provider === "openrouter" ? "bearer" : "none", isActive: true,
        models: [{ id: "vendor/model-x", provider, role: "dialogue", capabilities: ["chat"], isDefault: true, isFallback: false, isActive: true }],
        createdAt: new Date(), updatedAt: new Date(),
    }],
});

const INPUT = { projectId: "project-1", userId: "user-1", rawPrompt: "Landing page per un forno", conversationId: "conv-1", sessionId: "sess-1" };
const TEXT = "Landing page concreta per un forno artigianale, con hero fotografico e CTA chiara.";

const jsonReply = (usage: Record<string, unknown> | undefined) => new Response(JSON.stringify({
    choices: [{ message: { content: TEXT }, finish_reason: "stop" }], usage,
}), { status: 200, headers: { "Content-Type": "application/json" } });

const sseReply = (usage: Record<string, unknown> | undefined) => streamResponse([
    `data: ${JSON.stringify({ choices: [{ delta: { content: TEXT } }] })}`,
    `data: ${JSON.stringify({ choices: [{ finish_reason: "stop" }], ...(usage ? { usage } : {}) })}`,
    "data: [DONE]",
    "",
]);

describe("OptimizeUserPrompt ledger rows (characterization)", () => {
    beforeEach(() => {
        handRows = [];
        const original = CostTransactionService.instance.record.bind(CostTransactionService.instance);
        vi.spyOn(CostTransactionService.instance, "record").mockImplementation((input) => {
            const priced = original(input);
            handRows.push(priced);
            return priced;
        });
    });
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    const run = async (kind: "plain" | "stream", provider: "siliconflow" | "openrouter", response: Response) => {
        vi.stubGlobal("fetch", vi.fn(async () => response));
        const { useCase } = createUseCase(null, { catalog: catalogOf(provider) });
        return kind === "plain" ? await useCase.execute(INPUT) : await useCase.executeStream(INPUT);
    };

    it("plain, SiliconFlow: the usage and the price table", async () => {
        const result = await run("plain", "siliconflow", jsonReply({ prompt_tokens: 1000, completion_tokens: 200, total_tokens: 1200 }));
        expect(rows()).toMatchSnapshot();
        expect(result.costEstimate?.amount).toBe(rows()[0]!.totalEur);
    });

    it("plain, OpenRouter: the provider's own cost", async () => {
        await run("plain", "openrouter", jsonReply({ prompt_tokens: 1000, completion_tokens: 200, total_tokens: 1200, cost: 0.0042 }));
        expect(rows()).toMatchSnapshot();
    });

    it("plain, no usage reported: tokens estimated from the text", async () => {
        const result = await run("plain", "siliconflow", jsonReply(undefined));
        expect(rows()).toMatchSnapshot();
        expect(result.usage?.totalTokens).toBe(rows()[0]!.units.totalTokens);
    });

    it("stream, SiliconFlow: the usage and the price table", async () => {
        await run("stream", "siliconflow", sseReply({ prompt_tokens: 1000, completion_tokens: 200, total_tokens: 1200 }));
        expect(rows()).toMatchSnapshot();
    });

    it("stream, OpenRouter: the provider's own cost", async () => {
        await run("stream", "openrouter", sseReply({ prompt_tokens: 1000, completion_tokens: 200, total_tokens: 1200, cost: 0.0042 }));
        expect(rows()).toMatchSnapshot();
    });

    it("stream, no usage reported: tokens estimated from the text", async () => {
        await run("stream", "siliconflow", sseReply(undefined));
        expect(rows()).toMatchSnapshot();
    });
});

describe("OptimizeUserPrompt ledger rows on failure (gateway)", () => {
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    const attempts = () => testLedger.rows.map((row) => ({
        outcome: row.input.outcome,
        basis: row.costBasis,
        totalEur: row.totalEur,
        status: row.input.meta?.httpStatus,
        errorKind: row.input.meta?.errorKind,
        totalTokens: row.input.units?.totalTokens,
    }));
    const useCase = () => createUseCase(null, { catalog: catalogOf("siliconflow") }).useCase;

    it("plain, non-2xx: one failed/none row at EUR 0 and the same thrown error", async () => {
        vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 503 })));
        await expect(useCase().execute(INPUT)).rejects.toThrow("Prompt optimizer provider error 503");
        expect(attempts()).toEqual([expect.objectContaining({ outcome: "failed", basis: "none", totalEur: 0, status: 503, errorKind: "http" })]);
    });

    it("plain, network error: one failed/none row and the network error rethrown as it is", async () => {
        const boom = new TypeError("fetch failed");
        vi.stubGlobal("fetch", vi.fn(async () => { throw boom; }));
        await expect(useCase().execute(INPUT)).rejects.toBe(boom);
        expect(attempts()).toEqual([expect.objectContaining({ outcome: "failed", basis: "none", totalEur: 0, errorKind: "network" })]);
    });

    it("stream, non-2xx: one failed/none row at EUR 0 and the same thrown error", async () => {
        vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 502 })));
        await expect(useCase().executeStream(INPUT)).rejects.toThrow("Prompt optimizer provider error 502");
        expect(attempts()).toEqual([expect.objectContaining({ outcome: "failed", basis: "none", totalEur: 0, status: 502 })]);
    });

    it("stream, network error: one failed/none row and the error rethrown as it is", async () => {
        const boom = new TypeError("fetch failed");
        vi.stubGlobal("fetch", vi.fn(async () => { throw boom; }));
        await expect(useCase().executeStream(INPUT)).rejects.toBe(boom);
        expect(attempts()).toEqual([expect.objectContaining({ outcome: "failed", basis: "none", totalEur: 0, errorKind: "network" })]);
    });

    it("stream, read error after some text: one interrupted row priced on the partial reply, the error rethrown", async () => {
        const encoder = new TextEncoder();
        const boom = new Error("socket hang up");
        let sent = false;
        vi.stubGlobal("fetch", vi.fn(async () => new Response(new ReadableStream({
            pull(controller) {
                if (!sent) {
                    sent = true;
                    controller.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: "Landing page concreta" } }] })}\n`));
                    return;
                }
                controller.error(boom);
            },
        }), { status: 200 })));
        const answers: string[] = [];
        await expect(useCase().executeStream(INPUT, { onAnswer: (chunk) => answers.push(chunk) })).rejects.toBe(boom);
        expect(answers.join("")).toBe("Landing page concreta");
        const [row] = attempts();
        expect(attempts()).toHaveLength(1);
        expect(row).toMatchObject({ outcome: "interrupted" });
        expect(row!.totalTokens).toBeGreaterThan(0);
        expect(row!.totalEur).toBeGreaterThan(0);
    });
});
