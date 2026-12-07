import { describe, expect, it } from "vitest";
import { ACTION_KEY, DEFAULT_BINDINGS, detectBinding, diffActions, forwardedGameKey, readActions, type PadState } from "../gamepad";
import { parseArcadeGameMessage } from "../arcadeRuntime";
import { buildPreviewDoc } from "../../preview/buildPreviewDoc";
import { ARCADE_GENRES, ARCADE_SURPRISE_LINE, arcadeModelOptions, arcadeRunModel, buildArcadeGamePrompt, randomArcadeRecipe } from "../arcadeRecipe";
import { isNewGame, normaliseInitials, orderShelf, pushRecent, stepInitial, typeInitial } from "../shelf";

function pad(pressed: number[] = [], axes: number[] = [0, 0]): PadState {
    return { buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), value: pressed.includes(i) ? 1 : 0 })), axes };
}

describe("gamepad mapping", () => {
    it("reads d-pad, stick and face buttons through the standard mapping", () => {
        expect([...readActions(pad([12, 0]))].sort()).toEqual(["a", "up"]);
        expect([...readActions(pad([], [-0.9, 0.8]))].sort()).toEqual(["down", "left"]);
        expect(readActions(pad([], [0.3, -0.3])).size).toBe(0);
    });

    it("maps actions onto the keys of the playability contract; select stays with the shell", () => {
        expect(ACTION_KEY.a).toBe("Space");
        expect(ACTION_KEY.start).toBe("Enter");
        expect(ACTION_KEY.left).toBe("ArrowLeft");
        expect(ACTION_KEY.select).toBeNull();
    });

    it("reports press and release edges only", () => {
        const { pressed, released } = diffActions(new Set(["a", "up"]), new Set(["up", "start"]));
        expect(pressed).toEqual(["start"]);
        expect(released).toEqual(["a"]);
    });

    it("detects the input a player presses when remapping, and uses custom bindings", () => {
        expect(detectBinding(pad([5]), pad())).toEqual({ kind: "button", index: 5 });
        expect(detectBinding(pad([], [0, 0, 0.95]), pad([], [0, 0, 0]))).toEqual({ kind: "axis", index: 2, sign: 1 });
        expect(detectBinding(pad(), pad())).toBeNull();
        const custom = { ...DEFAULT_BINDINGS, a: [{ kind: "button" as const, index: 5 }] };
        expect(readActions(pad([5]), custom).has("a")).toBe(true);
        expect(readActions(pad([0]), custom).has("a")).toBe(false);
    });
});

describe("arcade runtime bridge", () => {
    it("loads the SDK once, before any game script, and always inside the shell", () => {
        const game = "<!doctype html><html><head><title>x</title><script>game()</script></head><body></body></html>";
        const { doc } = buildPreviewDoc(game, "", "", undefined, { forceModules: ["arcade"] });
        expect(doc.indexOf("data-andy-modules=\"core,arcade,kit-transport\"")).toBeGreaterThan(0);
        expect(doc.indexOf("data-andy-runtime=")).toBeLessThan(doc.indexOf("game()"));
        expect(doc.match(/data-andy-runtime=/g)).toHaveLength(1);
        expect(buildPreviewDoc(doc, "", "", undefined, { forceModules: ["arcade"] }).doc).toBe(doc);
        // Outside the shell a game that never names the SDK gets none, as before.
        expect(buildPreviewDoc(game, "", "").doc).not.toContain("data-andy-runtime");
        expect(buildPreviewDoc(game, "", "if (window.AndyArcade) AndyArcade.configure({})").doc).toContain("data-andy-modules=\"core,arcade,kit-transport\"");
    });

    it("accepts only well-formed game messages", () => {
        expect(parseArcadeGameMessage({ source: "andy-arcade", type: "score", score: 1200 })).toEqual({ source: "andy-arcade", type: "score", score: 1200 });
        expect(parseArcadeGameMessage({ source: "andy-arcade", type: "exit" })?.type).toBe("exit");
        for (const bad of [null, "x", { source: "other", type: "score", score: 1 }, { source: "andy-arcade", type: "score", score: -1 },
            { source: "andy-arcade", type: "score", score: 1.5 }, { source: "andy-arcade", type: "score", score: "9" }, { source: "andy-arcade", type: "eval" }]) {
            expect(parseArcadeGameMessage(bad)).toBeNull();
        }
    });
});

describe("arcade recipe", () => {
    it("builds a prompt that names a game, its mechanics and the controls", () => {
        const prompt = buildArcadeGamePrompt({ genre: "platformer", style: "pixel-8bit", setting: "neon-city", hero: "cat-astronaut", twist: "gravity-flip", extra: "" });
        for (const word of ["videogame", "platformer", "WASD", "levels", "score", "original"]) expect(prompt).toContain(word);
        expect(prompt.length).toBeGreaterThan(10);
    });

    it("draws a complete random recipe", () => {
        const recipe = randomArcadeRecipe(() => 0.99);
        expect(ARCADE_GENRES.map((g) => g.id)).toContain(recipe.genre);
        expect(buildArcadeGamePrompt(recipe)).toContain("videogame");
    });
});

