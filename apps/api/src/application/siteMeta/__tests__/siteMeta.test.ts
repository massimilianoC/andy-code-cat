import { describe, expect, it, vi } from "vitest";

vi.mock("../../services/ExecutionLogger", () => ({ ExecutionLogger: { instance: { emit: vi.fn() } } }));
import { normaliseSiteMetaTags, updateProjectSiteMetaSchema } from "@andy-code-cat/contracts";
import { deriveSiteMetaFromBrief, firstSentences } from "../deriveSiteMeta";
import { recordFirstSiteMeta } from "../recordFirstSiteMeta";

const NOW = new Date("2026-12-07T18:00:00Z");

/** The shape guidedIntakeFromDraft stores as canonicalBrief.sourceFields. */
const BRIEF = {
    businessName: "Miagolo e le Torri di Ottone",
    presetId: "videogame",
    primaryGoal: "A platform game with a cat astronaut",
    audience: "Players of all ages who like short arcade runs",
    outputLanguage: "it",
    projectSummary: "Miagolo, gatto astronauta, risale una città di ingranaggi. A ogni livello la gravità si capovolge. Dieci livelli e un boss finale.",
    styleAttributes: ["Pixel 16-bit", "#Gravità", "pixel 16-bit", ""],
    contactInfo: [],
    attachmentNames: [],
};

describe("project synopsis and tags from the first run's brief", () => {
    it("takes two sentences of the summary, the preset and the style as tags, audience and language", () => {
        expect(deriveSiteMetaFromBrief(BRIEF, { snapshotId: "snap1", now: NOW })).toEqual({
            synopsis: "Miagolo, gatto astronauta, risale una città di ingranaggi. A ogni livello la gravità si capovolge.",
            tags: ["videogame", "pixel 16-bit", "gravità"],
            audience: "Players of all ages who like short arcade runs",
            language: "it",
            source: "brief",
            synopsisFrom: "projectSummary",
            fromSnapshotId: "snap1",
            updatedAt: NOW,
        });
    });

    it("falls back to the goal, and returns null when the brief says nothing", () => {
        expect(deriveSiteMetaFromBrief({ primaryGoal: "Un sito per la pizzeria" }, { now: NOW })?.synopsis).toBe("Un sito per la pizzeria");
        // The field the synopsis came from is recorded: one from the raw prompt is never published (SEO).
        expect(deriveSiteMetaFromBrief({ primaryGoal: "Un sito per la pizzeria" }, { now: NOW })?.synopsisFrom).toBe("primaryGoal");
        expect(deriveSiteMetaFromBrief({ sourceRequest: "fammi un sito per la pizzeria di mio zio" }, { now: NOW })?.synopsisFrom).toBe("sourceRequest");
        expect(deriveSiteMetaFromBrief({ contactInfo: [], styleAttributes: [] }, { now: NOW })).toBeNull();
        expect(deriveSiteMetaFromBrief({ projectSummary: 42, styleAttributes: "x" }, { now: NOW })).toBeNull();
    });

    it("cuts a summary with no sentence end at a word, within the limit", () => {
        const long = "parola ".repeat(200).trim();
        const out = firstSentences(long, 120);
        expect(out.length).toBeLessThanOrEqual(120);
        expect(out.endsWith("…")).toBe(true);
        expect(firstSentences("Uno. Due! Tre?", 400)).toBe("Uno. Due!");
    });

    it("normalises tags: lowercase, no '#', no duplicates, at most ten of 32 chars", () => {
        expect(normaliseSiteMetaTags(["#Gatti", "gatti", "  ", "X".repeat(40)])).toEqual(["gatti", "x".repeat(32)]);
        expect(normaliseSiteMetaTags(Array.from({ length: 15 }, (_, i) => `t${i}`))).toHaveLength(10);
        expect(updateProjectSiteMetaSchema.parse({ synopsis: " ok ", tags: ["#A", "a"] })).toEqual({ synopsis: "ok", tags: ["a"] });
        expect(updateProjectSiteMetaSchema.safeParse({ synopsis: "x", tags: [], extra: 1 }).success).toBe(false);
    });
});

describe("recordFirstSiteMeta: once, from the latest brief, never failing the save", () => {
    const runs = (...briefs: Array<Record<string, unknown> | undefined>) =>
        briefs.map((sourceFields, i) => ({ id: `run${i}`, ...(sourceFields ? { canonicalBrief: { sourceFields } } : {}) }));

    it("writes from the latest run that has a brief, through the write-if-absent", async () => {
        const setSiteMetaIfAbsent = vi.fn(async () => true);
        const listByProject = vi.fn(async () => runs({ primaryGoal: "Old" }, BRIEF, undefined) as never);
        const written = await recordFirstSiteMeta({ projects: { setSiteMetaIfAbsent }, pipelineRuns: { listByProject }, now: () => NOW },
            { projectId: "p1", userId: "u1", snapshotId: "s1" });
        expect(written).toBe(true);
        expect(listByProject).toHaveBeenCalledWith("p1", "u1");
        expect(setSiteMetaIfAbsent).toHaveBeenCalledWith("p1", "u1", expect.objectContaining({ source: "brief", fromSnapshotId: "s1", tags: ["videogame", "pixel 16-bit", "gravità"] }));
    });

    it("writes nothing for a project without a brief (chat-first)", async () => {
        const setSiteMetaIfAbsent = vi.fn(async () => true);
        const written = await recordFirstSiteMeta({ projects: { setSiteMetaIfAbsent }, pipelineRuns: { listByProject: async () => runs(undefined) as never } },
            { projectId: "p1", userId: "u1", snapshotId: "s1" });
        expect(written).toBe(false);
        expect(setSiteMetaIfAbsent).not.toHaveBeenCalled();
    });

    it("reports false when the project already has metadata, and swallows repository errors", async () => {
        const list = async () => runs(BRIEF) as never;
        expect(await recordFirstSiteMeta({ projects: { setSiteMetaIfAbsent: async () => false }, pipelineRuns: { listByProject: list } },
            { projectId: "p1", userId: "u1", snapshotId: "s1" })).toBe(false);
        expect(await recordFirstSiteMeta({ projects: { setSiteMetaIfAbsent: async () => { throw new Error("db down"); } }, pipelineRuns: { listByProject: list } },
            { projectId: "p1", userId: "u1", snapshotId: "s1" })).toBe(false);
        expect(await recordFirstSiteMeta({ projects: { setSiteMetaIfAbsent: vi.fn() }, pipelineRuns: { listByProject: async () => { throw new Error("db down"); } } },
            { projectId: "p1", userId: "u1", snapshotId: "s1" })).toBe(false);
    });
});
