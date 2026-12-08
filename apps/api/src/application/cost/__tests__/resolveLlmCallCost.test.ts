import { beforeAll, describe, expect, it } from "vitest";

// config.ts validates the environment at import time and exits the process when it fails, so the
// module under test is loaded dynamically after these are in place (same pattern as
// promptTraceParity.test.ts).
process.env.MONGODB_URI ??= "mongodb://localhost:27017/test";
process.env.JWT_ACCESS_SECRET ??= "test-access-secret";
process.env.JWT_REFRESH_SECRET ??= "test-refresh-secret";

type Mod = typeof import("../resolveLlmCallCost");
let readProviderCostUsd: Mod["readProviderCostUsd"];
let readProviderCost: Mod["readProviderCost"];
let llmCallCost: Mod["llmCallCost"];

beforeAll(async () => {
    ({ readProviderCostUsd, readProviderCost, llmCallCost } = await import("../resolveLlmCallCost"));
});

/**
 * The pricing rule, pinned in one place because it now lives in one place.
 *
 * The numbers in the OpenRouter fixtures are real: `usage.cost` 0.0000033 is what a 16-token
 * gpt-4o-mini call returned on 2026-09-07, and the string form is what compatible providers send
 * instead of a number.
 */

const USAGE = { promptTokens: 569, completionTokens: 4348, totalTokens: 4917 };

describe("readProviderCostUsd", () => {
    it("takes the provider's own number when it reports one", () => {
        expect(readProviderCostUsd({
            provider: "openrouter",
            modelId: "openai/gpt-4o-mini",
            providerUsage: { cost: 0.0000033, prompt_tokens: 14 },
            usage: USAGE,
        })).toBe(0.0000033);
    });

    it("accepts the string form some compatible providers send", () => {
        expect(readProviderCostUsd({
            provider: "openrouter",
            modelId: "x/y",
            providerUsage: { cost: "0.0421" },
            usage: USAGE,
        })).toBeCloseTo(0.0421, 6);
    });

    it("returns undefined, not zero, when nothing can price the call", () => {
        // Zero is a claim that the call was free, and the ledger would record that claim as fact.
        expect(readProviderCostUsd({
            provider: "lmstudio",
            modelId: "local/model",
            providerUsage: { prompt_tokens: 10 },
            usage: USAGE,
        })).toBeUndefined();
    });

    it("prefers an explicitly supplied figure over everything else", () => {
        // The streaming path accumulates cost from SSE chunks and has no final usage object.
        expect(readProviderCostUsd({
            provider: "openrouter",
            modelId: "x/y",
            providerUsage: { cost: 999 },
            usage: USAGE,
            explicitCostUsd: 0.5,
        })).toBe(0.5);
    });

    it("ignores a non-finite cost rather than poisoning the ledger with NaN", () => {
        expect(readProviderCostUsd({
            provider: "openrouter",
            modelId: "x/y",
            providerUsage: { cost: Number.NaN },
            usage: USAGE,
        })).toBeUndefined();
        expect(readProviderCostUsd({
            provider: "openrouter",
            modelId: "x/y",
            providerUsage: { cost: "not a number" },
            usage: USAGE,
        })).toBeUndefined();
    });
});

describe("readProviderCost — where the figure came from", () => {
    it("labels the provider's own number as provider-sourced", () => {
        expect(readProviderCost({
            provider: "openrouter",
            modelId: "z-ai/glm-5.3",
            providerUsage: { cost: 0.02 },
            usage: USAGE,
        })).toEqual({ usd: 0.02, source: "provider" });
    });
});

describe("llmCallCost", () => {
    it("spreads the provider figure, its source and the tokens into a ledger input", () => {
        expect(llmCallCost({
            provider: "openrouter",
            modelId: "z-ai/glm-5.3",
            providerUsage: { cost: 0.0512 },
            usage: USAGE,
        })).toEqual({
            providerCostUsd: 0.0512,
            providerCostSource: "provider",
            units: USAGE,
        });
    });

    it("leaves the provider figure out when nothing can price the call, so the ledger marks an estimate", () => {
        // The distinction is the whole point: a reader must be able to tell a measured cost from
        // a guessed one.
        const cost = llmCallCost({
            provider: "lmstudio",
            modelId: "local/model",
            providerUsage: {},
            usage: USAGE,
        });
        expect(cost.providerCostUsd).toBeUndefined();
        expect(cost.providerCostSource).toBeUndefined();
        expect(cost.units).toEqual(USAGE);
    });
});
