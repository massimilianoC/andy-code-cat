/**
 * Arcade "new game" recipes (docs/specs/ARCADE_MODE_MVP.md §2): a handful of wheels a player can
 * turn with a gamepad, plus a dice roll, composed into one Vibe prompt. The prompt is plain text for
 * the existing pipeline: VibeClassify picks the game preset from the mechanics and controls it
 * names, and the preset's ARCADE PLAYABILITY block does the rest.
 */

import {
    ARCADE_GAME_PRESET_IDS,
    buildGeneratorPrompt,
    drawGeneratorSelection,
    generatorConfigSchema,
    type ArcadeTouchButton,
    type ArcadeTouchLayout,
    type GeneratorConfig,
    type GeneratorOption,
} from "@andy-code-cat/contracts";
import type { LlmProviderCatalogDto } from "@/lib/api/llm";
import { platformDefaultModel, type ModelRef } from "@/components/dashboard-v2/modelChoice";
import { guideCandidates } from "@/lib/projectGuide";

export { ARCADE_GAME_PRESET_IDS };

export interface ArcadeOption {
    id: string;
    en: string;
    it: string;
    /** Wording sent to the model. */
    prompt: string;
}

/** A genre also fixes how it plays on a phone: the SDK layout and the face buttons it shows. */
export interface ArcadeGenre extends ArcadeOption {
    touch: ArcadeTouchLayout;
    buttons: ArcadeTouchButton[];
}

export function isArcadeProject(project: { presetId?: string }): boolean {
    return Boolean(project.presetId && (ARCADE_GAME_PRESET_IDS as readonly string[]).includes(project.presetId));
}

export const ARCADE_GENRES: ArcadeGenre[] = [
    { id: "platformer", en: "Platformer", it: "Platform", prompt: "a side-scrolling platformer: run, jump between platforms, avoid enemies and pits, collect items", touch: "dpad", buttons: ["a", "b"] },
    { id: "shmup", en: "Space shooter", it: "Sparatutto spaziale", prompt: "a vertical shoot 'em up: fly, dodge bullets, shoot waves of enemies, a boss at the end of each level", touch: "joystick", buttons: ["a", "b"] },
    { id: "maze", en: "Maze chase", it: "Labirinto", prompt: "a maze chase: collect every dot in the maze while enemies hunt you, power-ups turn the tables for a few seconds", touch: "dpad", buttons: [] },
    { id: "blocks", en: "Falling blocks", it: "Blocchi che cadono", prompt: "a falling-block puzzle: rotate and place pieces, clear full lines, speed rises with each level", touch: "swipe", buttons: [] },
    { id: "runner", en: "Endless runner", it: "Corsa infinita", prompt: "an endless runner: the hero runs on its own, jump and slide over obstacles, distance and coins make the score", touch: "swipe", buttons: [] },
    { id: "breakout", en: "Brick breaker", it: "Spacca mattoni", prompt: "a brick breaker: move a paddle, bounce the ball, break every brick, catch power-ups", touch: "dpad", buttons: ["a"] },
    { id: "racer", en: "Top-down racer", it: "Corse dall'alto", prompt: "a top-down racer: steer around a track, overtake rivals, finish laps before the timer runs out", touch: "joystick", buttons: ["a"] },
    { id: "arena", en: "Arena survival", it: "Sopravvivenza in arena", prompt: "an arena survival game: move around a closed arena, attack waves of enemies, survive as long as possible", touch: "joystick", buttons: ["a", "b"] },
    { id: "snake", en: "Snake", it: "Serpente", prompt: "a snake game on a grid: steer the growing snake to food, never bite yourself or the walls, speed rises with length", touch: "swipe", buttons: [] },
    { id: "flapper", en: "One-button flyer", it: "Volo a un tasto", prompt: "a one-button flyer: Space flaps upward against gravity through gaps in endless obstacles generated from a seed", touch: "tap", buttons: [] },
    { id: "survivor", en: "Survivor", it: "Sopravvissuto", prompt: "a survivor-like: the hero moves and weapons fire automatically at the nearest enemy, collect XP gems and pick one of three upgrades at each level-up (the game pauses while choosing)", touch: "joystick", buttons: ["a"] },
    { id: "towers", en: "Tower defense", it: "Difesa a torri", prompt: "a tower defense: enemies walk a fixed path in waves, move a grid cursor and place or upgrade three tower types with the gold you earn", touch: "dpad", buttons: ["a", "b"] },
    { id: "minigolf", en: "Minigolf", it: "Minigolf", prompt: "a minigolf course of 9 holes: aim with left/right, hold Space to charge the shot power, fewer strokes give a higher integer score", touch: "dpad", buttons: ["a"] },
];

