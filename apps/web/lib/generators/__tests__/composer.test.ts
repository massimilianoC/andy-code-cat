import { describe, expect, it } from "vitest";
import { composerProposalPrompt, composerRun, defaultComposerValues, drawComposerValues, proposalAsBrief } from "../composer";
import { SITE_GENERATOR } from "../site";

describe("GeneratorComposer: what a selection means", () => {
    it("starts every row on its first option", () => {
        expect(defaultComposerValues(SITE_GENERATOR)).toEqual({ type: "showcase", audience: "local", tone: "friendly", style: "minimal", focus: "contact" });
    });

    it("pins the preset of the format row and puts the brief in the prompt", () => {
        const run = composerRun(SITE_GENERATOR, { ...defaultComposerValues(SITE_GENERATOR), type: "booking" }, "negozio di gatti", { surprised: false, proposed: false });
        expect(run.presetId).toBe("form");
        expect(run.prompt).toContain("Create a website built around a booking or request form.");
        expect(run.prompt).toContain("What it is for: negozio di gatti");
        expect(run.prompt).not.toContain("rolled the dice");
    });

    it("drops the brief line when there is no brief", () => {
        const run = composerRun(SITE_GENERATOR, defaultComposerValues(SITE_GENERATOR), "  ", { surprised: false, proposed: false });
        expect(run.prompt).not.toContain("What it is for");
        expect(run.presetId).toBe("website");
    });

    it("adds the surprise line only after the dice, and not when Andy already wrote the brief", () => {
        const values = defaultComposerValues(SITE_GENERATOR);
        expect(composerRun(SITE_GENERATOR, values, "x", { surprised: true, proposed: false }).prompt).toContain("rolled the dice");
        expect(composerRun(SITE_GENERATOR, values, "x", { surprised: true, proposed: true }).prompt).not.toContain("rolled the dice");
    });

    it("draws every row from the generator", () => {
        const values = drawComposerValues(SITE_GENERATOR, () => 0.99);
        expect(values).toEqual({ type: "booking", audience: "tourists", tone: "playful", style: "retro", focus: "team" });
    });

    it("asks the proposal to improve the person's own text when there is one, in their language", () => {
        const values = defaultComposerValues(SITE_GENERATOR);
        const seeded = composerProposalPrompt(SITE_GENERATOR, values, "negozio di gatti", "it");
        expect(seeded).toContain("What it is for: negozio di gatti");
        expect(seeded).toContain("improve it with the features above");
        expect(seeded).toContain("in Italian.");
        const empty = composerProposalPrompt(SITE_GENERATOR, values, "", "en");
        expect(empty).not.toContain("improve it");
        expect(empty).toContain("rolled the dice");
        expect(empty).toContain("in English.");
    });

    it("turns the proposal into the brief: title, then summary", () => {
        expect(proposalAsBrief(" Micio Shop ", "Un negozio di gatti.")).toBe("Micio Shop\nUn negozio di gatti.");
        expect(proposalAsBrief("", "Solo il riassunto.")).toBe("Solo il riassunto.");
        expect(proposalAsBrief("t", "x".repeat(900))).toHaveLength(600);
    });
});
