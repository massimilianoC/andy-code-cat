/**
 * Generators (docs/specs/KIOSK_MODE.md §9.2): the reels of a "new item" screen as data. A generator
 * is a few wheels a player turns with a gamepad, each with a handful of options, plus the template
 * lines that turn one drawn selection into a prompt for the ordinary Vibe pipeline. The Andy Arcade's
 * five reels are the first instance (`arcade-default`); a kiosk brings its own.
 *
 * The engine is pure and lives here so the web shell and the API compose the same prompt.
 *
 * Template lines: `{key}` is the prompt of the option drawn on wheel `key`; `{key.field}` is a field of
 * that option's `kindData` (an array is written as JSON); `{extra}` is the player's own idea. A line
 * whose placeholders are all empty is dropped, so an option with an empty prompt ("No twist") removes
 * its line. Text that is not a placeholder (`{ touch: … }`, with a space after the brace) stays as it is.
 */
import { z } from "zod";

export const GENERATOR_MAX_WHEELS = 8;
export const GENERATOR_MAX_OPTIONS = 24;
export const GENERATOR_EXTRA_MAX_CHARS = 600;

/** `{wheel}` or `{wheel.field}`; `{ touch: … }` (a space after the brace) is not one. */
const PLACEHOLDER = /\{([a-z][a-zA-Z0-9_-]*(?:\.[a-zA-Z][a-zA-Z0-9_]*)?)\}/g;

const localizedLabel = z.object({ it: z.string().min(1).max(60), en: z.string().min(1).max(60) });
const localizedText = z.object({ it: z.string().min(1).max(160), en: z.string().min(1).max(160) });
/** One emoji (or a short symbol) shown beside a label: data, never sent to the model. */
const icon = z.string().min(1).max(16);
const key = z.string().regex(/^[a-z][a-zA-Z0-9_-]{0,31}$/);

export const generatorOptionSchema = z.object({
    id: key,
    label: localizedLabel,
    icon: icon.optional(),
    /** Wording sent to the model; empty drops the lines that use it. */
    prompt: z.string().max(600),
    /** Format wheels: the preset the run is pinned to instead of classified. */
    presetId: z.string().max(60).optional(),
    /** Style wheels: moodboard tags (data, not text). */
    styleTags: z.record(z.string().max(40), z.string().max(120)).optional(),
    /** Option ids, on any wheel, this one is never drawn with. */
    incompatibleWith: z.array(key).max(24).optional(),
    /** Fields of one kind of generator only (the Arcade: touch layout, buttons, orientation). */
    kindData: z.record(z.string().max(40), z.union([z.string().max(200), z.array(z.string().max(40)).max(8)])).optional(),
});
export type GeneratorOption = z.infer<typeof generatorOptionSchema>;

export const generatorWheelSchema = z.object({
    key,
    label: localizedLabel,
    icon: icon.optional(),
    /** format: picks the preset; content: writes prompt lines; style: writes style tags (and lines). */
    role: z.enum(["format", "content", "style"]),
    /** Locked by the guidelines (a brand's palette): never drawn, the player cannot turn it. */
    locked: z.string().optional(),
    options: z.array(generatorOptionSchema).min(1).max(GENERATOR_MAX_OPTIONS),
});
export type GeneratorWheel = z.infer<typeof generatorWheelSchema>;

