import { describe, expect, it } from "vitest";
import { parseUiQuery, resolveUiVariant } from "../uiBeta";

describe("ui beta switch", () => {
    it("reads the query parameter", () => {
        expect(parseUiQuery("?ui=beta")).toBe("beta");
        expect(parseUiQuery("?ui=new")).toBe("beta");
        expect(parseUiQuery("?ui=classic")).toBe("classic");
        expect(parseUiQuery("?x=1")).toBeNull();
        expect(parseUiQuery("?ui=whatever")).toBeNull();
    });

    it("lets the query win over the stored value", () => {
        expect(resolveUiVariant("?ui=classic", "1")).toBe("classic");
        expect(resolveUiVariant("?ui=beta", null)).toBe("beta");
    });

    it("falls back to the stored value, classic by default", () => {
        expect(resolveUiVariant("", "1")).toBe("beta");
        expect(resolveUiVariant("", null)).toBe("classic");
        expect(resolveUiVariant("", "0")).toBe("classic");
    });
});
