import { describe, expect, it } from "vitest";
import { isGenericProjectName } from "../vibecore";

describe("isGenericProjectName", () => {
    it("recognises words that say what a project is, not what it is called", () => {
        // Production, 2026-12-07: a Vibe game was renamed "Project" from the prefill's fallback.
        for (const name of ["Project", "  project ", "Nuovo progetto", "My Website", "Il mio sito", "Gioco", "Untitled", "", null, undefined, "—"]) {
            expect(isGenericProjectName(name), String(name)).toBe(true);
        }
    });

    it("keeps real names, also when they contain a generic word", () => {
        for (const name of ["Coltello & Burro 1986", "Cooperativa Sinergia", "Crazy Goat", "Project Zero", "Sito Rossi", "Andy Arcade"]) {
            expect(isGenericProjectName(name), name).toBe(false);
        }
    });
});
