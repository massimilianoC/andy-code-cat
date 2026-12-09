import { generatorConfigSchema, KIOSK_MAX_REELS_ON, type GeneratorConfig } from "@andy-code-cat/contracts";

/**
 * The kiosk's reel editor (docs/specs/KIOSK_MODE.md §12.7): a kiosk keeps a COPY of a library
 * generator, with some reels and options switched off. The copy is always recomposed from the
 * original, so switching something back on restores exactly what the library has.
 *
 * - A reel off is not in the copy: it is never drawn and never reaches the prompt. Its template
 *   text goes with it: the sentences of a template line that name it are dropped, the rest of the
 *   line stays (Arcade's "Setting: {setting}. Main character: {hero}…" keeps the hero).
 * - The format reel (the kind of project, and the templates Vibe may use) cannot be switched off.
 * - At most KIOSK_MAX_REELS_ON reels on; at least one option on per reel; a reel's locked option
 *   (the guide's brand) stays on.
 */

/** `{wheel}` or `{wheel.field}`, as the engine reads them (packages/contracts/src/generator.ts). */
const PLACEHOLDER = /\{([a-z][a-zA-Z0-9_-]*)(?:\.[a-zA-Z][a-zA-Z0-9_]*)?\}/g;

/** What is on: for each reel that is on, the ids of its options that are on. */
export type ReelSelection = Record<string, string[]>;

/** The selection a copy represents against its original (only keys and ids the original knows). */
export function reelSelectionOf(copy: GeneratorConfig, original: GeneratorConfig): ReelSelection {
    const selection: ReelSelection = {};
    for (const wheel of original.wheels) {
        const own = copy.wheels.find((candidate) => candidate.key === wheel.key);
        if (!own) continue;
        const ids = new Set(own.options.map((option) => option.id));
        const on = wheel.options.filter((option) => ids.has(option.id)).map((option) => option.id);
        if (on.length > 0) selection[wheel.key] = on;
    }
    return selection;
}

function usesAny(text: string, off: ReadonlySet<string>): boolean {
    return [...text.matchAll(PLACEHOLDER)].some((match) => off.has(match[1]!));
}

/** A template line without the sentences that name a reel that is off; "" when nothing is left. */
export function pruneTemplateLine(line: string, off: ReadonlySet<string>): string {
    if (!usesAny(line, off)) return line;
    return line.split(/(?<=[.!?])\s+/).filter((sentence) => !usesAny(sentence, off)).join(" ").trim();
}

/** The copy for a selection, rebuilt from the original; null when the result would not be valid. */
export function composeReelCopy(original: GeneratorConfig, selection: ReelSelection): GeneratorConfig | null {
    const wheels = original.wheels
        .filter((wheel) => (selection[wheel.key]?.length ?? 0) > 0)
        .map((wheel) => ({ ...wheel, options: wheel.options.filter((option) => selection[wheel.key]!.includes(option.id)) }));
    const off = new Set(original.wheels.filter((wheel) => !wheels.some((on) => on.key === wheel.key)).map((wheel) => wheel.key));
    const lines = original.template.lines.map((line) => pruneTemplateLine(line, off)).filter(Boolean);
    if (wheels.length === 0 || wheels.length > KIOSK_MAX_REELS_ON || lines.length === 0) return null;
    const parsed = generatorConfigSchema.safeParse({ ...original, wheels, template: { ...original.template, lines } });
    return parsed.success ? parsed.data : null;
}

/** A fresh copy of a library generator: every reel on, up to KIOSK_MAX_REELS_ON. */
export function libraryCopy(original: GeneratorConfig): GeneratorConfig {
    const selection: ReelSelection = {};
    for (const wheel of original.wheels.slice(0, KIOSK_MAX_REELS_ON)) selection[wheel.key] = wheel.options.map((option) => option.id);
    const copy = composeReelCopy(original, selection);
    if (!copy) throw new Error(`Generator ${original.id} has no valid kiosk copy`);
    return copy;
}

/** Why a reel or an option cannot change, or null when it can. */
export type ReelRefusal = "format" | "maxReels" | "lastReel" | "lastOption" | "locked" | "reelOff" | "invalid";

export type ReelEdit = { copy: GeneratorConfig } | { refused: ReelRefusal };

/** Switches a reel on (all its options) or off. */
export function setReelOn(copy: GeneratorConfig, original: GeneratorConfig, key: string, on: boolean): ReelEdit {
    const wheel = original.wheels.find((candidate) => candidate.key === key);
    if (!wheel) return { refused: "invalid" };
    const selection = reelSelectionOf(copy, original);
    if (on) {
        if (!selection[key] && Object.keys(selection).length >= KIOSK_MAX_REELS_ON) return { refused: "maxReels" };
        selection[key] = wheel.options.map((option) => option.id);
    } else {
        if (wheel.role === "format") return { refused: "format" };
        if (Object.keys(selection).length <= 1) return { refused: "lastReel" };
        delete selection[key];
    }
    const next = composeReelCopy(original, selection);
    return next ? { copy: next } : { refused: "invalid" };
}

/** Switches one option of a reel that is on. */
export function setOptionOn(copy: GeneratorConfig, original: GeneratorConfig, key: string, optionId: string, on: boolean): ReelEdit {
    const wheel = original.wheels.find((candidate) => candidate.key === key);
    if (!wheel || !wheel.options.some((option) => option.id === optionId)) return { refused: "invalid" };
    const selection = reelSelectionOf(copy, original);
    const current = selection[key];
    if (!current) return { refused: "reelOff" };
    if (on) {
        selection[key] = wheel.options.map((option) => option.id).filter((id) => id === optionId || current.includes(id));
    } else {
        if (wheel.locked === optionId) return { refused: "locked" };
        if (current.length <= 1) return { refused: "lastOption" };
        selection[key] = current.filter((id) => id !== optionId);
    }
    const next = composeReelCopy(original, selection);
    return next ? { copy: next } : { refused: "invalid" };
}

/** The copy is the library's own (every reel and option on, up to the limit). */
export function isLibraryCopy(copy: GeneratorConfig, original: GeneratorConfig): boolean {
    if (copy.id !== original.id || copy.wheels.length !== Math.min(original.wheels.length, KIOSK_MAX_REELS_ON)) return false;
    const selection = reelSelectionOf(copy, original);
    return original.wheels.slice(0, KIOSK_MAX_REELS_ON).every((wheel) => selection[wheel.key]?.length === wheel.options.length);
}
