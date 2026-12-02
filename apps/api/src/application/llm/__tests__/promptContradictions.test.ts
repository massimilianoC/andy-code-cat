/**
 * The instructions a generation receives must not contradict each other (slice P0 of the
 * SDK plan review, retired). For every preset, the always-on layers (A, E), the
 * preset module and its template skills are read together; none may carry a sentence that an
 * other layer forbids. Each banned phrase names the rule that replaced it.
 */
import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

process.env.MONGODB_URI ??= "mongodb://localhost:27017/test";
process.env.JWT_ACCESS_SECRET ??= "test-access-secret";
process.env.JWT_REFRESH_SECRET ??= "test-refresh-secret";

const SKILLS_ROOT = path.resolve(__dirname, "../../../../../../docs/skills/template-skills");

const BANNED: Array<{ phrase: RegExp; because: string }> = [
    { phrase: /on-screen control(s| surface)/i, because: "touch controls come from AndyArcade.configure (only 'never draw on-screen controls' is allowed)" },
    { phrase: /(best|score|progress)[^.]{0,40}(kept|stored|saved) in localStorage/i, because: "never use localStorage; saves go through AndyArcade.save/load" },
    { phrase: /without (a )?backend|senza backend|nessun backend/i, because: "forms are platform forms that deliver" },
    { phrase: /Persist game state to memory only/i, because: "replaced by the single persistence rule of Layer A" },
    { phrase: /validazione client-side|client-side validation/i, because: "the platform form runtime validates" },
    { phrase: /\balpine(\.js)?\b|\bgsap\b|chart\.js|chartjs/i, because: "Alpine, GSAP and Chart.js left the catalogue (owner, 2026-11-30): native HTML, CSS keyframes and inline SVG instead" },
];

function allowed(text: string, match: RegExpMatchArray): boolean {
    // "never draw on-screen controls" is the rule itself, and Layer A's "draw on-screen controls
    // yourself only when the format does not provide them" is its conditional form.
    const start = match.index ?? 0;
    const before = text.slice(Math.max(0, start - 40), start);
    const after = text.slice(start + match[0].length, start + match[0].length + 60);
    return /never draw\s*(an\s*)?$/i.test(before) || /^ yourself only when the format does not provide them/.test(after);
}

function skillsOf(presetId: string): Array<{ name: string; text: string }> {
    const folder = path.join(SKILLS_ROOT, "by-template", presetId);
    if (!fs.existsSync(folder)) return [];
    return fs.readdirSync(folder).filter((name) => name.endsWith(".md") && name !== "README.md")
        .map((name) => ({ name, text: fs.readFileSync(path.join(folder, name), "utf8") }));
}

