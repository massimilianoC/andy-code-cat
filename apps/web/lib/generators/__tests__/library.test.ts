import { describe, expect, it } from "vitest";
import { buildGeneratorPrompt, generatorPresetId, KIOSK_MAX_REELS_ON, kioskSettingsSchema } from "@andy-code-cat/contracts";
import { ARCADE_GENERATOR } from "@/lib/arcade/arcadeRecipe";
import { GENERATOR_LIBRARY, librarySourceOf } from "../library";
import { SITE_GENERATOR } from "../site";
import { SLIDES_GENERATOR } from "../slides";
import { defaultComposerValues } from "../composer";
import { composeReelCopy, isLibraryCopy, libraryCopy, pruneTemplateLine, reelSelectionOf, setOptionOn, setReelOn } from "../reelEditor";

describe("generator library (KIOSK_MODE.md §12.7)", () => {
    it("has Giochi = arcade-default, Siti and Presentazioni, each a valid kiosk generator", () => {
        expect(GENERATOR_LIBRARY.map((entry) => [entry.category, entry.generator.id])).toEqual([
            ["games", "arcade-default"], ["sites", "site-default"], ["slides", "slides-default"],
        ]);
        for (const { generator } of GENERATOR_LIBRARY) {
            expect(kioskSettingsSchema.shape.generator.safeParse(libraryCopy(generator)).success, generator.id).toBe(true);
        }
    });

    it("finds the source of a copy; no copy means Arcade's, an unknown one has none", () => {
        expect(librarySourceOf(null)?.generator).toBe(ARCADE_GENERATOR);
        expect(librarySourceOf(libraryCopy(SITE_GENERATOR))?.category).toBe("sites");
        expect(librarySourceOf({ ...SITE_GENERATOR, id: "mine" })).toBeNull();
    });

    it("Presentazioni: topic, audience, length, style; the format row pins slideshow or keynote", () => {
        expect(SLIDES_GENERATOR.wheels.map((wheel) => [wheel.key, wheel.role])).toEqual([
            ["format", "format"], ["topic", "content"], ["audience", "content"], ["length", "content"], ["style", "style"],
        ]);
        const values = defaultComposerValues(SLIDES_GENERATOR);
        expect(generatorPresetId(SLIDES_GENERATOR, { values, extra: "" })).toBe("slideshow");
        expect(generatorPresetId(SLIDES_GENERATOR, { values: { ...values, format: "keynote" }, extra: "" })).toBe("keynote");
        const prompt = buildGeneratorPrompt(SLIDES_GENERATOR, { values, extra: "il ciclo dell'acqua" });
        expect(prompt).toContain("Create a slide deck for a meeting");
        expect(prompt).toContain("What it is about: il ciclo dell'acqua");
        expect(prompt).toContain("Length: about 5 slides");
    });
});

