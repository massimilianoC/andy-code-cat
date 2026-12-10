/**
 * The cost-ledger row a successful Vibe classification and a successful Vibe prefill write,
 * pinned (resource, subtype, units, provider cost, basis, source, meta keys, total) so the move of
 * both calls onto the provider gateway (C0 M3) can be proven to keep them. The rows are read from
 * whichever writer the code under test uses: the cost service's `record` (hand-written record) or
 * the gateway's test ledger.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../config", () => ({
    env: {
        vibeClassifierEnabled: true,
        providerApiKeys: { openrouter: "test-key" },
        COST_POLICY_TEXT_EUR_PER_1K_TOKENS: 0.002,
        COST_POLICY_IMAGE_EUR_PER_ASSET: 0.02,
        COST_POLICY_VIDEO_EUR_PER_ASSET: 0.2,
        COST_POLICY_USD_TO_EUR_RATE: 0.92,
        COST_POLICY_PROVIDER_MARKUP_FACTOR: 1.2,
    },
}));

import { CostTransactionService } from "../../cost/CostTransactionService";
import { testLedger } from "../../../testing/providerGatewaySetup";
import { VibeClassify } from "../VibeClassify";
import { VibePrefill } from "../VibePrefill";

function catalogOf(provider: "siliconflow" | "openrouter") {
    return {
        source: "env",
        providers: [{
            provider, baseUrl: "https://llm.test/v1", apiType: "openai-compatible",
            authType: provider === "openrouter" ? "bearer" : "none", isActive: true,
            models: [{ id: "vendor/model-x", provider, role: "dialogue", capabilities: ["chat"], isDefault: true, isFallback: false, isActive: true }],
            createdAt: new Date(), updatedAt: new Date(),
        }],
    };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let handRows: Array<any> = [];

/** The rows written during a test, from either writer, as plain comparable objects. */
function rows() {
    return [...handRows, ...testLedger.rows].map((priced) => ({
        resourceType: priced.input.resourceType,
        resourceSubtype: priced.input.resourceSubtype,
        units: priced.input.units,
        providerCostUsd: priced.providerCostUsd,
        costBasis: priced.costBasis,
        sourceRef: priced.input.sourceRef,
        totalEur: priced.totalEur,
    }));
}

function stubProvider(responses: Response[]) {
    const queue = [...responses];
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => queue.shift() ?? queue[0]!);
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
}

const jsonReply = (content: string, usage: Record<string, unknown> | undefined, finish = "stop") => new Response(JSON.stringify({
    choices: [{ message: { content }, finish_reason: finish }], usage,
}), { status: 200, headers: { "Content-Type": "application/json" } });

const classify = (catalog: unknown) => new VibeClassify({ get: vi.fn(async () => null) } as never, { execute: vi.fn(async () => catalog) } as never);
const prefill = (catalog: unknown) => new VibePrefill({ get: vi.fn(async () => null) } as never, { execute: vi.fn(async () => catalog) } as never);

const WHO = { userId: "user-1", projectId: "project-1", workSessionId: "ws-1" };
const CLASSIFY_REPLY = '{"templateId":"website","formatHint":null,"confidence":0.9,"reasoning":"x"}';
const PREFILL_REPLY = '{"businessName":"Forno Rossi","projectSummary":"Pane fresco.","outputLanguage":"it"}';

