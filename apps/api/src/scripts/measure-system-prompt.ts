/**
 * Prints the composed system prompt size per preset, by layer (chars and ~tokens at 3.94 c/t).
 * Default pre-prompt, budget policy, filesystem template skills, output language "it", no project
 * context. Usage: npx tsx src/scripts/measure-system-prompt.ts [--json]
 */
import { composeSystemPromptWithLayers } from "../application/llm/systemPromptComposer";
import { buildPresetLayerFromPreset } from "../application/llm/systemPromptLayers";
import { buildOutputBudgetPolicy } from "../application/llm/llmMessageBuilder";
import { resolveFilesystemTemplateSkills } from "../application/llm/templateSkillsLayer";
import { DEFAULT_PRE_PROMPT } from "../application/use-cases/GetLlmPromptConfig";
import { PRESET_MAP } from "../domain/entities/ProjectPreset";

const CHARS_PER_TOKEN = 3.94;
const presets = [null, ...PRESET_MAP.keys()];
const rows: Array<Record<string, number | string>> = [];
for (const presetId of presets) {
    const preset = presetId ? PRESET_MAP.get(presetId) : undefined;
    const composed = composeSystemPromptWithLayers({
        presetId,
        presetLayer: buildPresetLayerFromPreset(preset),
        skillsLayer: resolveFilesystemTemplateSkills({ presetId })?.layer,
        prePromptTemplate: DEFAULT_PRE_PROMPT,
        outputBudgetPolicy: buildOutputBudgetPolicy(),
        outputLanguage: "it",
    });
    const row: Record<string, number | string> = { preset: presetId ?? "(none)" };
    for (const layer of composed.layers) if (layer.chars) row[layer.id] = layer.chars;
    row.total = composed.composed.length;
    row.tokens = Math.round(composed.composed.length / CHARS_PER_TOKEN);
    rows.push(row);
}
if (process.argv.includes("--json")) {
    console.log(JSON.stringify(rows));
} else {
    console.table(rows);
}
