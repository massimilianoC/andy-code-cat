import { describe, expect, it } from "vitest";
import {
    centsToMicroCredits,
    cents,
    formatMicroCredits,
    microCredits,
    microCreditsFromEur,
    MoneyFormatError,
    parseAmountToMicroCredits,
    parseCreditsToMicro,
    parseEuroToCents,
} from "../Money";

describe("Money", () => {
    it("1 € = 100 credits; 1 cent = 1 credit = 10^6 micro-credits", () => {
        expect(centsToMicroCredits(cents(100n))).toBe(100_000_000n);
        expect(centsToMicroCredits(cents(1n))).toBe(1_000_000n);
    });

    it("parses euro typed by a person into cents, without floats", () => {
        expect(parseEuroToCents("5")).toBe(500n);
        expect(parseEuroToCents("12.50")).toBe(1250n);
        expect(parseEuroToCents("0,1")).toBe(10n);
        expect(parseEuroToCents("-1.05")).toBe(-105n);
        // 0.1 + 0.2 in float is 0.30000000000000004; here it never is a float.
        expect(parseEuroToCents("0.3")).toBe(30n);
    });

    it("refuses amounts that are not plain decimals or carry too many decimals", () => {
        expect(() => parseEuroToCents("1.005")).toThrow(MoneyFormatError);
        expect(() => parseEuroToCents("1e3")).toThrow(MoneyFormatError);
        expect(() => parseEuroToCents("")).toThrow(MoneyFormatError);
        expect(() => parseCreditsToMicro("1.0000001")).toThrow(MoneyFormatError);
    });

    it("parses credits down to the micro-credit", () => {
        expect(parseCreditsToMicro("100")).toBe(100_000_000n);
        expect(parseCreditsToMicro("0.000001")).toBe(1n);
        expect(parseAmountToMicroCredits({ unit: "eur", value: "1" })).toBe(parseAmountToMicroCredits({ unit: "credits", value: "100" }));
    });

    it("turns a euro price into micro-credits (10^-8 €), rounding once", () => {
        expect(microCreditsFromEur(1)).toBe(100_000_000n);
        expect(microCreditsFromEur(0.012345)).toBe(1_234_500n);
        expect(microCreditsFromEur(0)).toBe(0n);
        expect(microCreditsFromEur(-1)).toBe(0n);
        expect(microCreditsFromEur(Number.NaN)).toBe(0n);
    });

    it("keeps a sub-micro-euro price that micro-euro rounding would drop", () => {
        // An embedding: ~1.9e-7 USD, i.e. ~1.75e-7 € before markup: below half a micro-euro.
        const eur = 1.9e-7 * 0.92;
        expect(Math.round(eur * 1e6)).toBe(0);
        expect(microCreditsFromEur(eur)).toBe(17n);
    });

    it("formats micro-credits as a decimal string for presentation only", () => {
        expect(formatMicroCredits(microCredits(100_000_000n))).toBe("100");
        expect(formatMicroCredits(microCredits(-12_500_000n))).toBe("-12.5");
        expect(formatMicroCredits(microCredits(1n))).toBe("0.000001");
    });
});
