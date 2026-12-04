import { describe, expect, it } from "vitest";
import { clampDock, DOCK_DEFAULT, freeDockPosition, parseDockPlacement, serializeDockPlacement } from "../dockPosition";

describe("dock placement", () => {
    it("defaults to locked when nothing or garbage is stored", () => {
        expect(parseDockPlacement(null)).toEqual(DOCK_DEFAULT);
        expect(parseDockPlacement("{oops")).toEqual(DOCK_DEFAULT);
        expect(parseDockPlacement("{}")).toEqual(DOCK_DEFAULT);
    });

    it("round-trips an unlocked position", () => {
        const p = { locked: false, x: 120, y: 40 };
        expect(parseDockPlacement(serializeDockPlacement(p))).toEqual(p);
    });

    it("drops a half position", () => {
        expect(parseDockPlacement(JSON.stringify({ locked: false, x: 10 }))).toEqual({ locked: false, x: null, y: null });
    });

    it("free position only when unlocked and placed", () => {
        expect(freeDockPosition({ locked: true, x: 1, y: 2 })).toBeNull();
        expect(freeDockPosition({ locked: false, x: null, y: null })).toBeNull();
        expect(freeDockPosition({ locked: false, x: 1, y: 2 })).toEqual({ x: 1, y: 2 });
    });

    it("clamps inside the panel with a margin", () => {
        const dock = { width: 300, height: 40 };
        const panel = { width: 800, height: 600 };
        expect(clampDock({ x: -50, y: -10 }, dock, panel)).toEqual({ x: 8, y: 8 });
        expect(clampDock({ x: 900, y: 900 }, dock, panel)).toEqual({ x: 492, y: 552 });
        expect(clampDock({ x: 100.4, y: 200.6 }, dock, panel)).toEqual({ x: 100, y: 201 });
    });

    it("sticks to the margin when the panel is narrower than the dock", () => {
        expect(clampDock({ x: 200, y: 10 }, { width: 500, height: 40 }, { width: 390, height: 600 })).toEqual({ x: 8, y: 10 });
    });
});
