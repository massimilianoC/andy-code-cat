import { describe, expect, it } from "vitest";
import { currentCodeLayout, parseCodeLayout, splitOrientation } from "../codeLayout";

describe("code layout", () => {
    it("parses stored values and falls back to full", () => {
        expect(parseCodeLayout("below")).toBe("below");
        expect(parseCodeLayout("side")).toBe("side");
        expect(parseCodeLayout("full")).toBe("full");
        expect(parseCodeLayout(null)).toBe("full");
        expect(parseCodeLayout("diagonal")).toBe("full");
    });
    it("derives the layout on screen from the split flag", () => {
        expect(currentCodeLayout(false, "below")).toBe("full");
        expect(currentCodeLayout(true, "below")).toBe("below");
        expect(currentCodeLayout(true, "side")).toBe("side");
        // split turned on elsewhere while "full" was preferred: side by side, as before
        expect(currentCodeLayout(true, "full")).toBe("side");
    });
    it("maps to the split orientation", () => {
        expect(splitOrientation("below")).toBe("vertical");
        expect(splitOrientation("side")).toBe("horizontal");
    });
});
