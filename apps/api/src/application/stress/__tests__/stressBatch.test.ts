import { describe, expect, it } from "vitest";
import type { ArtifactProfile } from "@andy-code-cat/contracts";
import bundled from "../../../scripts/stress-batch/briefs.v1.json";
import {
    buildReport,
    estimateCost,
    evaluateFamily,
    median,
    parseModels,
    planJobs,
    renderReportMarkdown,
    validateBriefs,
    type StressResult,
} from "../stressBatch";

const briefs = validateBriefs(bundled);
const models = parseModels("openrouter:model-a,siliconflow:model-b");

function profile(over: Partial<ArtifactProfile> = {}): ArtifactProfile {
    return {
        version: "artifact-profile-v1", scannerVersion: 1, sdk: { major: 1, globals: [] }, capabilities: [],
        forms: { managed: 0, unmanaged: 0 }, pages: 0, bytes: { html: 1, css: 1, js: 1 },
        counts: { fail: 0, warn: 0, info: 0 }, score: 100, diagnostics: [], ...over,
    };
}

describe("stress batch plan", () => {
    it("bundles five briefs per family", () => {
        expect(briefs).toHaveLength(15);
        for (const family of ["multipage", "form", "arcade"]) expect(briefs.filter((b) => b.family === family)).toHaveLength(5);
    });

    it("plans briefs × models × repetitions, interleaving families", () => {
        const jobs = planJobs(briefs, models, 2);
        expect(jobs).toHaveLength(60);
        expect(jobs.slice(0, 3).map((job) => job.brief.family)).toEqual(["multipage", "form", "arcade"]);
        expect(jobs.map((job) => job.index)).toEqual(jobs.map((_, i) => i));
    });

    it("refuses malformed briefs and model lists", () => {
        expect(() => validateBriefs([{ id: "x" }])).toThrow(/family/);
        expect(() => validateBriefs([...bundled, bundled[0]])).toThrow(/duplicated/);
        expect(() => parseModels("nomodel")).toThrow(/provider:model/);
    });
});

describe("stress batch cost estimate", () => {
    it("uses the model's own median, falls back to all models, and flags no samples at all", () => {
        expect(median([3, 1, 2])).toBe(2);
        expect(median([1, 2, 3, 4])).toBe(2.5);
        const jobs = planJobs(briefs.slice(0, 2), models, 1);
        const estimate = estimateCost({
            generationByModel: new Map([["openrouter:model-a", [0.02, 0.04, 0.03]]]),
            generationAll: [0.02, 0.04, 0.03, 0.10],
            overhead: { classify: [0.001], prefill: [0.002] },
        }, jobs);
        const a = estimate.perModel.find((row) => row.model === "openrouter:model-a")!;
        const b = estimate.perModel.find((row) => row.model === "siliconflow:model-b")!;
        expect(a.basis).toBe("model");
        expect(a.perGeneration).toBeCloseTo(0.033);
        expect(b.basis).toBe("all-models");
        expect(b.perGeneration).toBeCloseTo(0.035 + 0.003);
        expect(estimate.totalEur).toBeCloseTo(2 * 0.033 + 2 * 0.038);
        expect(estimate.unknown).toBe(false);
        expect(estimateCost({ generationByModel: new Map(), generationAll: [], overhead: { classify: [], prefill: [] } }, jobs).unknown).toBe(true);
    });
});

describe("stress batch evaluation", () => {
    const jobs = planJobs(briefs.filter((b) => b.family === "arcade"), [models[0]!], 2); // 10 jobs

    it("fails a family whose criterion misses its threshold and names the failing results", () => {
        const results: StressResult[] = jobs.map((job, i) => ({
            job,
            status: "done",
            profile: profile({
                capabilities: ["arcade"],
                score: 90,
                diagnostics: i === 3 ? [{ code: "TOUCH_CONTROLS_CUSTOM", severity: "F", count: 2 }] : [],
                counts: { fail: i === 3 ? 2 : 0, warn: 0, info: 0 },
            }),
            probes: { BOOT_CLEAN: "pass", GAME_RUNS: "pass", FORM_COMPILED: "n/a" },
        }));
        const evaluation = evaluateFamily("arcade", results);
        const games = evaluation.criteria.find((c) => c.id === "games")!;
        expect(games).toMatchObject({ applicable: 10, passed: 9, required: 10, ok: false, failing: [jobs[3]!.index] });
        expect(evaluation.criteria.find((c) => c.id === "zero-fail")).toMatchObject({ passed: 9, required: 9, ok: true });
        expect(evaluation.criteria.some((c) => c.id === "probe-FORM_COMPILED")).toBe(false);
        expect(evaluation.ok).toBe(false);
    });

    it("counts a run that did not finish against every criterion and the median score", () => {
        const results: StressResult[] = jobs.map((job) => ({ job, status: "timeout", probes: {} }));
        const evaluation = evaluateFamily("arcade", results);
        expect(evaluation.medianScore).toBe(0);
        expect(evaluation.criteria.every((c) => c.passed === 0)).toBe(true);
    });

    it("renders a report with every result", () => {
        const results: StressResult[] = jobs.slice(0, 2).map((job) => ({ job, status: "done", profile: profile({ capabilities: ["arcade"] }), probes: { BOOT_CLEAN: "pass" }, completionTokens: 12000, costEur: 0.04 }));
        const report = buildReport({
            label: "t", startedAt: new Date(0), finishedAt: new Date(1), models: [models[0]!], repetitions: 1,
            estimate: { perModel: [], overheadPerRun: 0, totalEur: 0.08, unknown: false }, results,
        });
        expect(report.actualCostEur).toBeCloseTo(0.08);
        const md = renderReportMarkdown(report);
        expect(md).toContain("# Stress batch — t");
        expect(md).toContain(jobs[0]!.brief.id);
    });
});