export const ARCADE_STYLES: ArcadeOption[] = [
    { id: "pixel-8bit", en: "8-bit pixel", it: "Pixel 8-bit", prompt: "8-bit pixel art drawn on a low-resolution canvas scaled up with image-rendering: pixelated, a small retro palette, chiptune-style beeps with the Web Audio API" },
    { id: "pixel-16bit", en: "16-bit pixel", it: "Pixel 16-bit", prompt: "16-bit pixel art with parallax backgrounds and a richer palette" },
    { id: "neon-vector", en: "Neon vector", it: "Vettoriale neon", prompt: "glowing neon vector lines on a black background, like an old vector arcade cabinet" },
    { id: "handheld", en: "Handheld green", it: "Portatile verde", prompt: "a four-shade green monochrome palette, like an old handheld console" },
    { id: "lowpoly-3d", en: "Low-poly 3D", it: "3D low-poly", prompt: "simple low-poly 3D with three.js and a fixed or follow camera" },
    { id: "crt-arcade", en: "CRT arcade", it: "Cabinato CRT", prompt: "a glowing CRT arcade look: bright sprites drawn with canvas shapes, a CSS scanline overlay and a soft vignette" },
    { id: "paper-cut", en: "Paper cut-out", it: "Carta ritagliata", prompt: "layered paper cut-out shapes with soft drop shadows and a warm paper palette" },
    { id: "pastel-cozy", en: "Pastel cozy", it: "Pastello cozy", prompt: "flat pastel vector shapes, rounded corners and a calm, cozy palette" },
];

export const ARCADE_SETTINGS: ArcadeOption[] = [
    { id: "neon-city", en: "Neon city", it: "Città al neon", prompt: "a rainy neon city at night" },
    { id: "space-station", en: "Space station", it: "Stazione spaziale", prompt: "an abandoned space station" },
    { id: "haunted-castle", en: "Haunted castle", it: "Castello stregato", prompt: "a haunted castle full of friendly-looking ghosts" },
    { id: "underwater", en: "Underwater", it: "Sott'acqua", prompt: "a coral reef deep underwater" },
    { id: "jungle-temple", en: "Jungle temple", it: "Tempio nella giungla", prompt: "a lost temple in the jungle" },
    { id: "candy-land", en: "Candy land", it: "Mondo di caramelle", prompt: "a land made of sweets and candy" },
    { id: "clockwork-city", en: "Clockwork city", it: "Città a orologeria", prompt: "a city of gears and brass towers" },
    { id: "cloud-kingdom", en: "Cloud kingdom", it: "Regno delle nuvole", prompt: "floating islands in a sky of clouds" },
];

export const ARCADE_HEROES: ArcadeOption[] = [
    { id: "cat-astronaut", en: "Cat astronaut", it: "Gatto astronauta", prompt: "a cat astronaut" },
    { id: "robot-chef", en: "Robot chef", it: "Robot cuoco", prompt: "a small robot chef" },
    { id: "tiny-dragon", en: "Tiny dragon", it: "Draghetto", prompt: "a tiny dragon who cannot fly yet" },
    { id: "skater-ghost", en: "Skater ghost", it: "Fantasma skater", prompt: "a ghost on a skateboard" },
    { id: "snail-knight", en: "Snail knight", it: "Lumaca cavaliere", prompt: "a brave snail in armour" },
    { id: "paper-plane", en: "Paper plane", it: "Aereo di carta", prompt: "a brave paper plane" },
    { id: "mushroom", en: "Tiny mushroom", it: "Funghetto", prompt: "a tiny walking mushroom" },
];

