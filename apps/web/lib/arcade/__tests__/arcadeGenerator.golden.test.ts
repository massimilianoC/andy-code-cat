import { describe, expect, it } from "vitest";
import { generatorConfigSchema, GENERATOR_MAX_OPTIONS, GENERATOR_MAX_WHEELS } from "@andy-code-cat/contracts";
import {
    ARCADE_GENERATOR, ARCADE_GENRES, ARCADE_HEROES, ARCADE_PROMPT_PREFIX, ARCADE_SETTINGS, ARCADE_STYLES, ARCADE_SURPRISE_LINE, ARCADE_TWISTS,
    buildArcadeGamePrompt, randomArcadeRecipe, type ArcadeOption, type ArcadeRecipe,
} from "../arcadeRecipe";

// The prompt builder and the draw as they were before the generator engine (2026.12.07.6), frozen:
// the Arcade must send the same prompt and draw the same recipe, byte for byte.
function legacyPick(options: ArcadeOption[], id: string): ArcadeOption {
    return options.find((option) => option.id === id) ?? options[0]!;
}
function legacyRandom(random: () => number): ArcadeRecipe {
    const draw = (options: ArcadeOption[]) => options[Math.min(options.length - 1, Math.floor(random() * options.length))]!.id;
    return { genre: draw(ARCADE_GENRES), style: draw(ARCADE_STYLES), setting: draw(ARCADE_SETTINGS), hero: draw(ARCADE_HEROES), twist: draw(ARCADE_TWISTS), extra: "" };
}
function legacyPrompt(recipe: ArcadeRecipe, options: { surprise?: boolean } = {}): string {
    const genre = ARCADE_GENRES.find((option) => option.id === recipe.genre) ?? ARCADE_GENRES[0]!;
    const style = legacyPick(ARCADE_STYLES, recipe.style);
    const setting = legacyPick(ARCADE_SETTINGS, recipe.setting);
    const hero = legacyPick(ARCADE_HEROES, recipe.hero);
    const twist = legacyPick(ARCADE_TWISTS, recipe.twist);
    const lines = [
        `${ARCADE_PROMPT_PREFIX} ${genre.prompt}.`,
        `Visual style: ${style.prompt}.`,
        `Setting: ${setting.prompt}. Main character: ${hero.prompt}, with an original name you invent.`,
        twist.prompt ? `Twist: ${twist.prompt}.` : "",
        recipe.extra.trim() ? `Player's own idea: ${recipe.extra.trim().slice(0, 600)}` : "",
        "Gameplay: a start screen with the title and a controls legend, at least three levels of rising difficulty, score and lives in the HUD, game over with an instant restart.",
        "Controls: WASD or arrow keys to move, Space for the main action, Shift for the second action, Enter or Space to start, P to pause.",
        `Touch: call AndyArcade.configure({ touch: "${genre.touch}", buttons: ${JSON.stringify(genre.buttons)}, orientation: "${genre.touch === "swipe" || genre.touch === "tap" ? "portrait" : "landscape"}" }) as the ARCADE SDK rules say; do not draw touch controls yourself.`,
        "Everything must be original: if the idea recalls an existing game, keep only the mechanics and invent the title, characters and art.",
        options.surprise ? ARCADE_SURPRISE_LINE : "",
    ];
    return lines.filter(Boolean).join("\n");
}

function seeded(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state * 1664525 + 1013904223) >>> 0;
        return state / 2 ** 32;
    };
}

describe("Arcade generator — golden", () => {
    it("is a valid generator within the gamepad limits", () => {
        expect(() => generatorConfigSchema.parse(ARCADE_GENERATOR)).not.toThrow();
        expect(ARCADE_GENERATOR.wheels.length).toBeLessThanOrEqual(GENERATOR_MAX_WHEELS);
        for (const wheel of ARCADE_GENERATOR.wheels) expect(wheel.options.length).toBeLessThanOrEqual(GENERATOR_MAX_OPTIONS);
    });

    it("writes the same prompt as before for every combination of the reels", () => {
        let checked = 0;
        for (const genre of ARCADE_GENRES) for (const style of ARCADE_STYLES) for (const setting of ARCADE_SETTINGS) for (const hero of ARCADE_HEROES) for (const twist of ARCADE_TWISTS) {
            const recipe = { genre: genre.id, style: style.id, setting: setting.id, hero: hero.id, twist: twist.id, extra: "" };
            expect(buildArcadeGamePrompt(recipe)).toBe(legacyPrompt(recipe));
            checked += 1;
        }
        expect(checked).toBe(ARCADE_GENRES.length * ARCADE_STYLES.length * ARCADE_SETTINGS.length * ARCADE_HEROES.length * ARCADE_TWISTS.length);
    });

    it("and with the surprise line, the player's idea (trimmed, capped) and unknown ids", () => {
        const ideas = ["", "   ", "  un gatto che vola  ", "x".repeat(900), "graffe {genre} e { touch: 1 }"];
        for (const twist of ARCADE_TWISTS) for (const extra of ideas) for (const surprise of [false, true]) {
            const recipe = { genre: "shmup", style: "neon-vector", setting: "underwater", hero: "mushroom", twist: twist.id, extra };
            expect(buildArcadeGamePrompt(recipe, { surprise })).toBe(legacyPrompt(recipe, { surprise }));
        }
        const unknown = { genre: "nope", style: "nope", setting: "nope", hero: "nope", twist: "nope", extra: "" };
        expect(buildArcadeGamePrompt(unknown)).toBe(legacyPrompt(unknown));
    });

    it("draws the same recipe from the same random sequence", () => {
        for (let seed = 1; seed <= 500; seed += 1) {
            expect(randomArcadeRecipe(seeded(seed))).toEqual(legacyRandom(seeded(seed)));
        }
    });
});
