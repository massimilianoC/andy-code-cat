import { describe, expect, it } from "vitest";
import { resolvePlatformTerms } from "../PlatformTerms";

const COMPLETE = { termsVersion: "t1", termsUrl: "https://example.test/t", privacyVersion: "p1", privacyUrl: "https://example.test/p" };

describe("resolvePlatformTerms (SERVICE_PLANS_AND_PAYMENTS.md §2.7)", () => {
    it("is off without a config, without a section, or unless switched on", () => {
        expect(resolvePlatformTerms(null).enforced).toBe(false);
        expect(resolvePlatformTerms({}).enforced).toBe(false);
        expect(resolvePlatformTerms({ terms: COMPLETE }).enforced).toBe(false);
        expect(resolvePlatformTerms({ terms: { ...COMPLETE, required: false } }).enforced).toBe(false);
    });

    it("is enforced only with every version and URL set", () => {
        expect(resolvePlatformTerms({ terms: { ...COMPLETE, required: true } })).toEqual({ enforced: true, ...COMPLETE });
        for (const field of Object.keys(COMPLETE) as Array<keyof typeof COMPLETE>) {
            expect(resolvePlatformTerms({ terms: { ...COMPLETE, required: true, [field]: "  " } }).enforced, field).toBe(false);
        }
    });

    it("trims the stored values", () => {
        expect(resolvePlatformTerms({ terms: { ...COMPLETE, required: true, termsVersion: " t1 " } }).termsVersion).toBe("t1");
    });
});
