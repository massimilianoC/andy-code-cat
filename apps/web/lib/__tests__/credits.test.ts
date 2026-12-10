import { describe, expect, it } from "vitest";
import { adminGrantCreditsSchema } from "@andy-code-cat/contracts";
import { creditsToMicro, formatCredits, formatCreditsAsEur, isExhausted, newMovementKey } from "../credits";

describe("service credits for presentation", () => {
    it("shows micro-credits as credits with at most two decimals", () => {
        expect(formatCredits("100000000", "en")).toBe("100");
        expect(formatCredits("12345678", "en")).toBe("12.35");
        expect(formatCredits("1234500000000", "it")).toBe("1.234.500");
        expect(formatCredits("-2500000", "en")).toBe("-2.5");
        expect(formatCredits("4999", "en")).toBe("0");
    });

    it("shows the euro equivalent: 100 credits = 1 €", () => {
        expect(formatCreditsAsEur("100000000", "en")).toBe("€1.00");
        expect(formatCreditsAsEur("250000000", "en")).toBe("€2.50");
    });

    it("an empty or negative balance is exhausted", () => {
        expect(isExhausted("0")).toBe(true);
        expect(isExhausted("-1")).toBe(true);
        expect(isExhausted("1")).toBe(false);
        expect(creditsToMicro(1.5)).toBe("1500000");
    });

    it("makes a grant key the API accepts", () => {
        const key = newMovementKey(new Date("2026-12-10T10:00:00Z"));
        expect(key.startsWith("grant-2026-12-10-")).toBe(true);
        expect(adminGrantCreditsSchema.safeParse({ movementId: key, amount: { unit: "eur", value: "1" }, kind: "gift" }).success).toBe(true);
        expect(newMovementKey()).not.toBe(newMovementKey());
    });
});