describe("Vibe ledger rows (characterization)", () => {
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

    it("classify on SiliconFlow: the usage and the price table", async () => {
        stubProvider([jsonReply(CLASSIFY_REPLY, { prompt_tokens: 1000, completion_tokens: 200, total_tokens: 1200 })]);
        await classify(catalogOf("siliconflow")).execute({ prompt: "a bakery website", ...WHO });
        expect(rows()).toMatchSnapshot();
    });

    it("classify on OpenRouter: the provider's own cost", async () => {
        stubProvider([jsonReply(CLASSIFY_REPLY, { prompt_tokens: 1000, completion_tokens: 200, total_tokens: 1200, cost: 0.0042 })]);
        await classify(catalogOf("openrouter")).execute({ prompt: "a bakery website", ...WHO });
        expect(rows()).toMatchSnapshot();
    });

    it("classify with no usage reported: zero tokens, EUR 0 (basis is now unknown, was estimate)", async () => {
        stubProvider([jsonReply(CLASSIFY_REPLY, undefined)]);
        await classify(catalogOf("siliconflow")).execute({ prompt: "a bakery website", ...WHO });
        expect(rows()).toMatchSnapshot();
    });

    it("prefill on SiliconFlow: the usage, reasoning tokens and meta", async () => {
        stubProvider([jsonReply(PREFILL_REPLY, {
            prompt_tokens: 2000, completion_tokens: 500, total_tokens: 2500, completion_tokens_details: { reasoning_tokens: 120 },
        })]);
        await prefill(catalogOf("siliconflow")).execute({ prompt: "a bakery website", ...WHO });
        expect(rows()).toMatchSnapshot();
    });

    it("prefill on OpenRouter: the provider's own cost", async () => {
        stubProvider([jsonReply(PREFILL_REPLY, { prompt_tokens: 2000, completion_tokens: 500, total_tokens: 2500, cost: 0.0123 })]);
        await prefill(catalogOf("openrouter")).execute({ prompt: "a bakery website", ...WHO });
        expect(rows()).toMatchSnapshot();
    });

    it("keeps today's meta keys on a success row (additive only; filledOptionalFields is dropped, nothing read it)", async () => {
        stubProvider([jsonReply(CLASSIFY_REPLY, { prompt_tokens: 1000, completion_tokens: 200, total_tokens: 1200 })]);
        await classify(catalogOf("siliconflow")).execute({ prompt: "a bakery website", ...WHO });
        expect(Object.keys(testLedger.rows[0]!.input.meta ?? {})).toEqual(expect.arrayContaining(["model", "provider", "taskKey"]));

        testLedger.rows = [];
        stubProvider([jsonReply(PREFILL_REPLY, {
            prompt_tokens: 2000, completion_tokens: 500, total_tokens: 2500, completion_tokens_details: { reasoning_tokens: 120 },
        })]);
        await prefill(catalogOf("siliconflow")).execute({ prompt: "a bakery website", ...WHO });
        const keys = Object.keys(testLedger.rows[0]!.input.meta ?? {});
        expect(keys).toEqual(expect.arrayContaining(["finishReason", "maxCompletionTokens", "model", "provider", "reasoningTokens", "taskKey"]));
        expect(keys).not.toContain("filledOptionalFields");
    });
});

