import { describe, expect, it } from "vitest";
import { formatHubParam, parseHubParam, resolveSubtab } from "../projectHubNav";

describe("project hub navigation", () => {
    it("parses a tab and a sub-tab", () => {
        expect(parseHubParam("dati.arcade")).toEqual({ tab: "dati", sub: "arcade" });
    });

    it("gives a tab with sub-tabs its first sub-tab", () => {
        expect(parseHubParam("dati")).toEqual({ tab: "dati", sub: "moduli" });
        expect(parseHubParam("analytics.nope")).toEqual({ tab: "analytics", sub: "visite" });
    });

    it("falls back to INFO for anything unknown or empty", () => {
        expect(parseHubParam(null)).toEqual({ tab: "info" });
        expect(parseHubParam("")).toEqual({ tab: "info" });
        expect(parseHubParam("settings.x")).toEqual({ tab: "info" });
    });

    it("ignores a sub-tab on a tab that has none", () => {
        expect(parseHubParam("media.moduli")).toEqual({ tab: "media" });
        expect(resolveSubtab("brief", "x")).toBeUndefined();
    });

    it("round-trips through the query value", () => {
        expect(formatHubParam({ tab: "dati", sub: "export" })).toBe("dati.export");
        expect(formatHubParam({ tab: "dati" })).toBe("dati.moduli");
        expect(formatHubParam({ tab: "brief" })).toBe("brief");
    });
});
