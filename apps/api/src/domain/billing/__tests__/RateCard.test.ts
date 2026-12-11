import { describe, expect, it } from "vitest";
import {
    assertValidRateTable,
    bootstrapRateTable,
    mergeRateTable,
    RateCardError,
    selectActiveRateCard,
    type RateCardBootstrap,
    type RateCardVersion,
} from "../RateCard";

const ENV: RateCardBootstrap = { usdToEurRate: 0.92, markupFactor: 1.1, textEurPer1kTokens: 0.005, imageEurPerAsset: 0.1, videoEurPerAsset: 0.2 };

function version(n: number, effectiveFrom: string, usdToEurRate = 0.9): RateCardVersion {
    return {
        ...bootstrapRateTable(ENV),
        usdToEurRate,
        version: n,
        effectiveFrom: new Date(effectiveFrom),
        createdAt: new Date(effectiveFrom),
        source: n === 1 ? "seed" : "superadmin",
    };
}

describe("RateCard", () => {
    it("selects the highest version already effective", () => {
        const versions = [version(1, "2026-01-01"), version(3, "2026-12-01"), version(2, "2026-06-01")];
        expect(selectActiveRateCard(versions, new Date("2026-12-10"))?.version).toBe(3);
        expect(selectActiveRateCard(versions, new Date("2026-07-01"))?.version).toBe(2);
    });

    it("ignores a version whose effectiveFrom is in the future", () => {
        const versions = [version(1, "2026-01-01"), version(2, "2027-01-01")];
        expect(selectActiveRateCard(versions, new Date("2026-12-10"))?.version).toBe(1);
        expect(selectActiveRateCard([], new Date())).toBeNull();
    });

    it("seeds version 1 from the environment exactly as resolveRates priced before C1", () => {
        const table = bootstrapRateTable(ENV);
        expect(table.usdToEurRate).toBe(0.92);
        expect(table.platformMarkupPct).toBeCloseTo(0.1, 12);
        expect(table.infraCostPct).toBe(0.05);
        expect(table.textEurPer1kTokens).toBe(0.005);
    });

    it("seeds version 1 from the old PlatformConfig.costRates where it was set", () => {
        const table = bootstrapRateTable(ENV, { usdToEurRate: 0.85, platformMarkupPct: 0.25, perType: { "llm.chat": { markupPct: 0.3 } } });
        expect(table.usdToEurRate).toBe(0.85);
        expect(table.platformMarkupPct).toBe(0.25);
        expect(table.imageEurPerAsset).toBe(0.1);
        expect(table.perType).toEqual({ "llm.chat": { markupPct: 0.3 } });
    });

    it("merges a save over the active table, perType type by type", () => {
        const base = bootstrapRateTable(ENV, { perType: { "llm.chat": { markupPct: 0.3 } } });
        const merged = mergeRateTable(base, { usdToEurRate: 0.95, perType: { "image.gen": { fixedFeeEur: 0.01 } } });
        expect(merged.usdToEurRate).toBe(0.95);
        expect(merged.platformMarkupPct).toBe(base.platformMarkupPct);
        expect(merged.perType).toEqual({ "llm.chat": { markupPct: 0.3 }, "image.gen": { fixedFeeEur: 0.01 } });
    });

    it("validates perType: known types, known fields, non-negative numbers (a negative markupPct is refused)", () => {
        const base = bootstrapRateTable(ENV);
        const withPerType = (perType: unknown) => ({ ...base, perType }) as never;
        expect(() => assertValidRateTable(withPerType({ "llm.chat": { markupPct: 0.2, fixedFeeEur: 0.01, note: "ok" } }))).not.toThrow();
        // Retired (B5 audit B4): it was saved but never read by pricing, so a save may not set it.
        expect(() => assertValidRateTable(withPerType({ "llm.chat": { useProviderCost: true } }))).toThrow(RateCardError);
        expect(() => assertValidRateTable(withPerType({ "llm.chat": { markupPct: -0.1 } }))).toThrow(RateCardError);
        expect(() => assertValidRateTable(withPerType({ "llm.chat": { infraPct: 11 } }))).toThrow(RateCardError);
        expect(() => assertValidRateTable(withPerType({ "llm.chat": { fixedFeeEur: Number.NaN } }))).toThrow(RateCardError);
        expect(() => assertValidRateTable(withPerType({ "llm.chat": { assetRateEur: "1" } }))).toThrow(RateCardError);
        expect(() => assertValidRateTable(withPerType({ "made.up": { markupPct: 0.1 } }))).toThrow(RateCardError);
        expect(() => assertValidRateTable(withPerType({ "llm.chat": { surprise: 1 } }))).toThrow(RateCardError);
        expect(() => assertValidRateTable(withPerType({ "llm.chat": { useProviderCost: "yes" } }))).toThrow(RateCardError);
        expect(() => assertValidRateTable(withPerType({ "llm.chat": null }))).toThrow(RateCardError);
        expect(() => assertValidRateTable(withPerType([]))).toThrow(RateCardError);
    });

    it("drops the retired useProviderCost a stored version holds, so the next save is valid (B5 audit B4)", () => {
        const stored = bootstrapRateTable(ENV, { perType: { "llm.chat": { markupPct: 0.3, useProviderCost: true } } as never });
        expect(stored.perType).toEqual({ "llm.chat": { markupPct: 0.3 } });
        const base = { ...bootstrapRateTable(ENV), perType: { "llm.chat": { markupPct: 0.3, useProviderCost: false }, "image.gen": { useProviderCost: true } } } as never;
        const merged = mergeRateTable(base, { usdToEurRate: 0.95 });
        expect(merged.perType).toEqual({ "llm.chat": { markupPct: 0.3 } });
        expect(() => assertValidRateTable(merged)).not.toThrow();
        const patched = mergeRateTable(base, { perType: { "llm.chat": { markupPct: 0.4, useProviderCost: true } } as never });
        expect(patched.perType).toEqual({ "llm.chat": { markupPct: 0.4 } });
    });

    it("does not carry an old table's unknown perType key into version 1", () => {
        const table = bootstrapRateTable(ENV, { perType: { "llm.chat": { markupPct: 0.3 }, "gone.type": { markupPct: 0.1 } } as never });
        expect(table.perType).toEqual({ "llm.chat": { markupPct: 0.3 } });
        expect(() => assertValidRateTable(table)).not.toThrow();
    });

    it("refuses negative, non-finite or zero-FX tables", () => {
        expect(() => assertValidRateTable({ ...bootstrapRateTable(ENV), usdToEurRate: 0 })).toThrow(RateCardError);
        expect(() => assertValidRateTable({ ...bootstrapRateTable(ENV), platformMarkupPct: -0.1 })).toThrow(RateCardError);
        expect(() => assertValidRateTable({ ...bootstrapRateTable(ENV), infraCostPct: Number.NaN })).toThrow(RateCardError);
        expect(() => assertValidRateTable(bootstrapRateTable(ENV))).not.toThrow();
    });
});
