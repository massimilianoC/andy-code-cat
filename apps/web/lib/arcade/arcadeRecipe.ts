/**
 * Arcade "new game" recipes (docs/specs/ARCADE_MODE_MVP.md §2): a handful of wheels a player can
 * turn with a gamepad, plus a dice roll, composed into one Vibe prompt. The prompt is plain text for
 * the existing pipeline: VibeClassify picks the game preset from the mechanics and controls it
 * names, and the preset's ARCADE PLAYABILITY block does the rest.
 *
 * The reels themselves (ARCADE_GENERATOR and its options) live in the shared contracts
 * (packages/contracts/src/arcadeGenerator.ts), so the API reads the same generator for kiosk guests.
 */

import {
    ARCADE_GAME_PRESET_IDS,
    ARCADE_GENERATOR,
    ARCADE_GENRES,
    ARCADE_HEROES,
    ARCADE_PROMPT_PREFIX,
    ARCADE_SETTINGS,
    ARCADE_STYLES,
    ARCADE_TWISTS,
    buildGeneratorPrompt,
    drawGeneratorSelection,
} from "@andy-code-cat/contracts";
import type { LlmProviderCatalogDto } from "@/lib/api/llm";
import { platformDefaultModel, type ModelRef } from "@/components/dashboard-v2/modelChoice";
import { guideCandidates } from "@/lib/projectGuide";

export {
    ARCADE_GAME_PRESET_IDS, ARCADE_GENERATOR, ARCADE_GENRES, ARCADE_HEROES, ARCADE_SETTINGS, ARCADE_STYLES, ARCADE_TWISTS,
};
export { ARCADE_PROMPT_PREFIX, ARCADE_SURPRISE_LINE, type ArcadeGenre, type ArcadeOption } from "@andy-code-cat/contracts";

export function isArcadeProject(project: { presetId?: string }): boolean {
    return Boolean(project.presetId && (ARCADE_GAME_PRESET_IDS as readonly string[]).includes(project.presetId));
}

/**
 * A creation run of the Arcade (KIOSK_MODE.md §11): one that carries the default kiosk's id, as
 * /arcade starts them since 2026.12.10, whatever its generator writes. A run of another kiosk is
 * not. A run without a kiosk (started before, or while the default kiosk is unknown or paused) is
 * recognised by the Arcade generator's opening line, the old rule. Workspace turns never are.
 */
export function isArcadeRun(run: { kind?: string; kioskId?: string; prompt: string }, defaultKioskId: string | null): boolean {
    if (run.kind === "turn") return false;
    if (run.kioskId && defaultKioskId) return run.kioskId === defaultKioskId;
    return run.prompt.startsWith(ARCADE_PROMPT_PREFIX);
}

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
 * started with the chosen model for the whole pipeline, exactly as the Vibe home does; with
 * Automatico it is started with none and the server pins the named default.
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

/**
 * The model a run (or a proposal) is sent with: the choice, or with Automatico none — the server
 * pins the default the wheel names (`pinAutomaticModel`), so the web never decides it (B5 audit P6).
 */
export function arcadeRunModel(choice: ModelRef | null): ModelRef | undefined {
    return choice ?? undefined;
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
 * and brand the game inherits. The guide candidates of the Project Hub (no guide of their own, no
 * leftover drafts), except the games themselves.
 */
export function arcadeGuideOptions<T extends { id: string; name: string; presetId?: string; parentProjectId?: string }>(projects: readonly T[]): T[] {
    return guideCandidates(projects).filter((project) => !isArcadeProject(project));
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
