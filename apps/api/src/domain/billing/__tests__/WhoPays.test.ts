import { describe, expect, it } from "vitest";
import { chargeOf, isChargeableEnding } from "../WhoPays";

describe("who pays", () => {
    it("charges a completed or stopped attempt for what it consumed", () => {
        expect(isChargeableEnding("completed", "chat")).toBe(true);
        expect(isChargeableEnding("stopped", "chat")).toBe(true);
    });

    it("does not charge a failure on Andy's side (a text reply broken by a read error)", () => {
        expect(isChargeableEnding("read-error", "chat")).toBe(false);
        expect(isChargeableEnding("failed", "chat")).toBe(false);
        expect(isChargeableEnding("rejected", "chat")).toBe(false);
    });

    it("charges an image the provider accepted that then failed, at the estimate", () => {
        expect(isChargeableEnding("read-error", "image")).toBe(true);
    });

    it("never charges an account that is not prepaid, nor a row that priced nothing", () => {
        expect(chargeOf({ prepaid: false, ending: "completed", pricing: "chat", unpriced: false })).toBe(false);
        expect(chargeOf({ prepaid: true, ending: "completed", pricing: "chat", unpriced: true })).toBe(false);
        expect(chargeOf({ prepaid: true, ending: "completed", pricing: "chat", unpriced: false })).toBe(true);
    });
});