export const generatorConfigSchema = z.object({
    id: key,
    version: z.literal(1),
    kind: z.enum(["arcade", "slides", "site", "other"]),
    icon: icon.optional(),
    /**
     * The words of the GeneratorComposer (KIOSK_MODE.md §12.7), so one component reads "gioco",
     * "sito" or "presentazione": its title, the brief's placeholder, the heading of the features and
     * the button. UI text only, never sent to the model.
     */
    copy: z.object({
        title: localizedText,
        briefPlaceholder: localizedText,
        featuresTitle: localizedText,
        cta: localizedText,
    }).optional(),
    wheels: z.array(generatorWheelSchema).min(1).max(GENERATOR_MAX_WHEELS),
    template: z.object({
        lines: z.array(z.string().max(1200)).min(1).max(24),
        /** Appended when the player asks to be surprised (the dice). */
        surpriseLine: z.string().max(600),
    }),
}).superRefine((config, ctx) => {
    const wheelKeys = new Set<string>();
    for (const wheel of config.wheels) {
        if (wheelKeys.has(wheel.key)) ctx.addIssue({ code: "custom", message: `duplicate wheel ${wheel.key}` });
        wheelKeys.add(wheel.key);
        const ids = new Set(wheel.options.map((option) => option.id));
        if (ids.size !== wheel.options.length) ctx.addIssue({ code: "custom", message: `duplicate option on wheel ${wheel.key}` });
        if (wheel.locked && !ids.has(wheel.locked)) ctx.addIssue({ code: "custom", message: `wheel ${wheel.key} is locked to an unknown option` });
    }
    if (config.wheels.filter((wheel) => wheel.role === "format").length > 1) {
        ctx.addIssue({ code: "custom", message: "at most one format wheel" });
    }
    for (const line of config.template.lines) {
        for (const match of line.matchAll(PLACEHOLDER)) {
            const name = match[1]!.split(".")[0]!;
            if (name !== "extra" && !wheelKeys.has(name)) ctx.addIssue({ code: "custom", message: `template uses unknown wheel ${name}` });
        }
    }
});
export type GeneratorConfig = z.infer<typeof generatorConfigSchema>;

/** One drawn or chosen option id per wheel key, plus the player's own idea. */
export interface GeneratorSelection {
    values: Record<string, string>;
    extra: string;
}

/** The option of `wheel` named by `id`: the locked one, else the named one, else the first. */
export function generatorOption(wheel: GeneratorWheel, id: string | undefined): GeneratorOption {
    const wanted = wheel.locked ?? id;
    return wheel.options.find((option) => option.id === wanted) ?? wheel.options[0]!;
}

/**
 * Draws one option per wheel, in wheel order, one `random()` call per unlocked wheel. Options
 * incompatible with an earlier pick (either side may declare it) are left out of the draw; if
 * none is left the wheel falls back to its whole list. `fixed` keeps the player's own choices.
 */
export function drawGeneratorSelection(
    config: GeneratorConfig,
    random: () => number = Math.random,
    fixed: Record<string, string> = {},
): GeneratorSelection {
    const values: Record<string, string> = {};
    const picked: GeneratorOption[] = [];
    for (const wheel of config.wheels) {
        let option: GeneratorOption;
        if (wheel.locked || fixed[wheel.key]) {
            option = generatorOption(wheel, fixed[wheel.key]);
        } else {
            const compatible = wheel.options.filter((candidate) => picked.every((other) =>
                !(candidate.incompatibleWith ?? []).includes(other.id) && !(other.incompatibleWith ?? []).includes(candidate.id)));
            const pool = compatible.length > 0 ? compatible : wheel.options;
            option = pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))]!;
        }
        values[wheel.key] = option.id;
        picked.push(option);
    }
    return { values, extra: "" };
}

/** The prompt of one selection: the template lines with their placeholders filled, empty lines dropped. */
export function buildGeneratorPrompt(config: GeneratorConfig, selection: GeneratorSelection, options: { surprise?: boolean } = {}): string {
    const chosen = new Map(config.wheels.map((wheel) => [wheel.key, generatorOption(wheel, selection.values[wheel.key])]));
    const extra = selection.extra.trim().slice(0, GENERATOR_EXTRA_MAX_CHARS);
    const resolve = (name: string): string => {
        if (name === "extra") return extra;
        const [wheelKey, field] = name.split(".");
        const option = chosen.get(wheelKey!);
        if (!option) return "";
        if (!field) return option.prompt;
        const value = option.kindData?.[field];
        return Array.isArray(value) ? JSON.stringify(value) : value ?? "";
    };
    const lines = config.template.lines.map((line) => {
        const names = [...line.matchAll(PLACEHOLDER)].map((match) => match[1]!);
        if (names.length > 0 && names.every((name) => !resolve(name))) return "";
        return line.replace(PLACEHOLDER, (_, name: string) => resolve(name));
    });
    if (options.surprise) lines.push(config.template.surpriseLine);
    return lines.filter(Boolean).join("\n");
}