describe("the kiosk's reel editor", () => {
    it("a library copy is the original, every reel and option on", () => {
        const copy = libraryCopy(ARCADE_GENERATOR);
        expect(copy).toEqual(ARCADE_GENERATOR);
        expect(isLibraryCopy(copy, ARCADE_GENERATOR)).toBe(true);
    });

    it("a reel off leaves the copy and the prompt, with its sentences only", () => {
        const edit = setReelOn(libraryCopy(ARCADE_GENERATOR), ARCADE_GENERATOR, "setting", false);
        if (!("copy" in edit)) throw new Error(edit.refused);
        expect(edit.copy.wheels.map((wheel) => wheel.key)).toEqual(["genre", "style", "hero", "twist"]);
        expect(edit.copy.template.lines).toContain("Main character: {hero}, with an original name you invent.");
        expect(edit.copy.template.lines.join("\n")).not.toContain("{setting}");
        expect(isLibraryCopy(edit.copy, ARCADE_GENERATOR)).toBe(false);
        const prompt = buildGeneratorPrompt(edit.copy, { values: defaultComposerValues(edit.copy), extra: "" });
        expect(prompt).not.toContain("Setting:");
        // Back on: exactly the library's again.
        const back = setReelOn(edit.copy, ARCADE_GENERATOR, "setting", true);
        expect("copy" in back && back.copy).toEqual(ARCADE_GENERATOR);
    });

    it("keeps the format reel, at least one reel and at least one option", () => {
        expect(setReelOn(ARCADE_GENERATOR, ARCADE_GENERATOR, "genre", false)).toEqual({ refused: "format" });
        const onlyFormat = composeReelCopy(SITE_GENERATOR, { type: ["showcase", "landing"] })!;
        expect(onlyFormat.template.lines).toEqual(["Create a {type}.", "What it is for: {extra}", "Everything must be original: invent the names and the copy, never use existing brands."]);
        const single = setOptionOn(onlyFormat, SITE_GENERATOR, "type", "landing", false);
        if (!("copy" in single)) throw new Error(single.refused);
        expect(setOptionOn(single.copy, SITE_GENERATOR, "type", "showcase", false)).toEqual({ refused: "lastOption" });
        expect(setOptionOn(single.copy, SITE_GENERATOR, "tone", "calm", true)).toEqual({ refused: "reelOff" });
        const noFormat = { ...SITE_GENERATOR, wheels: SITE_GENERATOR.wheels.map((wheel) => ({ ...wheel, role: "content" as const })) };
        const one = composeReelCopy(noFormat, { tone: ["calm"] })!;
        expect(setReelOn(one, noFormat, "tone", false)).toEqual({ refused: "lastReel" });
    });

    it("options keep the library's order and come back where they were", () => {
        const off = setOptionOn(SITE_GENERATOR, SITE_GENERATOR, "tone", "elegant", false);
        if (!("copy" in off)) throw new Error(off.refused);
        expect(reelSelectionOf(off.copy, SITE_GENERATOR).tone).toEqual(["friendly", "energetic", "calm", "playful"]);
        const on = setOptionOn(off.copy, SITE_GENERATOR, "tone", "elegant", true);
        expect("copy" in on && on.copy).toEqual(SITE_GENERATOR);
    });

    it("never has more than six reels on", () => {
        const wheel = (key: string) => ({ key, label: { it: key, en: key }, role: "content" as const, options: [{ id: "a", label: { it: "a", en: "a" }, prompt: "a" }] });
        const big = { ...SITE_GENERATOR, id: "big", wheels: Array.from({ length: 8 }, (_, i) => wheel(`w${i}`)), template: { lines: ["Make {w0}.", "Then {w7}."], surpriseLine: "" } };
        const copy = libraryCopy(big);
        expect(copy.wheels).toHaveLength(KIOSK_MAX_REELS_ON);
        expect(copy.template.lines).toEqual(["Make {w0}."]);
        expect(setReelOn(copy, big, "w7", true)).toEqual({ refused: "maxReels" });
        const freed = setReelOn(copy, big, "w1", false);
        if (!("copy" in freed)) throw new Error(freed.refused);
        const swapped = setReelOn(freed.copy, big, "w7", true);
        expect("copy" in swapped && swapped.copy.wheels.map((w) => w.key)).toEqual(["w0", "w2", "w3", "w4", "w5", "w7"]);
    });

    it("keeps a locked option on", () => {
        const locked = { ...SITE_GENERATOR, wheels: SITE_GENERATOR.wheels.map((wheel) => (wheel.key === "style" ? { ...wheel, locked: "dark" } : wheel)) };
        expect(setOptionOn(locked, locked, "style", "dark", false)).toEqual({ refused: "locked" });
    });

    it("drops only the sentences that name a reel that is off", () => {
        const off = new Set(["setting"]);
        expect(pruneTemplateLine("Setting: {setting}. Main character: {hero}.", off)).toBe("Main character: {hero}.");
        expect(pruneTemplateLine("Twist: {twist}.", off)).toBe("Twist: {twist}.");
        expect(pruneTemplateLine("World of {setting.name}!", off)).toBe("");
    });
});
