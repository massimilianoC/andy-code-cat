import {
    buildGeneratorPrompt, drawGeneratorSelection, generatorOption, generatorPresetId, generatorProposalPrompt, GENERATOR_EXTRA_MAX_CHARS,
    type GeneratorConfig,
} from "@andy-code-cat/contracts";

/**
 * The pure part of the GeneratorComposer (docs/specs/KIOSK_MODE.md §12.7): what a selection means,
 * kept out of the component so Vibe, the kiosk and the Project Hub compose the same way.
 */

export type ComposerValues = Record<string, string>;

/** Every row on its locked option, else its first one. */
export function defaultComposerValues(config: GeneratorConfig): ComposerValues {
    return Object.fromEntries(config.wheels.map((wheel) => [wheel.key, generatorOption(wheel, undefined).id]));
}

/** Sorprendimi, first step: a new draw of every row that is not locked (no model). */
export function drawComposerValues(config: GeneratorConfig, random: () => number = Math.random): ComposerValues {
    return drawGeneratorSelection(config, random).values;
}

/**
 * Sorprendimi, second step: the request for Andy's short proposal (title and summary). The person's
 * own text, when there is one, is the seed the proposal improves; with none, the drawn features are
 * the whole request. The text is the contracts' generatorProposalPrompt, the one the API builds for
 * a kiosk guest too.
 */
export function composerProposalPrompt(config: GeneratorConfig, values: ComposerValues, seed: string, lang: string): string {
    return generatorProposalPrompt(config, values, seed, lang);
}

/** The proposal as the text of the brief field: title, then summary. */
export function proposalAsBrief(title: string, summary: string): string {
    return [title.trim(), summary.trim()].filter(Boolean).join("\n").slice(0, GENERATOR_EXTRA_MAX_CHARS);
}

/**
 * The run the composer starts: the generator's prompt with the brief as the person's idea, and the
 * preset its format row pins. The surprise line goes only when the dice were thrown and Andy did not
 * already write the brief (the same rule as the Arcade).
 */
export function composerRun(config: GeneratorConfig, values: ComposerValues, brief: string, options: { surprised: boolean; proposed: boolean }): { prompt: string; presetId?: string } {
    const selection = { values, extra: brief };
    const prompt = buildGeneratorPrompt(config, selection, { surprise: options.surprised && !options.proposed });
    const presetId = generatorPresetId(config, selection);
    return presetId ? { prompt, presetId } : { prompt };
}