export const ARCADE_TWISTS: ArcadeOption[] = [
    { id: "none", en: "No twist", it: "Nessun twist", prompt: "" },
    { id: "gravity-flip", en: "Gravity flips", it: "Gravità invertita", prompt: "gravity flips upside down at every new level" },
    { id: "time-still", en: "Time moves when you move", it: "Il tempo scorre se ti muovi", prompt: "enemies and bullets move only while the hero moves" },
    { id: "one-button", en: "One-button controls", it: "Un solo pulsante", prompt: "the whole game is played with the primary action button only" },
    { id: "shrinking", en: "Shrinking world", it: "Mondo che si restringe", prompt: "the playfield shrinks a little every few seconds" },
    { id: "daily-seed", en: "Daily challenge", it: "Sfida del giorno", prompt: "every level is generated from a seed made from today's date, so all players face the same layout today" },
    { id: "fog", en: "Fog of war", it: "Nebbia", prompt: "the hero sees only a circle of light around them" },
    { id: "rising-lava", en: "Rising lava", it: "Lava che sale", prompt: "a deadly boundary slowly chases the hero, so standing still is never safe" },
    { id: "mutators", en: "Random mutators", it: "Mutatori casuali", prompt: "every 15 seconds a random mutator switches on for a while (low gravity, double speed, giant enemies, mirrored controls), announced on screen" },
];

/** Every Arcade prompt starts with this line: the shell recognises its own runs by it. */
export const ARCADE_PROMPT_PREFIX = "Create an original, complete browser videogame for the Andy Arcade console:";

export interface ArcadeRecipe {
    genre: string;
    style: string;
    setting: string;
    hero: string;
    twist: string;
    extra: string;
}

export const ARCADE_WHEELS = [
    { key: "genre", options: ARCADE_GENRES },
    { key: "style", options: ARCADE_STYLES },
    { key: "setting", options: ARCADE_SETTINGS },
    { key: "hero", options: ARCADE_HEROES },
    { key: "twist", options: ARCADE_TWISTS },
] as const;

/**
 * "Surprise me": the wheels are drawn at random here, deterministically from `random`; the creative
 * part is left to the steps every Vibe run already has (the brief drafted by the prefill invents the
 * title, the hero's name and the story). No extra model call: one line asks for a signature idea.
 */
export const ARCADE_SURPRISE_LINE = "The player rolled the dice and wants to be surprised: add one signature mechanic of your own that fits the genre and the twist, give the game a title with personality, and write a two-sentence story for its start screen.";

const asGeneratorOption = (option: ArcadeOption): GeneratorOption => ({ id: option.id, label: { it: option.it, en: option.en }, prompt: option.prompt });

/**
 * The Arcade's reels as a generator (docs/specs/KIOSK_MODE.md §9.2), the first instance of the
 * kiosk engine: same wheels, same order, same prompt as before, byte for byte (golden test in
 * arcade.test.ts). The genre is the format wheel; its touch layout travels as kindData.
 */
export const ARCADE_GENERATOR: GeneratorConfig = generatorConfigSchema.parse({
    id: "arcade-default",
    version: 1,
    kind: "arcade",
    wheels: [
        {
            key: "genre", label: { it: "Genere", en: "Genre" }, role: "format",
            options: ARCADE_GENRES.map((genre) => ({
                ...asGeneratorOption(genre),
                kindData: { touch: genre.touch, buttons: genre.buttons, orientation: genre.touch === "swipe" || genre.touch === "tap" ? "portrait" : "landscape" },
            })),
        },
        { key: "style", label: { it: "Stile", en: "Style" }, role: "style", options: ARCADE_STYLES.map(asGeneratorOption) },
        { key: "setting", label: { it: "Mondo", en: "World" }, role: "content", options: ARCADE_SETTINGS.map(asGeneratorOption) },
        { key: "hero", label: { it: "Eroe", en: "Hero" }, role: "content", options: ARCADE_HEROES.map(asGeneratorOption) },
        { key: "twist", label: { it: "Twist", en: "Twist" }, role: "content", options: ARCADE_TWISTS.map(asGeneratorOption) },
    ],
    template: {
        lines: [
            `${ARCADE_PROMPT_PREFIX} {genre}.`,
            "Visual style: {style}.",
            "Setting: {setting}. Main character: {hero}, with an original name you invent.",
            "Twist: {twist}.",
            "Player's own idea: {extra}",
            "Gameplay: a start screen with the title and a controls legend, at least three levels of rising difficulty, score and lives in the HUD, game over with an instant restart.",
            "Controls: WASD or arrow keys to move, Space for the main action, Shift for the second action, Enter or Space to start, P to pause.",
            'Touch: call AndyArcade.configure({ touch: "{genre.touch}", buttons: {genre.buttons}, orientation: "{genre.orientation}" }) as the ARCADE SDK rules say; do not draw touch controls yourself.',
            "Everything must be original: if the idea recalls an existing game, keep only the mechanics and invent the title, characters and art.",
        ],
        surpriseLine: ARCADE_SURPRISE_LINE,
    },
});

