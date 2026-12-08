import { afterEach, describe, expect, it, vi } from "vitest";
import { PROPOSAL_MAX_TOKENS, PROPOSAL_SYSTEM_PROMPT, VibePrefill } from "../VibePrefill";

vi.mock("../../../config", () => ({
    env: {
        vibeClassifierEnabled: true,
        providerApiKeys: {},
        COST_POLICY_TEXT_EUR_PER_1K_TOKENS: 0.002,
        COST_POLICY_IMAGE_EUR_PER_ASSET: 0.02,
        COST_POLICY_VIDEO_EUR_PER_ASSET: 0.2,
        COST_POLICY_USD_TO_EUR_RATE: 0.92,
        COST_POLICY_PROVIDER_MARKUP_FACTOR: 1.2,
    },
}));

const catalog = {
    source: "env",
    providers: [{
        provider: "siliconflow", baseUrl: "https://llm.test/v1", apiType: "openai-compatible", authType: "none", isActive: true,
        models: [{ id: "MiniMaxAI/MiniMax-M3", provider: "siliconflow", role: "dialogue", capabilities: ["chat"], isDefault: true, isFallback: false, isActive: true }],
        createdAt: new Date(), updatedAt: new Date(),
    }],
};

function stubLlm(content: string) {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({
        choices: [{ message: { content }, finish_reason: "stop" }],
        usage: { prompt_tokens: 120, completion_tokens: 60, total_tokens: 180 },
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
}

const useCase = () => new VibePrefill({ get: vi.fn(async () => null) } as never, { execute: vi.fn(async () => catalog) } as never);
const body = (fetchMock: ReturnType<typeof stubLlm>) => JSON.parse(String(fetchMock.mock.calls[0]![1]!.body)) as { messages: Array<{ role: string; content: string }>; max_tokens?: number; max_completion_tokens?: number };

describe("VibePrefill — proposal variant (Arcade Sorprendimi)", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("asks only for a title and a story, with a short system prompt and a small output budget", async () => {
        const fetchMock = stubLlm('{"businessName":"Guscio Turbo","projectSummary":"Una lumaca corre nello spazio. Salta e scivola.","outputLanguage":"it"}');
        const result = await useCase().execute({ prompt: "Create a game… Write the title and the story in Italian.", variant: "proposal", uiLanguage: "it" });

        const sent = body(fetchMock);
        expect(sent.messages[0]).toEqual({ role: "system", content: PROPOSAL_SYSTEM_PROMPT });
        expect(PROPOSAL_SYSTEM_PROMPT.length).toBeLessThan(800);
        expect(sent.max_tokens ?? sent.max_completion_tokens).toBeLessThanOrEqual(PROPOSAL_MAX_TOKENS);
        expect(result.skipped).toBe(false);
        expect(result.draft).toMatchObject({ businessName: "Guscio Turbo", projectSummary: "Una lumaca corre nello spazio. Salta e scivola." });
    });

    it("asks OpenRouter for little reasoning, and asks again without when the model refuses it", async () => {
        const openrouter = {
            source: "env",
            providers: [{ ...catalog.providers[0]!, provider: "openrouter", models: [{ ...catalog.providers[0]!.models[0]!, id: "google/gemini-3.8-flash", provider: "openrouter" }] }],
        };
        let calls = 0;
        const fetchMock = vi.fn(async () => {
            calls += 1;
            if (calls === 1) return new Response(JSON.stringify({ error: { message: "unsupported" } }), { status: 400 });
            return new Response(JSON.stringify({ choices: [{ message: { content: '{"businessName":"Guscio","projectSummary":"Storia."}' }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }), { status: 200 });
        });
        vi.stubGlobal("fetch", fetchMock);
        const prefill = new VibePrefill({ get: vi.fn(async () => null) } as never, { execute: vi.fn(async () => openrouter) } as never);
        const result = await prefill.execute({ prompt: "game", variant: "proposal", provider: "openrouter", model: "google/gemini-3.8-flash" });

        const sent = fetchMock.mock.calls.map((call) => JSON.parse(String((call as unknown as [string, RequestInit])[1].body)));
        expect(sent[0]).toMatchObject({ reasoning: { effort: "low" } });
        expect(sent[1]).not.toHaveProperty("reasoning");
        expect(result.draft.businessName).toBe("Guscio");
    });

    it("the default stays the full brief", async () => {
        const fetchMock = stubLlm("{}");
        await useCase().execute({ prompt: "Una landing page per un forno" });
        expect(body(fetchMock).messages[0]!.content).not.toBe(PROPOSAL_SYSTEM_PROMPT);
        expect(body(fetchMock).messages[0]!.content.length).toBeGreaterThan(5000);
    });
});
