import { describe, expect, it } from "vitest";
import { estimatePromptTokens, IMAGE_PROMPT_TOKENS, SPEND_MARGIN_EUR, SpendMeter } from "../SpendMeter";

// 1 EUR per USD keeps the arithmetic readable; the gateway passes the ledger's own pricing.
const identity = (usd: number) => usd;

describe("SpendMeter", () => {
    it("prices the prompt and the streamed text (chars / 4, rounded up) at the per-token price", () => {
        const meter = new SpendMeter({
            price: { inputUsdPerM: 2, outputUsdPerM: 10 },
            promptTokens: 1_000_000,
            toEur: identity,
        });
        expect(meter.active).toBe(true);
        expect(meter.costUsd).toBeCloseTo(2, 9);
        meter.add("a".repeat(40)); // thinking or answer: both are output
        meter.add("b".repeat(1)); // 41 chars -> 11 tokens
        expect(meter.outputTokens).toBe(11);
        expect(meter.costUsd).toBeCloseTo(2 + 11 * 10 / 1_000_000, 9);
    });

    it("counts at least one prompt token, like the estimate fallback", () => {
        const meter = new SpendMeter({ price: { inputUsdPerM: 1_000_000, outputUsdPerM: 0 }, promptTokens: 0, toEur: identity });
        expect(meter.costUsd).toBe(1);
    });

    it("converts through the ledger's pricing, not a rate of its own", () => {
        const meter = new SpendMeter({
            price: { inputUsdPerM: 1_000_000, outputUsdPerM: 0 },
            promptTokens: 2,
            toEur: (usd) => usd * 0.5 + 0.001, // FX, markup and a fixed fee, whatever they are
        });
        expect(meter.costEur).toBeCloseTo(1.001, 9);
    });

    it("stops once the running cost is within the margin of the budget", () => {
        const meter = new SpendMeter({ price: { inputUsdPerM: 0, outputUsdPerM: 1 }, promptTokens: 1, toEur: identity });
        expect(SPEND_MARGIN_EUR).toBe(0.02);
        meter.add("x".repeat(4 * 70_000)); // 70_000 tokens = 0.07 EUR
        expect(meter.costEur).toBeCloseTo(0.07, 9);
        expect(meter.shouldStop(0.1)).toBe(false); // 0.07 + 0.02 < 0.10
        meter.add("x".repeat(4 * 10_000)); // 0.08 EUR
        expect(meter.shouldStop(0.1)).toBe(true); // 0.08 + 0.02 >= 0.10
        expect(meter.shouldStop(0.5)).toBe(false);
    });

    it("an explicit margin replaces the default", () => {
        const meter = new SpendMeter({ price: { inputUsdPerM: 0, outputUsdPerM: 1 }, promptTokens: 1, toEur: identity, marginEur: 0 });
        meter.add("x".repeat(4 * 100_000)); // 0.1 EUR
        expect(meter.shouldStop(0.1)).toBe(true);
        expect(meter.shouldStop(0.1000001)).toBe(false);
    });

    it("is inactive without a price, never stops, and says why", () => {
        const meter = new SpendMeter({ promptTokens: 10, toEur: identity });
        meter.add("x".repeat(1_000_000));
        expect(meter.active).toBe(false);
        expect(meter.inactiveReason).toMatch(/per-token price/);
        expect(meter.costEur).toBe(0);
        expect(meter.shouldStop(0)).toBe(false);
    });

    it("is inactive for a price that is not a number", () => {
        const meter = new SpendMeter({ price: { inputUsdPerM: Number.NaN, outputUsdPerM: 1 }, promptTokens: 10, toEur: identity });
        expect(meter.active).toBe(false);
        expect(meter.shouldStop(0)).toBe(false);
    });

    it("a free model (price 0) is active and costs nothing", () => {
        const meter = new SpendMeter({ price: { inputUsdPerM: 0, outputUsdPerM: 0 }, promptTokens: 100, toEur: identity });
        meter.add("x".repeat(1000));
        expect(meter.active).toBe(true);
        expect(meter.costEur).toBe(0);
        expect(meter.shouldStop(0.05)).toBe(false);
    });
});

describe("estimatePromptTokens", () => {
    it("counts message characters / 4 rounded up, at least 1", () => {
        expect(estimatePromptTokens([{ role: "user", content: "a".repeat(9) }, { role: "system", content: "b".repeat(8) }])).toBe(5);
        expect(estimatePromptTokens([])).toBe(1);
        expect(estimatePromptTokens(undefined)).toBe(1);
    });

    it("counts the text parts of a structured content by their text", () => {
        const parts = [{ type: "text", text: "hello world!" }, { type: "text", text: "abcd" }];
        expect(estimatePromptTokens([{ role: "user", content: parts }])).toBe(4);
    });

    it("counts each image at a fixed figure, never its base64 (review should-fix 3)", () => {
        const dataUrl = `data:image/png;base64,${"A".repeat(1_400_000)}`;
        const parts = [{ type: "text", text: "a".repeat(400) }, { type: "image_url", image_url: { url: dataUrl } }];
        expect(estimatePromptTokens([{ role: "user", content: parts }])).toBe(100 + IMAGE_PROMPT_TOKENS);
        expect(estimatePromptTokens([{ role: "user", content: [{ type: "input_image", image_url: dataUrl }, { type: "image_url", image_url: { url: "https://x/y.png" } }] }])).toBe(2 * IMAGE_PROMPT_TOKENS);
    });

    it("counts other parts by their JSON", () => {
        const part = { type: "input_audio", input_audio: { format: "wav" } };
        expect(estimatePromptTokens([{ role: "user", content: [part] }])).toBe(Math.ceil(JSON.stringify(part).length / 4));
    });
});
