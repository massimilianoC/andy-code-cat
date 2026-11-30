import { describe, expect, it, vi } from "vitest";
import type { BackgroundRunDto } from "@andy-code-cat/contracts";
import { ApiError } from "../../api/call";
import type { LlmProviderCatalogDto } from "../../api/llm";
import { runWorkspaceTurn, type BackgroundTurnApi } from "../backgroundTurn";
import { formatTokens, modelsThatFit, readContextTooLarge } from "../contextFit";

function provider(over: Partial<LlmProviderCatalogDto>, models: LlmProviderCatalogDto["models"]): LlmProviderCatalogDto {
    return { provider: "p", baseUrl: "", isActive: true, requiresKey: false, hasApiKeyConfigured: true, models, ...over };
}

function model(id: string, over: Partial<LlmProviderCatalogDto["models"][number]> = {}): LlmProviderCatalogDto["models"][number] {
    return { id, provider: "p", role: "dialogue", capabilities: ["chat"], isDefault: false, isFallback: false, isActive: true, ...over };
}

describe("modelsThatFit", () => {
    it("lists active, dispatchable chat models whose known window holds the turn, cheapest first", () => {
        const providers = [
            provider({ provider: "openrouter" }, [
                model("big-expensive", { contextWindowTokens: 1_000_000, priceTier: "€€€" }),
                model("big-free", { contextWindowTokens: 1_000_000, priceTier: "free" }),
                model("small", { contextWindowTokens: 128_000, priceTier: "free" }),
                model("unknown-window"),
                model("inactive", { contextWindowTokens: 1_000_000, isActive: false }),
                model("image", { contextWindowTokens: 1_000_000, capabilities: ["image_generation"] }),
            ]),
            provider({ provider: "nokey", requiresKey: true, hasApiKeyConfigured: false }, [model("k", { contextWindowTokens: 1_000_000 })]),
            provider({ provider: "off", isActive: false }, [model("o", { contextWindowTokens: 1_000_000 })]),
        ];
        expect(modelsThatFit(providers, 250_000).map((candidate) => candidate.model)).toEqual(["big-free", "big-expensive"]);
    });
});

describe("readContextTooLarge", () => {
    it("reads the refusal's numbers and ignores every other error", () => {
        const refusal = new ApiError(413, {
            code: "ARTIFACT_CONTEXT_TOO_LARGE",
            userMessage: "troppo grande",
            details: { requiredTokens: 250_000, availableTokens: 200_000, provider: "p", model: "m" },
        });
        expect(readContextTooLarge(refusal)).toEqual({ requiredTokens: 250_000, availableTokens: 200_000, provider: "p", model: "m" });
        expect(readContextTooLarge(new ApiError(502, { code: "LLM_PROVIDER_REQUEST_FAILED" }))).toBeNull();
        expect(readContextTooLarge(new Error("x"))).toBeNull();
    });

    it("reads it from a background turn that failed with it", async () => {
        const failed = {
            id: "r-1", kind: "turn", projectId: "p-1", status: "failed", prompt: "x", estimate: {} as never, createdAt: "", updatedAt: "",
            costEur: 0, cancelRequested: false, transitions: [],
            error: { code: "ARTIFACT_CONTEXT_TOO_LARGE", message: "troppo grande", details: { requiredTokens: 9, availableTokens: 8 } },
        } as BackgroundRunDto;
        const api: BackgroundTurnApi = {
            start: vi.fn(async () => ({ run: failed })),
            get: vi.fn(async () => ({ run: failed })),
            result: vi.fn(),
            cancel: vi.fn(),
        } as unknown as BackgroundTurnApi;
        const error = await runWorkspaceTurn(api, { request: { message: "x", conversationId: "c" }, userMessageId: "m" }, new AbortController().signal, () => undefined, 1)
            .catch((e: unknown) => e);
        expect(readContextTooLarge(error)).toMatchObject({ requiredTokens: 9, availableTokens: 8 });
    });
});

describe("formatTokens", () => {
    it("is short", () => {
        expect(formatTokens(1_048_576)).toBe("1.0M");
        expect(formatTokens(2_000_000)).toBe("2M");
        expect(formatTokens(128_000)).toBe("128k");
        expect(formatTokens(900)).toBe("900");
    });
});
