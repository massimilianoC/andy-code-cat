import { describe, expect, it } from "vitest";
import { kioskQrDataUrl, moveItemUp, toggleItem } from "../kioskUi";

describe("owner shelf editing", () => {
    it("adds at the end, removes, and moves an item one place up", () => {
        expect(toggleItem(["a", "b"], "c")).toEqual(["a", "b", "c"]);
        expect(toggleItem(["a", "b", "c"], "b")).toEqual(["a", "c"]);
        expect(moveItemUp(["a", "b", "c"], 2)).toEqual(["a", "c", "b"]);
        expect(moveItemUp(["a", "b"], 0)).toEqual(["a", "b"]);
    });
});

describe("kiosk QR", () => {
    it("is an SVG data URL drawn locally", () => {
        const url = kioskQrDataUrl("https://app.example.test/k/fiera-2026");
        expect(url.startsWith("data:image/svg+xml;charset=utf-8,")).toBe(true);
        expect(decodeURIComponent(url.slice(url.indexOf(",") + 1))).toContain("<svg");
    });
});
