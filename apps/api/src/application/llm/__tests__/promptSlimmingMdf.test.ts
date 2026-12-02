/**
 * Prompt review items M-5, M-8, D-2, F-1, F-2 (PROMPT_PIPELINE_AND_CONTRACTS_REVIEW §4): each
 * instruction is stated once, and each format receives only the libraries and rules it uses.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
    process.env.MONGODB_URI ??= "mongodb://localhost:27017/test";
    process.env.JWT_ACCESS_SECRET ??= "test-access-secret";
    process.env.JWT_REFRESH_SECRET ??= "test-refresh-secret";
});

import { buildBaseConstraintsLayer, buildFormatFamilyBlock, buildPresetLayerFromPreset, formatFamilyOf } from "../systemPromptLayers";
import { buildOutputBudgetPolicy } from "../llmMessageBuilder";
import { buildStyleContextBlock } from "../styleContextBuilder";
import { DEFAULT_PRE_PROMPT } from "../../use-cases/GetLlmPromptConfig";
import { buildCanonicalGenerationBrief } from "../../prompting/buildCanonicalGenerationBrief";
import { PRESET_MAP } from "../../../domain/entities/ProjectPreset";
import type { ProjectMoodboard } from "../../../domain/entities/ProjectMoodboard";
import type { UserStyleProfile } from "../../../domain/entities/UserStyleProfile";

describe("F-1 / F-2 — libraries and canvas rules by format family", () => {
    it("classifies presets deterministically", () => {
        expect(formatFamilyOf(PRESET_MAP.get("website"))).toBe("document");
        expect(formatFamilyOf(PRESET_MAP.get("slideshow"))).toBe("document");
        expect(formatFamilyOf(PRESET_MAP.get("videogame"))).toBe("game");
        expect(formatFamilyOf(PRESET_MAP.get("game3d"))).toBe("game");
        expect(formatFamilyOf(PRESET_MAP.get("vr-aframe"))).toBe("xr");
        expect(formatFamilyOf(PRESET_MAP.get("interactive-story"))).toBe("full");
        expect(formatFamilyOf(PRESET_MAP.get("neutral"))).toBe("full");
        expect(formatFamilyOf(null)).toBe("full");
    });

    it("gives a website UI libraries and no game engine or canvas rule", () => {
        const layer = buildPresetLayerFromPreset(PRESET_MAP.get("website"));
        expect(layer).toContain("Lucide 0.468.0");
        expect(layer).toContain("AOS 2.3.4");
        expect(layer).not.toContain("phaser");
        expect(layer).not.toContain("aframe");
        expect(layer).not.toContain("ENGINE CONTAINER");
    });

    it("gives an Arcade game engines and container rules, and no UI library", () => {
        const layer = buildPresetLayerFromPreset(PRESET_MAP.get("videogame"));
        expect(layer).toContain("phaser@3.90.0");
        expect(layer).toContain("three@0.160.0");
        expect(layer).toContain("ENGINE CONTAINER");
        expect(layer).not.toContain("swiper");
        expect(layer).not.toContain("aos@");
        expect(layer).not.toContain("INTERACTIVE RELIABILITY"); // the Arcade module owns it
    });

    it("keeps every library for formats without a family", () => {
        const block = buildFormatFamilyBlock("full");
        for (const lib of ["lucide@", "aos@", "swiper@", "glightbox@", "p5@", "phaser@", "matter-js@", "three@", "aframe.io"]) {
            expect(block).toContain(lib);
        }
    });

    it("leaves game rules out of Layer A and the catalogue out of the pre-prompt", () => {
        expect(buildBaseConstraintsLayer()).not.toContain("Phaser");
        expect(buildBaseConstraintsLayer()).not.toContain("Interactive reliability");
        expect(DEFAULT_PRE_PROMPT).not.toContain("cdn.jsdelivr.net");
    });
});

describe("D-2 — one media contract", () => {
    it("states the placeholder rule once across pre-prompt and budget policy", () => {
        const text = `${DEFAULT_PRE_PROMPT}\n${buildOutputBudgetPolicy()}`;
        expect(text.match(/asset:\/\/media\/<lowercase-kebab-key>/g)).toHaveLength(1);
        expect(text.match(/media-manifest-v1/g)?.length).toBeLessThanOrEqual(2); // rule + example
    });
});

describe("M-5 — one visual-direction skill", () => {
    it("replaces the four generic visual skills in every preset folder", () => {
        const root = path.resolve(__dirname, "../../../../../../docs/skills/template-skills/by-template");
        const retired = ["anti-ai-slop-ui-review.md", "brand-led-identity-system.md", "modern-impact-visual-direction.md", "product-interface-craft.md"];
        for (const preset of fs.readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory())) {
            const files = fs.readdirSync(path.join(root, preset.name));
            for (const name of retired) expect(files).not.toContain(name);
        }
        expect(fs.readFileSync(path.join(root, "website", "visual-direction.md"), "utf8").length).toBeLessThan(1700);
    });
});

describe("M-8 — the brief once per turn", () => {
    const brief = buildCanonicalGenerationBrief({
        businessName: "Forno Rossi",
        presetId: "landing",
        primaryGoal: "Vendere pane a domicilio",
        audience: "Famiglie del quartiere",
        tone: "caldo",
        styleHint: "rustico, terracotta",
    } as never).content;
    const moodboard = {
        inheritFromUser: true,
        projectBrief: brief,
        targetBusiness: "Forno Rossi — Famiglie del quartiere",
        styleNotes: "Tone: caldo • Style: rustico, terracotta",
        layoutTags: ["layout:hero-first"],
    } as unknown as ProjectMoodboard;
    const profile = { visualTags: ["vis:minimal", "vis:brutalist", "vis:luxury"], paletteTags: ["pal:neon"] } as unknown as UserStyleProfile;

    it("does not repeat the brief on the turn whose message is the brief", () => {
        const block = buildStyleContextBlock(profile, moodboard, { userMessage: brief });
        expect(block).not.toContain("Project brief:");
        expect(block).not.toContain("Target audience:");
        expect(block).not.toContain("Style notes:");
    });

    it("keeps the brief on later turns, without the lines it already states", () => {
        const block = buildStyleContextBlock(profile, moodboard, { userMessage: "Cambia il titolo" });
        expect(block).toContain("Project brief: # PROJECT BRIEF");
        expect(block).not.toContain("Target audience:");
        expect(block).not.toContain("Style notes:");
    });

    it("sends the project's own tags, not the account tags, next to a structured brief", () => {
        const block = buildStyleContextBlock(profile, moodboard, { userMessage: "Cambia il titolo" });
        expect(block).toContain("Layout:");
        expect(block).not.toContain("Visual style:");
        expect(block).not.toContain("Palette:");
    });

    it("leaves a free-text project as before", () => {
        const plain = { inheritFromUser: true, projectBrief: "Sito per un forno", targetBusiness: "Famiglie" } as unknown as ProjectMoodboard;
        const block = buildStyleContextBlock(profile, plain, { userMessage: "Crea il sito" });
        expect(block).toContain("Project brief: Sito per un forno");
        expect(block).toContain("Target audience: Famiglie");
        expect(block).toContain("Visual style:");
    });
});
