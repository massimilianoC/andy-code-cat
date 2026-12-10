import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The cost-ledger row of the two didactic calls (knowledge generation, streamed question), pinned
 * so the move of both onto the provider gateway (C0 M5) can be proven to keep it. Rows are read
 * from whichever writer the code under test uses: the cost service's `record` / `recordAsync`
 * (hand-written record) or the gateway's test ledger.
 */
vi.mock("../../../config", () => ({
    env: {
        providerApiKeys: {},
        COST_POLICY_TEXT_EUR_PER_1K_TOKENS: 0.002,
        COST_POLICY_IMAGE_EUR_PER_ASSET: 0.02,
        COST_POLICY_VIDEO_EUR_PER_ASSET: 0.2,
        COST_POLICY_USD_TO_EUR_RATE: 0.92,
        COST_POLICY_PROVIDER_MARKUP_FACTOR: 1.2,
    },
}));

import { CostTransactionService } from "../../cost/CostTransactionService";
import { testLedger } from "../../../testing/providerGatewaySetup";
import { AskDidacticQuestion } from "../AskDidacticQuestion";
import { GenerateDidacticKnowledge } from "../GenerateDidacticKnowledge";
import type { PreviewSnapshot } from "../../../domain/entities/PreviewSnapshot";

const snapshot: PreviewSnapshot = {
    id: "snap-1",
    projectId: "p1",
    conversationId: "c1",
    isActive: true,
    artifacts: { html: '<div id="root"><h1>Hello</h1></div>', css: "h1 { color: red; }", js: "console.log('hi');" },
    createdAt: new Date(),
};

const llmContextOf = (provider: "siliconflow" | "openrouter") => ({
    provider,
    model: "vendor/model-x",
    baseUrl: "https://llm.test/v1",
    apiKey: "test-key",
    temperature: 0.4,
    maxTokens: 2048,
});

function journal() {
    return {
        createPending: vi.fn(async () => ({ id: "log-9" })),
        complete: vi.fn(async () => ({})),
        create: vi.fn(async () => ({})),
    };
}

const KNOWLEDGE = JSON.stringify({
    overview: "A hello world heading styled in red.",
    topics: [{ id: "t1", category: "html_structure", difficulty: "base", title: "Root", summary: "The root wraps it.", anchors: [] }],
    quizzes: [{ id: "q1", difficulty: "base", question: "Colour?", options: ["red", "blue", "green", "yellow"], correctIndex: 0, explanation: "Red.", anchors: [] }],
});
const ANSWER = "The h1 renders Hello because the CSS rule sets its colour to red.";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let handRows: Array<any> = [];

function rows() {
    return [...handRows, ...testLedger.rows].map((priced) => ({
        userId: priced.input.userId,
        projectId: priced.input.projectId,
        resourceType: priced.input.resourceType,
        resourceSubtype: priced.input.resourceSubtype,
        units: priced.input.units,
        providerCostUsd: priced.providerCostUsd,
        costBasis: priced.costBasis,
        sourceRef: priced.input.sourceRef,
        meta: {
            provider: priced.input.meta?.provider,
            model: priced.input.meta?.model,
            snapshotId: priced.input.meta?.snapshotId,
        },
        totalEur: priced.totalEur,
    }));
}

function sse(usage: Record<string, unknown> | undefined) {
    const encoder = new TextEncoder();
    const lines = [
        `data: ${JSON.stringify({ choices: [{ delta: { content: ANSWER } }] })}`,
        `data: ${JSON.stringify({ choices: [{ finish_reason: "stop" }], ...(usage ? { usage } : {}) })}`,
        "data: [DONE]",
        "",
    ];
    return new Response(new ReadableStream({
        start(controller) {
            controller.enqueue(encoder.encode(lines.join("\n")));
            controller.close();
        },
    }), { status: 200 });
}

const json = (usage: Record<string, unknown> | undefined) => new Response(JSON.stringify({
    choices: [{ message: { content: KNOWLEDGE }, finish_reason: "stop" }], ...(usage ? { usage } : {}),
}), { status: 200 });

