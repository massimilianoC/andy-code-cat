import { describe, expect, it } from "vitest";
import { kioskGamePrompt, kioskQrDataUrl, moveItemUp, runStatusKey, toggleItem } from "../kioskUi";
import { ARCADE_PROMPT_PREFIX, ARCADE_SURPRISE_LINE } from "@/lib/arcade/arcadeRecipe";

describe("owner shelf editing", () => {
    it("adds at the end, removes, and moves an item one place up", () => {
        expect(toggleItem(["a", "b"], "c")).toEqual(["a", "b", "c"]);
        expect(toggleItem(["a", "b", "c"], "b")).toEqual(["a", "c"]);
        expect(moveItemUp(["a", "b", "c"], 2)).toEqual(["a", "c", "b"]);
        expect(moveItemUp(["a", "b"], 0)).toEqual(["a", "b"]);
    });
});

describe("editor prompt", () => {
    const fixed = () => 0.42;

    it("is the Arcade prompt: the idea as the player's own idea, the surprise line without one", () => {
        const withIdea = kioskGamePrompt("  un gatto sui tetti  ", fixed);
        expect(withIdea.startsWith(ARCADE_PROMPT_PREFIX)).toBe(true);
        expect(withIdea).toContain("un gatto sui tetti");
        expect(withIdea).not.toContain(ARCADE_SURPRISE_LINE);
        const surprise = kioskGamePrompt("   ", fixed);
        expect(surprise.startsWith(ARCADE_PROMPT_PREFIX)).toBe(true);
        expect(surprise).toContain(ARCADE_SURPRISE_LINE);
    });

    it("shows every worker step as working", () => {
        expect(runStatusKey("queued")).toBe("queued");
        expect(runStatusKey("generation")).toBe("working");
        expect(runStatusKey("done")).toBe("done");
    });
});

describe("kiosk QR", () => {
    it("is an SVG data URL drawn locally", () => {
        const url = kioskQrDataUrl("https://app.example.test/k/fiera-2026");
        expect(url.startsWith("data:image/svg+xml;charset=utf-8,")).toBe(true);
        expect(decodeURIComponent(url.slice(url.indexOf(",") + 1))).toContain("<svg");
    });
});