describe("Vibe ledger rows on failure (gateway)", () => {
    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    const attempts = () => testLedger.rows.map((row) => ({
        outcome: row.input.outcome,
        basis: row.costBasis,
        totalEur: row.totalEur,
        status: row.input.meta?.httpStatus,
        errorKind: row.input.meta?.errorKind,
        retryOf: row.input.meta?.retryOf,
        attemptId: row.input.attemptId,
    }));

    it("classify, non-2xx: one failed/none row at EUR 0, and the same skipped answer", async () => {
        stubProvider([new Response("{}", { status: 503 })]);
        const result = await classify(catalogOf("siliconflow")).execute({ prompt: "a bakery website", ...WHO });
        expect(result).toMatchObject({ skipped: true, reasoning: "provider error 503" });
        expect(attempts()).toEqual([expect.objectContaining({ outcome: "failed", basis: "none", totalEur: 0, status: 503, errorKind: "http" })]);
    });

    it("classify, network error: one failed/none row, and the classifier degrades to skipped", async () => {
        vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("fetch failed"); }));
        const result = await classify(catalogOf("siliconflow")).execute({ prompt: "a bakery website", ...WHO });
        expect(result).toMatchObject({ skipped: true, reasoning: "classifier error" });
        expect(attempts()).toEqual([expect.objectContaining({ outcome: "failed", basis: "none", totalEur: 0, errorKind: "network" })]);
    });

    it("prefill, 400 on reasoningEffort then ok: two rows, the second retryOf the first", async () => {
        stubProvider([
            new Response(JSON.stringify({ error: { message: "unsupported" } }), { status: 400 }),
            jsonReply('{"businessName":"Guscio","projectSummary":"Una lumaca.","outputLanguage":"it"}', { prompt_tokens: 300, completion_tokens: 80, total_tokens: 380 }),
        ]);
        const result = await prefill(catalogOf("openrouter")).execute({ prompt: "a game", variant: "proposal", uiLanguage: "it", ...WHO });
        expect(result.skipped).toBe(false);
        const [first, second] = attempts();
        expect(attempts()).toHaveLength(2);
        expect(first).toMatchObject({ outcome: "failed", basis: "none", totalEur: 0, status: 400, retryOf: undefined });
        expect(second).toMatchObject({ outcome: "succeeded", retryOf: first!.attemptId });
        expect(second!.totalEur).toBeGreaterThan(0);
    });

    it("prefill, 5xx then ok after the pause: two rows, the second retryOf the first", async () => {
        vi.useFakeTimers();
        stubProvider([
            new Response("{}", { status: 502 }),
            jsonReply(PREFILL_REPLY, { prompt_tokens: 300, completion_tokens: 80, total_tokens: 380 }),
        ]);
        const pending = prefill(catalogOf("siliconflow")).execute({ prompt: "a bakery website", ...WHO });
        await vi.advanceTimersByTimeAsync(2000);
        await pending;
        const [first, second] = attempts();
        expect(attempts()).toHaveLength(2);
        expect(first).toMatchObject({ outcome: "failed", status: 502 });
        expect(second).toMatchObject({ outcome: "succeeded", retryOf: first!.attemptId });
    });

    it("prefill, final non-2xx after the retry: both attempts are failed rows at EUR 0 and the fallback answer is unchanged", async () => {
        vi.useFakeTimers();
        stubProvider([new Response("{}", { status: 502 }), new Response("{}", { status: 502 })]);
        const pending = prefill(catalogOf("siliconflow")).execute({ prompt: "a bakery website", ...WHO });
        await vi.advanceTimersByTimeAsync(2000);
        const result = await pending;
        expect(result.skipped).toBe(true);
        expect(attempts().map((row) => [row.outcome, row.totalEur, row.status])).toEqual([["failed", 0, 502], ["failed", 0, 502]]);
        expect(attempts()[1]!.retryOf).toBe(attempts()[0]!.attemptId);
    });

    it("prefill, the 4.5-minute abort: one interrupted/unknown row at EUR 0, and the same timeout answer", async () => {
        vi.useFakeTimers();
        vi.stubGlobal("fetch", vi.fn((_url: string, init?: RequestInit) => new Promise((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
        })));
        const pending = prefill(catalogOf("siliconflow")).execute({ prompt: "a bakery website", ...WHO });
        await vi.advanceTimersByTimeAsync(4.5 * 60 * 1000 + 10);
        const result = await pending;
        expect(result.skipped).toBe(true);
        expect(attempts()).toEqual([expect.objectContaining({ outcome: "interrupted", basis: "unknown", totalEur: 0, errorKind: "aborted" })]);
    });

    it("a call with no account or project is still one attributed row (the routes always pass both)", async () => {
        stubProvider([jsonReply(CLASSIFY_REPLY, { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 })]);
        await classify(catalogOf("siliconflow")).execute({ prompt: "a bakery website" });
        expect(testLedger.rows).toHaveLength(1);
        expect(testLedger.rows[0]!.input).toMatchObject({ userId: "unattributed", projectId: "unattributed" });
    });
});
