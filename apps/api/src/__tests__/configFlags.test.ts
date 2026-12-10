import { describe, expect, it } from "vitest";
import { flagWarning, isFlagOn, isUnrecognisedFlag } from "../configFlags";

describe("lenient environment flags (SPEND_ENFORCEMENT_FORCE_PREPAID)", () => {
    it("reads the usual ways of saying on", () => {
        for (const value of ["true", "TRUE", " True ", "1", "yes", "on", "ON"]) expect(isFlagOn(value), value).toBe(true);
    });

    it("reads anything else as off, without failing", () => {
        for (const value of [undefined, "", "false", "0", "no", "off", "treu"]) expect(isFlagOn(value), String(value)).toBe(false);
    });

    it("flags a non-empty value that is neither on nor off, so the boot can warn", () => {
        for (const value of [undefined, "", "  ", "true", "OFF", " 0 ", "no"]) expect(isUnrecognisedFlag(value), String(value)).toBe(false);
        for (const value of ["ture", "enabled", "prepaid", "2"]) expect(isUnrecognisedFlag(value), value).toBe(true);
        expect(flagWarning("SPEND_ENFORCEMENT_FORCE_PREPAID", "ture")).toContain("read as OFF");
        expect(flagWarning("SPEND_ENFORCEMENT_FORCE_PREPAID", "false")).toBeNull();
    });
});