describe("arcade shelf", () => {
    it("puts recently played games first, then the newest", () => {
        const games = [
            { id: "a", createdAt: "2026-11-01T00:00:00Z" },
            { id: "b", createdAt: "2026-11-20T00:00:00Z" },
            { id: "c", createdAt: "2026-11-10T00:00:00Z" },
            { id: "d", createdAt: "2026-11-25T00:00:00Z" },
        ];
        expect(orderShelf(games, ["c", "a"]).map((g) => g.id)).toEqual(["c", "a", "d", "b"]);
        expect(pushRecent(["x", "y", "z"], "y", 3)).toEqual(["y", "x", "z"]);
        expect(pushRecent(["x", "y", "z"], "w", 3)).toEqual(["w", "x", "y"]);
    });

    it("marks a game new for three days, until it is played", () => {
        const now = Date.parse("2026-11-27T12:00:00Z");
        expect(isNewGame({ id: "a", createdAt: "2026-11-26T00:00:00Z" }, [], now)).toBe(true);
        expect(isNewGame({ id: "a", createdAt: "2026-11-26T00:00:00Z" }, ["a"], now)).toBe(false);
        expect(isNewGame({ id: "a", createdAt: "2026-11-20T00:00:00Z" }, [], now)).toBe(false);
    });

    it("turns letter wheels with wrap-around and types into slots", () => {
        expect(stepInitial("AAA", 0, -1)).toBe("9AA");
        expect(stepInitial("AZA", 1, 1)).toBe("A0A");
        expect(stepInitial("ABC", 2, 36 * 3 + 1)).toBe("ABD");
        expect(typeInitial("AAA", 0, "m")).toEqual({ initials: "MAA", slot: 1 });
        expect(typeInitial("MAA", 2, "x")).toEqual({ initials: "MAX", slot: 2 });
        expect(typeInitial("MAX", 1, "!")).toEqual({ initials: "MAX", slot: 1 });
        expect(normaliseInitials("m-x")).toBe("MXA");
    });
});

describe("arcade genres", () => {
    it("give every genre a touch layout the SDK knows, and put it in the prompt", () => {
        for (const genre of ARCADE_GENRES) {
            expect(["dpad", "joystick", "swipe", "tap", "pointer", "none"]).toContain(genre.touch);
            const prompt = buildArcadeGamePrompt({ genre: genre.id, style: "pixel-8bit", setting: "neon-city", hero: "cat-astronaut", twist: "none", extra: "" });
            expect(prompt).toContain(`touch: "${genre.touch}"`);
            expect(prompt).toContain("do not draw touch controls yourself");
        }
    });
});

describe("arcade new game: surprise me and the model wheel", () => {
    const recipe = { genre: "platformer", style: "pixel-8bit", setting: "neon-city", hero: "cat-astronaut", twist: "none", extra: "" };

    it("asks for a signature idea only when the player rolled the dice", () => {
        expect(buildArcadeGamePrompt(recipe)).not.toContain(ARCADE_SURPRISE_LINE);
        expect(buildArcadeGamePrompt(recipe, { surprise: true })).toContain(ARCADE_SURPRISE_LINE);
    });

    const providers = [
        { provider: "openrouter", isActive: true, models: [
            { id: "google/gemini-x", isActive: true, isDefault: true, role: "dialogue", displayName: "Gemini X" },
            { id: "moonshot/kimi", isActive: true, isDefault: false, role: "dialogue" },
            { id: "old/model", isActive: false, isDefault: false, role: "dialogue" },
        ] },
        { provider: "off", isActive: false, models: [{ id: "a/b", isActive: true, isDefault: false, role: "dialogue" }] },
    ] as never;

    it("lists Automatico first naming the platform default, then the active models, default marked", () => {
        const options = arcadeModelOptions(providers, "openrouter");
        expect(options.map((option) => option.label)).toEqual(["Gemini X", "Gemini X", "kimi"]);
        expect(options[0]).toMatchObject({ ref: null, isDefault: true });
        expect(options[1]).toMatchObject({ ref: { provider: "openrouter", model: "google/gemini-x" }, isDefault: true });
        expect(options[2]!.isDefault).toBe(false);
    });

    it("starts the run on the chosen model, or on the default Automatico names", () => {
        expect(arcadeRunModel(null, providers, "openrouter")).toEqual({ provider: "openrouter", model: "google/gemini-x" });
        expect(arcadeRunModel({ provider: "openrouter", model: "moonshot/kimi" }, providers, "openrouter")).toEqual({ provider: "openrouter", model: "moonshot/kimi" });
    });
});

describe("forwardedGameKey (a key that reached the shell page instead of the game)", () => {
    it("hands over contract keys as they are", () => {
        expect(forwardedGameKey("Space", "a")).toBe("Space");
        expect(forwardedGameKey("ArrowUp", "up")).toBe("ArrowUp");
        expect(forwardedGameKey("Enter", "start")).toBe("Enter");
    });
    it("turns the shell's other keys into the contract key of their action", () => {
        expect(forwardedGameKey("KeyW", "up")).toBe(ACTION_KEY.up);
        expect(forwardedGameKey("KeyD", "right")).toBe(ACTION_KEY.right);
    });
    it("ignores keys the game does not read", () => {
        expect(forwardedGameKey("KeyQ", undefined)).toBeNull();
    });
});
