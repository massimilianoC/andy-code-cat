/**
 * What a prepaid call is known to cost before it is made (C2, ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md
 * §10.5, §10.9): the bases that price it, the image price, and whether the request asks to reason.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
    process.env.NODE_ENV = "test";
    process.env.JWT_ACCESS_SECRET ??= "test-access-secret-min-32-chars-!!xyz";
    process.env.JWT_REFRESH_SECRET ??= "test-refresh-secret-min-32-chars-!!xy";
    process.env.EXPORT_JWT_SECRET ??= "test-export-secret-min-32-chars-!!xyz";
    process.env.MONGODB_URI ??= "mongodb://127.0.0.1:27017/placeholder";
});
import { estimateChatCall, estimateImageCall, reasoningRequested, requestAsksForReasoning } from "../callPricing";
import { priceCost } from "../../cost/CostTransactionService";
import { ResourceType } from "../../../domain/entities/CostTransaction";

const RATES = { usdToEurRate: 0.9, platformMarkupPct: 0.1, infraCostPct: 0.05, textEurPer1kTokens: 0.005, imageEurPerAsset: 0.1, videoEurPerAsset: 0.2, version: 4 };
const base = { userId: "u", projectId: "p", resourceType: ResourceType.LLM_CHAT };

describe("the price of a chat call", () => {
    it("prices an unknown model with the rate card's flat text rate: usable, never free", () => {
        const estimate = estimateChatCall({ ...base, provider: "openrouter", model: "vendor/unknown", usageAccounting: false, price: (input) => priceCost(input, RATES) });
        expect(estimate.priced).toBe(true);
        expect(estimate.bases).toEqual(["flat"]);
        expect(estimate.costMicro(1000, 1000)).toBeGreaterThan(0n);
        expect(estimate.outputMicroPerToken).toBeGreaterThan(0);
    });

    it("takes the dearer of the catalogue price and the flat rate when the row could fall back to the flat rate", () => {
        const estimate = estimateChatCall({ ...base, provider: "openrouter", model: "vendor/m", usageAccounting: false, tokenPricePerM: { inputUsdPerM: 100, outputUsdPerM: 400 }, price: (input) => priceCost(input, RATES) });
        expect(estimate.bases).toEqual(["catalogue", "flat"]);
        const flatOnly = estimateChatCall({ ...base, provider: "openrouter", model: "vendor/m", usageAccounting: false, price: (input) => priceCost(input, RATES) });
        expect(estimate.costMicro(0, 1000)).toBeGreaterThan(flatOnly.costMicro(0, 1000));
    });

    it("uses only the catalogue when OpenRouter reports the cost of every call (usage accounting)", () => {
        const estimate = estimateChatCall({ ...base, provider: "openrouter", model: "vendor/m", usageAccounting: true, tokenPricePerM: { inputUsdPerM: 1, outputUsdPerM: 2 }, price: (input) => priceCost(input, RATES) });
        expect(estimate.bases).toEqual(["catalogue"]);
    });

    it("is not priced when no table, catalogue or flat rate gives a figure", () => {
        const estimate = estimateChatCall({ ...base, provider: "openrouter", model: "vendor/unknown", usageAccounting: false, price: (input) => priceCost(input, { ...RATES, textEurPer1kTokens: 0 }) });
        expect(estimate.priced).toBe(false);
    });
});

describe("the price of an image call", () => {
    it("prices images with the flat rate when no table knows the model, and refuses to guess without one", () => {
        const flat = estimateImageCall({ ...base, resourceType: ResourceType.IMAGE_GEN, provider: "system", model: "unknown", price: (input) => priceCost(input, RATES) }, 2);
        expect(flat).toBeGreaterThan(0n);
        expect(estimateImageCall({ ...base, resourceType: ResourceType.IMAGE_GEN, provider: "system", model: "unknown", price: (input) => priceCost(input, { ...RATES, imageEurPerAsset: 0 }) }, 1)).toBeNull();
    });
});

describe("a request that asks for reasoning", () => {
    it.each([
        [{ reasoning: { effort: "high" } }, true],
        [{ reasoning: { enabled: false } }, false],
        [{ reasoning: { effort: "none" } }, false],
        [{ include_reasoning: true }, true],
        [{ thinking: { type: "enabled", budget_tokens: 2000 } }, true],
        [{ thinking: { type: "disabled" } }, false],
        [{ enable_thinking: true }, true],
        [{ model: "m" }, false],
    ])("%j → %s", (body, expected) => {
        expect(requestAsksForReasoning(body)).toBe(expected);
    });

    it.each([
        [{ reasoning: { enabled: false } }, false],
        [{ reasoning: { effort: "none" } }, false],
        // OpenRouter's include_reasoning:false only hides the reasoning; the model still reasons and bills it.
        [{ include_reasoning: false }, undefined],
        [{ thinking: { type: "disabled" } }, false],
        [{ enable_thinking: false }, false],
        [{ reasoning: { effort: "low" } }, true],
        [{ model: "m" }, undefined],
    ])("says %j → %s; silence is undefined, so the catalogue decides only then", (body, expected) => {
        expect(reasoningRequested(body)).toBe(expected);
    });
});
