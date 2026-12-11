/**
 * The arithmetic of prepaid holds (C2, ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §10.4–10.7).
 */
import { describe, expect, it } from "vitest";
import {
    clampOutputTokens,
    MIN_OUTPUT_TOKENS,
    minOutputTokens,
    REASONING_MIN_OUTPUT_TOKENS,
    releaseForCharge,
    UNCLAMPED_OUTPUT_TOKENS,
} from "../CreditHold";

describe("max_tokens clamp", () => {
    it("is min(requested, floor(affordable / output price per token))", () => {
        expect(clampOutputTokens({ requested: 4000, affordableMicro: 1_000_000n, outputMicroPerToken: 500, reasoning: false })).toEqual({ kind: "clamped", maxTokens: 2000 });
        expect(clampOutputTokens({ requested: 1000, affordableMicro: 1_000_000n, outputMicroPerToken: 500, reasoning: false })).toEqual({ kind: "unchanged" });
    });

    it("clamps an unbounded request only below the unclamped ceiling", () => {
        expect(clampOutputTokens({ requested: undefined, affordableMicro: BigInt(UNCLAMPED_OUTPUT_TOKENS * 500), outputMicroPerToken: 500, reasoning: false })).toEqual({ kind: "unchanged" });
        expect(clampOutputTokens({ requested: undefined, affordableMicro: 1_000_000n, outputMicroPerToken: 500, reasoning: false })).toEqual({ kind: "clamped", maxTokens: 2000 });
    });

    it("refuses below the minimum answer, which is higher for a reasoning model", () => {
        const affordable = BigInt(1000 * 500);
        expect(clampOutputTokens({ requested: 8000, affordableMicro: affordable, outputMicroPerToken: 500, reasoning: false })).toEqual({ kind: "clamped", maxTokens: 1000 });
        expect(clampOutputTokens({ requested: 8000, affordableMicro: affordable, outputMicroPerToken: 500, reasoning: true })).toEqual({ kind: "refused", affordableTokens: 1000 });
        expect(clampOutputTokens({ requested: 8000, affordableMicro: 0n, outputMicroPerToken: 500, reasoning: false })).toEqual({ kind: "refused", affordableTokens: 0 });
    });

    it("needs only what a small request asks for, even below the minimum", () => {
        expect(minOutputTokens(false)).toBe(MIN_OUTPUT_TOKENS);
        expect(minOutputTokens(true)).toBe(REASONING_MIN_OUTPUT_TOKENS);
        expect(minOutputTokens(true, 50)).toBe(50);
        expect(clampOutputTokens({ requested: 50, affordableMicro: BigInt(60 * 500), outputMicroPerToken: 500, reasoning: true })).toEqual({ kind: "unchanged" });
    });

    it("leaves a call alone when output is free or unpriced", () => {
        expect(clampOutputTokens({ requested: 100, affordableMicro: 0n, outputMicroPerToken: 0, reasoning: false })).toEqual({ kind: "unchanged" });
    });
});

describe("a charge inside a hold", () => {
    it("releases min(charge, hold left), never negative", () => {
        expect(releaseForCharge(5n, 20n)).toBe(5n);
        expect(releaseForCharge(30n, 20n)).toBe(20n);
        expect(releaseForCharge(30n, 0n)).toBe(0n);
        expect(releaseForCharge(0n, 20n)).toBe(0n);
    });
});