const generate = (provider: "siliconflow" | "openrouter", j = journal()) => new GenerateDidacticKnowledge(
    { findByProjectAndSnapshot: async () => null, upsert: async (k: unknown) => k, deleteBySnapshot: async () => undefined, deleteByProject: async () => 0 } as never,
    j as never,
).execute({ projectId: "p1", snapshotId: "snap-1", userId: "u1", snapshot, uiLanguage: "en", llmContext: llmContextOf(provider) });

const ask = (provider: "siliconflow" | "openrouter", onToken: (d: string) => void = () => {}, j = journal()) => new AskDidacticQuestion(
    { listByProject: async () => [], insert: async (e: unknown) => e, deleteByProject: async () => 0 } as never,
    j as never,
).streamTokens({
    projectId: "p1", userId: "u1", snapshotId: "snap-1", snapshot, question: "Why red?", uiLanguage: "en", llmContext: llmContextOf(provider),
}, onToken);

describe("didactic ledger rows (characterization)", () => {
    beforeEach(() => {
        handRows = [];
        const service = CostTransactionService.instance;
        const original = service.record.bind(service);
        vi.spyOn(service, "record").mockImplementation((input) => {
            const priced = original(input);
            handRows.push(priced);
            return priced;
        });
        const originalAsync = service.recordAsync.bind(service);
        vi.spyOn(service, "recordAsync").mockImplementation(async (priced) => {
            handRows.push(priced);
            return originalAsync(priced);
        });
    });
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it("generate, SiliconFlow: the usage and the price table", async () => {
        vi.stubGlobal("fetch", vi.fn(async () => json({ prompt_tokens: 1000, completion_tokens: 200, total_tokens: 1200 })));
        const out = await generate("siliconflow");
        expect(rows()).toMatchSnapshot();
        expect(out.costEstimate?.totalEur).toBe(rows()[0]!.totalEur);
    });

    it("generate, OpenRouter: the provider's own cost", async () => {
        vi.stubGlobal("fetch", vi.fn(async () => json({ prompt_tokens: 1000, completion_tokens: 200, total_tokens: 1200, cost: 0.0042 })));
        await generate("openrouter");
        expect(rows()).toMatchSnapshot();
    });

    it("generate, no usage reported: zero tokens, as before", async () => {
        vi.stubGlobal("fetch", vi.fn(async () => json(undefined)));
        await generate("siliconflow");
        expect(rows()).toMatchSnapshot();
    });

    it("ask, SiliconFlow: the usage and the price table", async () => {
        vi.stubGlobal("fetch", vi.fn(async () => sse({ prompt_tokens: 1000, completion_tokens: 200, total_tokens: 1200 })));
        const tokens: string[] = [];
        const out = await ask("siliconflow", (d) => tokens.push(d));
        expect(rows()).toMatchSnapshot();
        expect(tokens.join("")).toBe(ANSWER);
        expect(out.fullAnswer).toBe(ANSWER);
        expect(out.usage).toEqual({ promptTokens: 1000, completionTokens: 200, totalTokens: 1200 });
    });

    it("ask, OpenRouter: the provider's own cost", async () => {
        vi.stubGlobal("fetch", vi.fn(async () => sse({ prompt_tokens: 1000, completion_tokens: 200, total_tokens: 1200, cost: 0.0042 })));
        await ask("openrouter");
        expect(rows()).toMatchSnapshot();
    });

    it("ask, no usage reported: zero tokens, as before", async () => {
        vi.stubGlobal("fetch", vi.fn(async () => sse(undefined)));
        const out = await ask("siliconflow");
        expect(rows()).toMatchSnapshot();
        expect(out.usage).toBeUndefined();
    });
});

