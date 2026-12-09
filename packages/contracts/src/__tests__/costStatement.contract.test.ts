import { describe, expect, it } from "vitest";
import { canonicalJson, costStatementPeriodSchema, eurToMicro, formatMicroEur, microToCents, microToEur } from "../costStatement";

describe("cost statement amounts", () => {
    it("turns EUR floats into integer micro-euros, half away from zero, without binary noise", () => {
        expect(eurToMicro(0.000123)).toBe(123);
        expect(eurToMicro(0.0000125)).toBe(13); // 12.499999999999998 before the noise is dropped
        expect(eurToMicro(-0.0000125)).toBe(-13);
        expect(eurToMicro(0.1 + 0.2)).toBe(300_000);
        expect(eurToMicro(undefined)).toBe(0);
        expect(eurToMicro(Number.NaN)).toBe(0);
        expect(Object.is(eurToMicro(-0.0000001), 0)).toBe(true);
    });

    it("rounds to the cent half away from zero and formats with integer arithmetic", () => {
        expect(microToCents(5_000)).toBe(1);
        expect(microToCents(4_999)).toBe(0);
        expect(microToCents(-5_000)).toBe(-1);
        expect(formatMicroEur(1_234_567, 2)).toBe("1.23");
        expect(formatMicroEur(1_235_000, 2, ",")).toBe("1,24");
        expect(formatMicroEur(123, 6, ",")).toBe("0,000123");
        expect(formatMicroEur(-1_500_000, 0)).toBe("-2");
        expect(formatMicroEur(-1, 2)).toBe("0.00");
        expect(microToEur(1_234_567)).toBe(1.234567);
    });
});

describe("canonicalJson", () => {
    it("gives the same bytes whatever the key order, and drops undefined members", () => {
        const a = canonicalJson({ b: 1, a: { d: [1, { z: true, y: null }], c: "x" }, u: undefined });
        const b = canonicalJson({ a: { c: "x", d: [1, { y: null, z: true }] }, b: 1 });
        expect(a).toBe(b);
        expect(a).toBe('{"a":{"c":"x","d":[1,{"y":null,"z":true}]},"b":1}');
    });

    it("refuses values JSON cannot carry exactly", () => {
        expect(() => canonicalJson({ n: Number.POSITIVE_INFINITY })).toThrow();
    });
});

describe("costStatementPeriodSchema", () => {
    it("accepts YYYY-MM only", () => {
        expect(costStatementPeriodSchema.safeParse("2026-12").success).toBe(true);
        for (const bad of ["2026-13", "2026-1", "26-12", "2026-12-01", "abcd-ef"]) {
            expect(costStatementPeriodSchema.safeParse(bad).success).toBe(false);
        }
    });
});