describe("prompt layers do not contradict each other", () => {
    it("no preset's composed instructions carry a banned sentence", async () => {
        const { buildBaseConstraintsLayer } = await import("../systemPromptLayers");
        const { DEFAULT_PRE_PROMPT } = await import("../../use-cases/GetLlmPromptConfig");
        const { PRESET_CATALOG } = await import("../../../domain/entities/ProjectPreset");
        const hits: string[] = [];
        const sources = (presetId: string, module: string) => [
            { name: "Layer A", text: buildBaseConstraintsLayer() },
            { name: "Layer E", text: DEFAULT_PRE_PROMPT },
            { name: `preset ${presetId}`, text: module },
            ...skillsOf(presetId).map((skill) => ({ name: `skill ${presetId}/${skill.name}`, text: skill.text })),
        ];
        expect(PRESET_CATALOG.length).toBeGreaterThan(10);
        for (const preset of PRESET_CATALOG) {
            for (const source of sources(preset.id, preset.outputSpec.systemPromptModule)) {
                for (const rule of BANNED) {
                    for (const match of source.text.matchAll(new RegExp(rule.phrase.source, `${rule.phrase.flags}g`))) {
                        if (!allowed(source.text, match)) hits.push(`${source.name}: "${match[0]}" — ${rule.because}`);
                    }
                }
            }
        }
        expect([...new Set(hits)]).toEqual([]);
    });

    it("teaches pages only to multi-page presets, with no competing anchor or menu rule", async () => {
        const { buildPresetLayerFromPreset } = await import("../systemPromptLayers");
        const { PRESET_CATALOG } = await import("../../../domain/entities/ProjectPreset");
        const { ANDY_SITE_PROMPT_BLOCK } = await import("@andy-code-cat/contracts");
        const multi = PRESET_CATALOG.filter((preset) => preset.outputSpec.pageModel === "multi_page");
        expect(multi.map((preset) => preset.id)).toContain("website-multipage");
        for (const preset of PRESET_CATALOG) {
            const layer = buildPresetLayerFromPreset(preset);
            expect(layer.includes(ANDY_SITE_PROMPT_BLOCK), preset.id).toBe(preset.outputSpec.pageModel === "multi_page");
        }
        // The platform routes pages and opens the menu: nothing taught to a multi-page preset may
        // ask for in-page anchor navigation, scroll code or a hand-written menu.
        const competing = /anchor (navigation|ID)|navigazione con anchor|anchor ID|section anchor|smooth[- ]scroll|scrollIntoView|hamburger|toggle (the )?menu|menu (JS|JavaScript) (yourself|by hand)/i;
        for (const preset of multi) {
            const texts = [
                { name: "module", text: preset.outputSpec.systemPromptModule },
                ...skillsOf(preset.id).map((skill) => ({ name: skill.name, text: skill.text })),
            ];
            for (const source of texts) expect(source.text, `${preset.id}/${source.name}`).not.toMatch(competing);
        }
    });

    it("teaches data lists only to presets that keep content as data, with a manifest version that agrees", async () => {
        const { buildServiceContractLayer } = await import("../systemPromptLayers");
        const { PRESET_CATALOG } = await import("../../../domain/entities/ProjectPreset");
        const { ANDY_DATA_PROMPT_BLOCK, presetUsesSiteData } = await import("@andy-code-cat/contracts");
        expect(presetUsesSiteData("website-multipage")).toBe(true);
        for (const preset of PRESET_CATALOG) {
            const layer = buildServiceContractLayer({ presetId: preset.id });
            const data = presetUsesSiteData(preset.id);
            expect(layer.includes(ANDY_DATA_PROMPT_BLOCK), preset.id).toBe(data);
            if (data) {
                expect(layer, preset.id).toContain("serviceManifest must be service-manifest-v2");
                expect(layer, preset.id).not.toContain("serviceManifest must be service-manifest-v1");
            }
        }
        // Repeated items are a data list there: nothing may ask for hand-written cards of them.
        const handWritten = /con card chiare|write (each|every) (item|card)|one card per (item|product|event)/i;
        for (const preset of PRESET_CATALOG.filter((item) => presetUsesSiteData(item.id))) {
            expect(preset.outputSpec.systemPromptModule, preset.id).not.toMatch(handWritten);
            expect(preset.outputSpec.systemPromptModule, preset.id).toContain("DATA LISTS");
        }
    });

    it("makes vanilla CSS the default and Tailwind an explicit request", async () => {
        const { buildBaseConstraintsLayer } = await import("../systemPromptLayers");
        const { DEFAULT_PRE_PROMPT } = await import("../../use-cases/GetLlmPromptConfig");
        expect(buildBaseConstraintsLayer()).toContain("vanilla CSS in artifacts.css by default. Use the Tailwind CDN only when the request explicitly asks for Tailwind.");
        // F-1: the library catalogue moved from the pre-prompt to the format layer (by family).
        const { buildFormatFamilyBlock } = await import("../systemPromptLayers");
        expect(buildFormatFamilyBlock("document")).toContain("Tailwind CSS 3.4.17, ONLY when the request explicitly asks for Tailwind");
        expect(DEFAULT_PRE_PROMPT).not.toContain("cdn.tailwindcss.com");
        // The old either/or rule forbade the CSS file that factors repeated class lists (K-1).
        expect(buildBaseConstraintsLayer()).not.toMatch(/Tailwind CDN OR vanilla/);
    });

    it("writes the JSON escapes the model must produce, as the model reads them", async () => {
        const { DEFAULT_PRE_PROMPT } = await import("../../use-cases/GetLlmPromptConfig");
        // Two characters each (backslash + letter): a template literal must not swallow them.
        expect(DEFAULT_PRE_PROMPT).toContain('escape once: \\" for a double quote, \\n for a line break, \\\\ for a backslash.');
        // The example attribute needs no escaping inside a JSON string.
        expect(DEFAULT_PRE_PROMPT).toContain("<div class='hero'>");
        expect(JSON.parse(`{"html":"<div class='hero'></div>"}`).html).toBe("<div class='hero'></div>");
    });

    it("keeps every copy of a template skill byte-identical", () => {
        const byName = new Map<string, Set<string>>();
        const walk = (dir: string) => {
            for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
                const full = path.join(dir, entry.name);
                if (entry.isDirectory()) walk(full);
                else if (entry.name.endsWith(".md") && entry.name !== "README.md") {
                    (byName.get(entry.name) ?? byName.set(entry.name, new Set()).get(entry.name)!).add(fs.readFileSync(full, "utf8"));
                }
            }
        };
        walk(SKILLS_ROOT);
        const diverging = [...byName].filter(([, contents]) => contents.size > 1).map(([name]) => name);
        expect(diverging).toEqual([]);
    });
});
