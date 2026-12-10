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
        metaKeys: Object.keys(priced.input.meta ?? {}).sort(),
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

    it("classify with no usage reported: zero tokens", async () => {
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
});