/** The preset a selection pins (its format wheel's option), if the generator has one. */
export function generatorPresetId(config: GeneratorConfig, selection: GeneratorSelection): string | undefined {
    const format = config.wheels.find((wheel) => wheel.role === "format");
    return format ? generatorOption(format, selection.values[format.key]).presetId : undefined;
}

/**
 * The run a composer starts (KIOSK_MODE.md §12.7): the generator's prompt with the brief as the
 * person's idea, and the preset its format row pins. The surprise line goes only when the dice were
 * thrown and Andy did not already write the brief (the same rule as the Arcade). One implementation
 * for the GeneratorComposer, the Arcade and the API, which builds a kiosk guest's run with it.
 */
export function generatorRun(
    config: GeneratorConfig,
    values: Record<string, string>,
    brief: string,
    options: { surprised: boolean; proposed: boolean },
): { prompt: string; presetId?: string } {
    const selection = { values, extra: brief };
    const prompt = buildGeneratorPrompt(config, selection, { surprise: options.surprised && !options.proposed });
    const presetId = generatorPresetId(config, selection);
    return presetId ? { prompt, presetId } : { prompt };
}

/**
 * The keys of `values` that name no wheel of the generator, or name an option the wheel does not
 * have. A missing wheel is not listed: it reads as its default (generatorOption).
 */
export function generatorUnknownValues(config: GeneratorConfig, values: Record<string, string>): string[] {
    const wheels = new Map(config.wheels.map((wheel) => [wheel.key, wheel]));
    return Object.entries(values)
        .filter(([key, id]) => !wheels.get(key)?.options.some((option) => option.id === id))
        .map(([key]) => key);
}

/** Every preset the format wheel can pin (KIOSK_MODE.md §12.7: the templates a kiosk may use). */
export function generatorPresetIds(config: GeneratorConfig): string[] {
    const format = config.wheels.find((wheel) => wheel.role === "format");
    return format ? [...new Set(format.options.flatMap((option) => (option.presetId ? [option.presetId] : [])))] : [];
}

const PROPOSAL_LANGUAGES: Record<string, string> = { it: "Italian", en: "English" };

/**
 * Sorprendimi, second step (KIOSK_MODE.md §12.7): the request for Andy's short proposal (title and
 * summary) of one drawn selection. The person's own text, when there is one, is the seed the
 * proposal improves; with none, the drawn features are the whole request. One text for every place
 * that asks (the GeneratorComposer, the Arcade, a kiosk guest), so it is built here.
 */
export function generatorProposalPrompt(config: GeneratorConfig, values: Record<string, string>, seed: string, lang: string): string {
    const lines = [buildGeneratorPrompt(config, { values, extra: seed }, { surprise: true })];
    if (seed.trim()) lines.push("Keep the person's own idea at the centre and improve it with the features above.");
    lines.push(`Write the title and the summary in ${PROPOSAL_LANGUAGES[lang] ?? "English"}.`);
    return lines.join("\n");
}

/** Style tags of a selection, merged in wheel order (a later wheel wins on the same tag). */
export function generatorStyleTags(config: GeneratorConfig, selection: GeneratorSelection): Record<string, string> {
    const tags: Record<string, string> = {};
    for (const wheel of config.wheels) {
        if (wheel.role !== "style") continue;
        Object.assign(tags, generatorOption(wheel, selection.values[wheel.key]).styleTags ?? {});
    }
    return tags;
}
