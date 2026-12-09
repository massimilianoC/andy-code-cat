import { describe, expect, it } from "vitest";
import {
    buildGeneratorPrompt, drawGeneratorSelection, generatorConfigSchema, generatorPresetId, generatorStyleTags,
    GENERATOR_MAX_WHEELS, type GeneratorConfig,
} from "../generator";

const label = (text: string) => ({ it: text, en: text });
const option = (id: string, extra: Record<string, unknown> = {}) => ({ id, label: label(id), prompt: `prompt of ${id}`, ...extra });

const slides: GeneratorConfig = generatorConfigSchema.parse({
    id: "event-slides",
    version: 1,
    kind: "slides",
    wheels: [
        { key: "format", label: label("Formato"), role: "format", options: [option("deck", { presetId: "slideshow" }), option("poster", { presetId: "landing" })] },
        { key: "topic", label: label("Tema"), role: "content", options: [option("product"), option("team", { incompatibleWith: ["poster"] }), option("none", { prompt: "" })] },
        { key: "palette", label: label("Palette"), role: "style", locked: "brand", options: [option("brand", { styleTags: { palette: "brand" } }), option("neon", { styleTags: { palette: "neon" } })] },
    ],
    template: { lines: ["Make a {format}.", "About: {topic}.", "Kind: {format.size}.", "Idea: {extra}"], surpriseLine: "Surprise me." },
});

describe("generator engine", () => {
    it("fills the template, drops the lines whose placeholders are all empty, appends the surprise line", () => {
        expect(buildGeneratorPrompt(slides, { values: { format: "deck", topic: "none" }, extra: "  " }, { surprise: true }))
            .toBe("Make a prompt of deck.\nSurprise me.");
        expect(buildGeneratorPrompt(slides, { values: { format: "deck", topic: "team" }, extra: " launch day " }))
            .toBe("Make a prompt of deck.\nAbout: prompt of team.\nIdea: launch day");
    });

    it("never draws an option incompatible with an earlier pick", () => {
        for (let i = 0; i < 50; i += 1) {
            const values = drawGeneratorSelection(slides, () => (i % 10) / 10, { format: "poster" }).values;
            expect(values.topic).not.toBe("team");
        }
    });

    it("keeps a locked wheel and the player's fixed choices, and spends no random call on them", () => {
        let calls = 0;
        const selection = drawGeneratorSelection(slides, () => { calls += 1; return 0.99; }, { format: "poster" });
        expect(selection.values).toEqual({ format: "poster", topic: "none", palette: "brand" });
        expect(calls).toBe(1);
        expect(buildGeneratorPrompt(slides, { values: { palette: "neon" }, extra: "" })).toContain("Make a prompt of deck.");
        expect(generatorStyleTags(slides, { values: { palette: "neon" }, extra: "" })).toEqual({ palette: "brand" });
    });

    it("pins the preset of the format wheel", () => {
        expect(generatorPresetId(slides, { values: { format: "poster" }, extra: "" })).toBe("landing");
        expect(generatorPresetId(slides, { values: {}, extra: "" })).toBe("slideshow");
    });
});

describe("generator schema", () => {
    const base = { id: "g", version: 1, kind: "other", template: { lines: ["{a}"], surpriseLine: "" } };
    const wheel = (key: string) => ({ key, label: label(key), role: "content", options: [option("x")] });

    it("refuses more wheels than a gamepad can turn", () => {
        const wheels = Array.from({ length: GENERATOR_MAX_WHEELS + 1 }, (_, index) => wheel(`w${index}`));
        expect(generatorConfigSchema.safeParse({ ...base, wheels, template: { lines: ["x"], surpriseLine: "" } }).success).toBe(false);
    });

    it("refuses a template naming an unknown wheel, duplicate wheels, a lock on an unknown option, two format wheels", () => {
        expect(generatorConfigSchema.safeParse({ ...base, wheels: [wheel("b")] }).success).toBe(false);
        expect(generatorConfigSchema.safeParse({ ...base, wheels: [wheel("a"), wheel("a")] }).success).toBe(false);
        expect(generatorConfigSchema.safeParse({ ...base, wheels: [{ ...wheel("a"), locked: "y" }] }).success).toBe(false);
        expect(generatorConfigSchema.safeParse({ ...base, wheels: [{ ...wheel("a"), role: "format" }, { ...wheel("c"), role: "format" }] }).success).toBe(false);
        expect(generatorConfigSchema.safeParse({ ...base, wheels: [wheel("a")] }).success).toBe(true);
    });
});

describe("generator composer data", () => {
    it("takes icons and the composer's words as optional data that never reach the prompt", () => {
        const withCopy = generatorConfigSchema.parse({
            ...slides,
            icon: "📊",
            copy: { title: label("Nuova presentazione"), briefPlaceholder: label("Di cosa parla?"), featuresTitle: label("Caratteristiche"), cta: label("Crea") },
            wheels: slides.wheels.map((wheel) => ({ ...wheel, icon: "🎯", options: wheel.options.map((o) => ({ ...o, icon: "⭐" })) })),
        });
        expect(withCopy.copy?.cta.it).toBe("Crea");
        const selection = { values: { format: "deck", topic: "team" }, extra: "x" };
        expect(buildGeneratorPrompt(withCopy, selection)).toBe(buildGeneratorPrompt(slides, selection));
        expect(generatorConfigSchema.safeParse({ ...slides, icon: "x".repeat(17) }).success).toBe(false);
    });
});