describe("didactic ledger rows on failure (gateway)", () => {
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
    const failedHttp = (status: number) => ({ outcome: "failed", basis: "none", totalEur: 0, status, errorKind: "http", totalTokens: undefined });
    const failedNetwork = { outcome: "failed", basis: "none", totalEur: 0, status: undefined, errorKind: "network", totalTokens: undefined };

    it("generate, non-2xx: one failed/none row at EUR 0, the same thrown error, the journal row failed", async () => {
        const j = journal();
        vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 429 })));
        await expect(generate("siliconflow", j)).rejects.toThrow("LLM request failed: 429 nope");
        expect(attempts()).toEqual([failedHttp(429)]);
        expect(j.complete).toHaveBeenCalledWith("log-9", expect.objectContaining({ status: "failed" }));
    });

    it("generate, network error: one failed/none row and the error rethrown as it is", async () => {
        const boom = new TypeError("fetch failed");
        vi.stubGlobal("fetch", vi.fn(async () => { throw boom; }));
        await expect(generate("siliconflow")).rejects.toBe(boom);
        expect(attempts()).toEqual([failedNetwork]);
    });

    it("generate, 2xx with a reply that cannot be parsed: the paid call is on the ledger before the parse error", async () => {
        vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
            choices: [{ message: { content: "not json at all" }, finish_reason: "stop" }],
            usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
        }), { status: 200 })));
        await expect(generate("siliconflow")).rejects.toThrow("Failed to parse didactic knowledge JSON");
        expect(attempts()).toEqual([expect.objectContaining({ outcome: "succeeded", totalTokens: 15 })]);
    });

    it("ask, non-2xx: one failed/none row at EUR 0, the same thrown error, the journal row failed", async () => {
        const j = journal();
        vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 429 })));
        await expect(ask("siliconflow", () => {}, j)).rejects.toThrow("LLM request failed: 429 nope");
        expect(attempts()).toEqual([failedHttp(429)]);
        expect(j.complete).toHaveBeenCalledWith("log-9", expect.objectContaining({ status: "failed" }));
    });

    it("ask, network error: one failed/none row and the error rethrown as it is", async () => {
        const boom = new TypeError("fetch failed");
        vi.stubGlobal("fetch", vi.fn(async () => { throw boom; }));
        await expect(ask("siliconflow")).rejects.toBe(boom);
        expect(attempts()).toEqual([failedNetwork]);
    });

    it("ask, read error mid-stream: one interrupted row, the error rethrown, the tokens already delivered", async () => {
        const encoder = new TextEncoder();
        const boom = new Error("socket hang up");
        let sent = false;
        vi.stubGlobal("fetch", vi.fn(async () => new Response(new ReadableStream({
            pull(controller) {
                if (!sent) {
                    sent = true;
                    controller.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: "The h1 renders" } }] })}\n`));
                    return;
                }
                controller.error(boom);
            },
        }), { status: 200 })));
        const j = journal();
        const tokens: string[] = [];
        await expect(ask("siliconflow", (d) => tokens.push(d), j)).rejects.toBe(boom);
        expect(tokens.join("")).toBe("The h1 renders");
        // No usage reached us and the fallback is zero: the row is interrupted, EUR 0.
        expect(attempts()).toEqual([expect.objectContaining({ outcome: "interrupted", errorKind: "read-error", totalEur: 0 })]);
        expect(j.complete).toHaveBeenCalledWith("log-9", expect.objectContaining({ status: "failed" }));
    });

    it("ask, read error after the provider reported usage: the interrupted row is priced on it", async () => {
        const encoder = new TextEncoder();
        const boom = new Error("socket hang up");
        let step = 0;
        vi.stubGlobal("fetch", vi.fn(async () => new Response(new ReadableStream({
            pull(controller) {
                step += 1;
                if (step === 1) {
                    controller.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: "The h1" } }], usage: { prompt_tokens: 1000, completion_tokens: 200, total_tokens: 1200 } })}\n`));
                    return;
                }
                controller.error(boom);
            },
        }), { status: 200 })));
        await expect(ask("siliconflow")).rejects.toBe(boom);
        const [row] = attempts();
        expect(attempts()).toHaveLength(1);
        expect(row).toMatchObject({ outcome: "interrupted", totalTokens: 1200 });
        expect(row!.totalEur).toBeGreaterThan(0);
    });
});