export function randomArcadeRecipe(random: () => number = Math.random): ArcadeRecipe {
    const { values } = drawGeneratorSelection(ARCADE_GENERATOR, random);
    return { genre: values.genre!, style: values.style!, setting: values.setting!, hero: values.hero!, twist: values.twist!, extra: "" };
}

export function buildArcadeGamePrompt(recipe: ArcadeRecipe, options: { surprise?: boolean } = {}): string {
    const { extra, ...values } = recipe;
    return buildGeneratorPrompt(ARCADE_GENERATOR, { values, extra }, options);
}

/**
 * The model wheel of the new-game screen: "Automatico" first (the platform default, named, the
 * same one the Vibe home shows), then every active model of every active provider. The run is
 * started with the chosen model for the whole pipeline, exactly as the Vibe home does.
 */
export interface ArcadeModelOption {
    /** null = Automatico (the platform default). */
    ref: ModelRef | null;
    label: string;
    isDefault: boolean;
}

export function arcadeModelOptions(providers: readonly LlmProviderCatalogDto[], activeProvider?: string): ArcadeModelOption[] {
    const fallback = platformDefaultModel(providers, activeProvider);
    const name = (ref: ModelRef) => {
        const model = providers.find((p) => p.provider === ref.provider)?.models.find((m) => m.id === ref.model);
        return model?.displayName || (ref.model.includes("/") ? ref.model.slice(ref.model.lastIndexOf("/") + 1) : ref.model);
    };
    const options: ArcadeModelOption[] = [{ ref: null, label: fallback ? name(fallback) : "", isDefault: true }];
    for (const provider of providers) {
        if (!provider.isActive) continue;
        for (const model of provider.models) {
            if (!model.isActive) continue;
            const ref = { provider: provider.provider, model: model.id };
            options.push({ ref, label: name(ref), isDefault: Boolean(fallback && fallback.provider === ref.provider && fallback.model === ref.model) });
        }
    }
    return options;
}

/** The model a run starts with: the choice, or with Automatico the default the wheel names. */
export function arcadeRunModel(choice: ModelRef | null, providers: readonly LlmProviderCatalogDto[], activeProvider?: string): ModelRef | undefined {
    return choice ?? platformDefaultModel(providers, activeProvider) ?? undefined;
}

export const ARCADE_MODEL_KEY = "andy-arcade-model";

export function loadArcadeModel(): ModelRef | null {
    try {
        const parsed = JSON.parse(localStorage.getItem(ARCADE_MODEL_KEY) ?? "null") as Partial<ModelRef> | null;
        return parsed && typeof parsed.provider === "string" && typeof parsed.model === "string" ? { provider: parsed.provider, model: parsed.model } : null;
    } catch {
        return null;
    }
}

export function saveArcadeModel(ref: ModelRef | null): void {
    try {
        if (ref) localStorage.setItem(ARCADE_MODEL_KEY, JSON.stringify(ref));
        else localStorage.removeItem(ARCADE_MODEL_KEY);
    } catch {
        // storage unavailable: the choice lasts for this visit
    }
}

/**
 * "Linee guida" of a new game (docs/specs/KIOSK_MODE.md §9.1): a guide project whose brief, style
 * and brand the game inherits. Any live project of the owner without a guide of its own (the server
 * refuses a guide that has one), except the games themselves.
 */
/** Drafts a Vibe or Sorprendimi request left behind ("Vibe draft — …"): never a guide worth offering. */
const VIBE_DRAFT_NAME = /^Vibe draft — /;

export function arcadeGuideOptions<T extends { id: string; name: string; presetId?: string; parentProjectId?: string }>(projects: readonly T[]): T[] {
    return guideCandidates(projects).filter((project) => !isArcadeProject(project) && !VIBE_DRAFT_NAME.test(project.name));
}

export const ARCADE_GUIDE_KEY = "andy-arcade-guide";

export function loadArcadeGuide(): string | null {
    try {
        const stored = localStorage.getItem(ARCADE_GUIDE_KEY);
        return stored && /^[a-f0-9]{24}$/.test(stored) ? stored : null;
    } catch {
        return null;
    }
}

export function saveArcadeGuide(projectId: string | null): void {
    try {
        if (projectId) localStorage.setItem(ARCADE_GUIDE_KEY, projectId);
        else localStorage.removeItem(ARCADE_GUIDE_KEY);
    } catch {
        // storage unavailable: the choice lasts for this visit
    }
}
