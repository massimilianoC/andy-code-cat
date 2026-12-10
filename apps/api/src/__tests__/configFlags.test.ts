import { describe, expect, it } from "vitest";
import { isFlagOn } from "../configFlags";

describe("lenient environment flags (SPEND_ENFORCEMENT_FORCE_PREPAID)", () => {
    it("reads the usual ways of saying on", () => {
        for (const value of ["true", "TRUE", " True ", "1", "yes", "on", "ON"]) expect(isFlagOn(value), value).toBe(true);
    });

    it("reads anything else as off, without failing", () => {
        for (const value of [undefined, "", "false", "0", "no", "off", "treu"]) expect(isFlagOn(value), String(value)).toBe(false);
    });
});
