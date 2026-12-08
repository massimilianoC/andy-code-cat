import { afterEach, describe, expect, it, vi } from "vitest";
import { ARCADE_GAME_PRESET_IDS, ARCADE_GUIDE_KEY, arcadeGuideOptions, loadArcadeGuide, saveArcadeGuide } from "../arcadeRecipe";

const GUIDE = "0123456789abcdef01234567";

function memoryStorage() {
    const values = new Map<string, string>();
    return {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => { values.set(key, value); },
        removeItem: (key: string) => { values.delete(key); },
    };
}

afterEach(() => { vi.unstubAllGlobals(); });

describe("Arcade guidelines", () => {
    it("offers the owner's projects without a guide of their own, games and leftover drafts excluded", () => {
        const options = arcadeGuideOptions([
            { id: "site", name: "Forno Rossi" },
            { id: "game", name: "Snail", presetId: ARCADE_GAME_PRESET_IDS[0] },
            { id: "child", name: "Figlio", parentProjectId: "site" },
            { id: "deck", name: "Slide", presetId: "slide_deck" },
            { id: "draft", name: "Vibe draft — Create an original arcade videogame" },
        ]);
        expect(options.map((p) => p.id)).toEqual(["site", "deck"]);
    });

    it("stores the choice under its own key and clears it with null", () => {
        const storage = memoryStorage();
        vi.stubGlobal("localStorage", storage);
        expect(loadArcadeGuide()).toBeNull();
        saveArcadeGuide(GUIDE);
        expect(storage.getItem(ARCADE_GUIDE_KEY)).toBe(GUIDE);
        expect(loadArcadeGuide()).toBe(GUIDE);
        saveArcadeGuide(null);
        expect(storage.getItem(ARCADE_GUIDE_KEY)).toBeNull();
    });

    it("ignores a stored value that is not a project id, and storage that is unavailable", () => {
        const storage = memoryStorage();
        storage.setItem(ARCADE_GUIDE_KEY, "not-an-id");
        vi.stubGlobal("localStorage", storage);
        expect(loadArcadeGuide()).toBeNull();
        vi.unstubAllGlobals();
        vi.stubGlobal("localStorage", undefined);
        expect(loadArcadeGuide()).toBeNull();
        expect(() => saveArcadeGuide(GUIDE)).not.toThrow();
    });
});
