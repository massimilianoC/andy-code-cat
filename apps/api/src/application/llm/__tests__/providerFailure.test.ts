import { describe, expect, it } from "vitest";
import { alternativeModels, describeProviderFailure, isTransientProviderStatus, proposeAlternatives } from "../providerFailure";

const model = (id: string, extra: Partial<{ isDefault: boolean; isActive: boolean; capabilities: string[]; displayName: string }> = {}) =>
    ({ id, provider: "", role: "dialogue", capabilities: ["chat"], isDefault: false, isFallback: false, isActive: true, ...extra }) as never;
const providers = [
    { provider: "siliconflow", isActive: true, models: [model("google/gemma-4-31B-it"), model("Qwen/Qwen3-32B")] },
    { provider: "openrouter", isActive: true, models: [model("google/gemini-3.8-flash", { isDefault: true, displayName: "Gemini 3.8 Flash" }), model("text-embedding", { capabilities: ["embeddings"] })] },
    { provider: "off", isActive: false, models: [model("x")] },
] as never;

describe("a provider's refusal, said specifically (owner, 2026-12-04)", () => {
    it("names a provider outage and quotes the provider", () => {
        const text = describeProviderFailure("siliconflow", "google/gemma-4-31B-it", 500, '{"code":50510,"message":"Request failed: Unknown error.","data":null}');
        expect(text).toContain("guasto");
        expect(text).toContain("HTTP 500");
        expect(text).toContain("Request failed: Unknown error.");
        expect(text).not.toMatch(/manualmente/);
    });

    it("tells a rate limit, a key and a missing model apart", () => {
        expect(describeProviderFailure("p", "m", 429, "")).toContain("limita le richieste");
        expect(describeProviderFailure("p", "m", 401, "")).toContain("chiave API");
        expect(describeProviderFailure("p", "m", 404, "")).toContain("non trova il modello");
    });

    it("retries only provider-side failures", () => {
        expect([500, 502, 503, 504].every(isTransientProviderStatus)).toBe(true);
        expect([400, 401, 429].some(isTransientProviderStatus)).toBe(false);
    });

    it("proposes other active chat models, other providers first, never the failing one", () => {
        const alternatives = alternativeModels(providers, { provider: "siliconflow", model: "google/gemma-4-31B-it" });
        expect(alternatives.map((a) => `${a.provider}/${a.model}`)).toEqual(["openrouter/google/gemini-3.8-flash", "siliconflow/Qwen/Qwen3-32B"]);
        expect(proposeAlternatives(alternatives)).toContain("Gemini 3.8 Flash (openrouter)");
        expect(proposeAlternatives([])).toContain("Superadmin");
    });
});
