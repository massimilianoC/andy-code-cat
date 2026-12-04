import { describe, expect, it } from "vitest";
import { topTemplates } from "../topTemplates";

const presets = [
    { id: "neutral", label: "Vuoto", sortOrder: 0 },
    { id: "landing", label: "Landing", sortOrder: 1 },
    { id: "portfolio", label: "Portfolio", sortOrder: 2 },
    { id: "event", label: "Evento", sortOrder: 3 },
    { id: "old", label: "Vecchio", sortOrder: 4, isActive: false },
];

describe("topTemplates", () => {
    it("orders by the user's own usage, then catalog order", () => {
        const projects = [{ presetId: "event" }, { presetId: "event" }, { presetId: "portfolio" }, {}];
        expect(topTemplates(presets, projects).map((t) => [t.id, t.uses])).toEqual([
            ["event", 2],
            ["portfolio", 1],
            ["landing", 0],
        ]);
    });

    it("leaves out the blank preset and inactive templates", () => {
        const ids = topTemplates(presets, [{ presetId: "neutral" }, { presetId: "old" }]).map((t) => t.id);
        expect(ids).not.toContain("neutral");
        expect(ids).not.toContain("old");
    });

    it("respects the limit", () => {
        expect(topTemplates(presets, [], 2)).toHaveLength(2);
    });
});
