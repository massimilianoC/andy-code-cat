import { describe, expect, it } from "vitest";
import { matches } from "../findInPage";

describe("find in page", () => {
    it("ignores case and accents", () => {
        expect(matches("Accessibilità del sito", "ACCESSIBILITA")).toBe(true);
    });
    it("needs at least two characters", () => {
        expect(matches("Export", "e")).toBe(false);
        expect(matches("Export", "ex")).toBe(true);
    });
});
