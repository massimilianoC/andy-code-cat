/**
 * Stress batch — the pure half of `scripts/stress-batch.ts` (PROMPT_PIPELINE_AND_CONTRACTS_REVIEW
 * _2026-11-30 §6): the plan of generations, the cost estimate, the evaluation of every result
 * against the pass criteria, and the report. The script owns the I/O (login, background runs,
 * database reads, headless probes); everything that decides a number lives here and is tested.
 */
import type { ArtifactDiagnosticCode, ArtifactProfile } from "@andy-code-cat/contracts";

export const STRESS_FAMILIES = ["multipage", "form", "arcade"] as const;
export type StressFamily = (typeof STRESS_FAMILIES)[number];

export interface StressBrief {
    id: string;
    family: StressFamily;
    /** The preset the classifier should pick for this brief (reported, not gating: the run cannot force it). */
    expectedPresetId?: string;
    /** What the brief forces; decides which criteria apply to its results. */
    expects: { form: boolean; pages: boolean; data: boolean; game: boolean };
    /** Vibe generation mode sent with the run. */
    generationMode: "auto" | "website";
    uiLanguage: string;
    prompt: string;
}

export interface StressModel { provider: string; model: string }

export interface StressJob { index: number; brief: StressBrief; model: StressModel; repetition: number }

export const STRESS_PROBES = ["BOOT_CLEAN", "FORM_COMPILED", "PAGES_SWITCH", "LIST_RENDERS", "GAME_RUNS"] as const;
export type StressProbe = (typeof STRESS_PROBES)[number];
/** pass, fail, or not applicable to this artifact. */
export type ProbeOutcome = "pass" | "fail" | "n/a";

export interface StressResult {
    job: StressJob;
    runId?: string;
    projectId?: string;
    presetId?: string;
    /** Terminal status of the background run; anything but "done" fails every criterion. */
    status: "done" | "failed" | "cancelled" | "timeout" | "refused";
    error?: string;
    profile?: ArtifactProfile;
    probes: Partial<Record<StressProbe, ProbeOutcome>>;
    probeNotes?: string[];
    completionTokens?: number;
    costEur?: number;
    durationMs?: number;
}

export function validateBriefs(raw: unknown): StressBrief[] {
    if (!Array.isArray(raw) || raw.length === 0) throw new Error("briefs: expected a non-empty array");
    const ids = new Set<string>();
    return raw.map((entry, i) => {
        const brief = entry as Partial<StressBrief>;
        const where = `briefs[${i}]`;
        if (typeof brief.id !== "string" || !/^[a-z0-9-]{1,40}$/.test(brief.id)) throw new Error(`${where}.id must be kebab-case`);
        if (ids.has(brief.id)) throw new Error(`${where}.id "${brief.id}" is duplicated`);
        ids.add(brief.id);
        if (!STRESS_FAMILIES.includes(brief.family as StressFamily)) throw new Error(`${where}.family must be one of ${STRESS_FAMILIES.join(", ")}`);
        if (typeof brief.prompt !== "string" || brief.prompt.trim().length < 40 || brief.prompt.length > 12_000) throw new Error(`${where}.prompt must be 40–12000 characters`);
        const e = brief.expects;
        if (!e || [e.form, e.pages, e.data, e.game].some((value) => typeof value !== "boolean")) throw new Error(`${where}.expects needs form, pages, data, game booleans`);
        if (brief.generationMode !== "auto" && brief.generationMode !== "website") throw new Error(`${where}.generationMode must be auto or website`);
        if (brief.expectedPresetId !== undefined && (typeof brief.expectedPresetId !== "string" || !/^[a-z0-9-]{1,60}$/.test(brief.expectedPresetId))) throw new Error(`${where}.expectedPresetId must be a preset id`);
        return { ...brief, uiLanguage: brief.uiLanguage ?? "it" } as StressBrief;
    });
}

export function parseModels(spec: string): StressModel[] {
    const models = spec.split(",").map((part) => part.trim()).filter(Boolean).map((part) => {
        const at = part.indexOf(":");
        if (at <= 0 || at === part.length - 1) throw new Error(`--models: "${part}" is not provider:model`);
        return { provider: part.slice(0, at), model: part.slice(at + 1) };
    });
    if (models.length === 0) throw new Error("--models: at least one provider:model");
    return models;
}

/** Every brief × model × repetition, interleaved by family so a stop halfway still covers all three. */
export function planJobs(briefs: StressBrief[], models: StressModel[], repetitions: number): StressJob[] {
    const jobs: StressJob[] = [];
    for (let repetition = 1; repetition <= repetitions; repetition++) {
        for (const model of models) {
            const byFamily = STRESS_FAMILIES.map((family) => briefs.filter((brief) => brief.family === family));
            const longest = Math.max(...byFamily.map((list) => list.length));
            for (let i = 0; i < longest; i++) {
                for (const list of byFamily) {
                    const brief = list[i];
                    if (brief) jobs.push({ index: jobs.length, brief, model, repetition });
                }
            }
        }
    }
    return jobs;
}

export function median(values: number[]): number | null {
    const sorted = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
    if (sorted.length === 0) return null;
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Journal samples, per model, of the three paid calls a background Vibe run makes. */
export interface CostSamples {
    /** Full generations (`chat`, large completion) per "provider:model". */
    generationByModel: Map<string, number[]>;
    generationAll: number[];
    /** The two calls before the generation, any model (the pipeline picks them). */
    overhead: { classify: number[]; prefill: number[] };
}

export interface CostEstimate {
    perModel: Array<{ model: string; perGeneration: number; samples: number; basis: "model" | "all-models" | "none"; generations: number; subtotal: number }>;
    overheadPerRun: number;
    totalEur: number;
    unknown: boolean;
}

export function estimateCost(samples: CostSamples, jobs: StressJob[]): CostEstimate {
    const overheadPerRun = (median(samples.overhead.classify) ?? 0) + (median(samples.overhead.prefill) ?? 0);
    const allMedian = median(samples.generationAll);
    const counts = new Map<string, number>();
    for (const job of jobs) {
        const key = `${job.model.provider}:${job.model.model}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    let unknown = false;
    const perModel = [...counts.entries()].map(([model, generations]) => {
        const own = samples.generationByModel.get(model) ?? [];
        const ownMedian = own.length >= 3 ? median(own) : null;
        const basis: "model" | "all-models" | "none" = ownMedian !== null ? "model" : allMedian !== null ? "all-models" : "none";
        if (basis === "none") unknown = true;
        const perGeneration = (ownMedian ?? allMedian ?? 0) + overheadPerRun;
        return { model, perGeneration, samples: own.length, basis, generations, subtotal: perGeneration * generations };
    });
    return { perModel, overheadPerRun, totalEur: perModel.reduce((sum, row) => sum + row.subtotal, 0), unknown };
}

// ── Evaluation ──────────────────────────────────────────────────────────────────────────────

const count = (profile: ArtifactProfile | undefined, code: ArtifactDiagnosticCode) =>
    profile?.diagnostics.filter((entry) => entry.code === code).reduce((sum, entry) => sum + entry.count, 0) ?? 0;

export interface CriterionResult {
    id: string;
    label: string;
    passed: number;
    applicable: number;
    required: number;
    ok: boolean;
    /** false = reported only; the family passes or fails on the gating criteria. */
    gating: boolean;
    /** Indexes of the results that failed it, so a failure names its artifacts. */
    failing: number[];
}

export interface FamilyEvaluation {
    family: StressFamily;
    results: number;
    criteria: CriterionResult[];
    medianScore: number | null;
    medianCompletionTokens: Array<{ model: string; median: number | null }>;
    ok: boolean;
}

function criterion(
    id: string,
    label: string,
    results: StressResult[],
    applies: (result: StressResult) => boolean,
    passes: (result: StressResult) => boolean,
    share: "all" | "ninety",
    gating = true,
): CriterionResult {
    const applicable = results.filter(applies);
    const failing = applicable.filter((result) => !passes(result)).map((result) => result.job.index);
    const required = share === "all" ? applicable.length : Math.ceil(applicable.length * 0.9);
    const passed = applicable.length - failing.length;
    return { id, label, passed, applicable: applicable.length, required, ok: passed >= required, gating, failing };
}

const done = (result: StressResult) => result.status === "done" && result.profile !== undefined;

export function evaluateFamily(family: StressFamily, all: StressResult[]): FamilyEvaluation {
    const results = all.filter((result) => result.job.brief.family === family);
    const criteria: CriterionResult[] = [
        criterion("preset", "Classified into the expected preset", results, (r) => r.job.brief.expectedPresetId !== undefined,
            (r) => r.presetId === r.job.brief.expectedPresetId, "ninety", false),
        criterion("zero-fail", "Artifacts with zero F diagnostics", results, () => true,
            (r) => done(r) && r.profile!.counts.fail === 0, "ninety"),
        criterion("forms", "Managed form slot with a valid manifest, FORM_UNMANAGED 0", results, (r) => r.job.brief.expects.form,
            (r) => done(r) && r.profile!.forms.managed > 0 && count(r.profile, "FORM_UNMANAGED") === 0 && count(r.profile, "FORM_SLOT_MISSING") === 0 && count(r.profile, "FORM_SLOT_ORPHAN") === 0, "all"),
        criterion("pages", "Page markers used, MIXED_ROUTING 0, SITE_LINK_UNKNOWN_PAGE 0", results, (r) => r.job.brief.expects.pages,
            (r) => done(r) && r.profile!.pages >= 2 && count(r.profile, "MIXED_ROUTING") === 0 && count(r.profile, "SITE_LINK_UNKNOWN_PAGE") === 0, "all"),
        criterion("data", "Data list declared, MIXED_DATA 0, REPEATED_BLOCKS 0", results, (r) => r.job.brief.expects.data,
            (r) => done(r) && r.profile!.capabilities.includes("data-lists") && count(r.profile, "DATA_LIST_UNDECLARED") === 0
                && count(r.profile, "MIXED_DATA") === 0 && count(r.profile, "REPEATED_BLOCKS") === 0, "ninety"),
        criterion("games", "configure present, TOUCH_CONTROLS_CUSTOM 0, ARCADE_PAGE_CHROME 0", results, (r) => r.job.brief.expects.game,
            (r) => done(r) && count(r.profile, "ARCADE_CONFIGURE_MISSING") === 0 && count(r.profile, "TOUCH_CONTROLS_CUSTOM") === 0 && count(r.profile, "ARCADE_PAGE_CHROME") === 0, "all"),
        ...STRESS_PROBES.map((probe) => criterion(`probe-${probe}`, `Dynamic probe ${probe}`, results,
            (r) => r.status !== "done" || (r.probes[probe] !== undefined && r.probes[probe] !== "n/a"),
            (r) => r.probes[probe] === "pass", "ninety")),
    ].filter((entry) => entry.applicable > 0);

    const scores = results.map((result) => (done(result) ? result.profile!.score : 0));
    const medianScore = median(scores);
    const models = [...new Set(results.map((result) => `${result.job.model.provider}:${result.job.model.model}`))];
    const medianCompletionTokens = models.map((model) => ({
        model,
        median: median(results.filter((result) => `${result.job.model.provider}:${result.job.model.model}` === model && result.completionTokens !== undefined)
            .map((result) => result.completionTokens!)),
    }));
    const scoreOk = medianScore !== null && medianScore >= 85;
    return {
        family,
        results: results.length,
        criteria,
        medianScore,
        medianCompletionTokens,
        ok: results.length > 0 && scoreOk && criteria.every((entry) => entry.ok || !entry.gating),
    };
}

export interface StressReport {
    version: "stress-batch-report-v1";
    startedAt: string;
    finishedAt: string;
    scannerVersion: number | null;
    label: string;
    models: StressModel[];
    repetitions: number;
    estimate: CostEstimate;
    actualCostEur: number;
    families: FamilyEvaluation[];
    ok: boolean;
    results: Array<Omit<StressResult, "profile"> & { profile?: Pick<ArtifactProfile, "score" | "counts" | "capabilities" | "forms" | "pages" | "diagnostics"> }>;
}

export function buildReport(input: {
    label: string; startedAt: Date; finishedAt: Date; models: StressModel[]; repetitions: number; estimate: CostEstimate; results: StressResult[];
}): StressReport {
    const families = STRESS_FAMILIES.map((family) => evaluateFamily(family, input.results)).filter((evaluation) => evaluation.results > 0);
    return {
        version: "stress-batch-report-v1",
        startedAt: input.startedAt.toISOString(),
        finishedAt: input.finishedAt.toISOString(),
        scannerVersion: input.results.find((result) => result.profile)?.profile?.scannerVersion ?? null,
        label: input.label,
        models: input.models,
        repetitions: input.repetitions,
        estimate: input.estimate,
        actualCostEur: input.results.reduce((sum, result) => sum + (result.costEur ?? 0), 0),
        families,
        ok: families.length > 0 && families.every((family) => family.ok),
        results: input.results.map((result) => ({
            ...result,
            profile: result.profile ? {
                score: result.profile.score,
                counts: result.profile.counts,
                capabilities: result.profile.capabilities,
                forms: result.profile.forms,
                pages: result.profile.pages,
                diagnostics: result.profile.diagnostics,
            } : undefined,
        })),
    };
}

const eur = (value: number) => `€${value.toFixed(4)}`;

export function renderReportMarkdown(report: StressReport): string {
    const lines: string[] = [];
    lines.push(`# Stress batch — ${report.label}`, "");
    lines.push(`- Started ${report.startedAt}, finished ${report.finishedAt}`);
    lines.push(`- Scanner version: ${report.scannerVersion ?? "n/a"}; repetitions: ${report.repetitions}`);
    lines.push(`- Models: ${report.models.map((model) => `\`${model.provider}:${model.model}\``).join(", ")}`);
    lines.push(`- Cost: estimated ${eur(report.estimate.totalEur)}${report.estimate.unknown ? " (some models had no journal samples)" : ""}, measured ${eur(report.actualCostEur)}`);
    lines.push(`- **Batch: ${report.ok ? "PASSED" : "FAILED"}**`, "");
    for (const family of report.families) {
        lines.push(`## ${family.family} (${family.results} results) — ${family.ok ? "passed" : "failed"}`, "");
        lines.push("| Criterion | Passed | Required | Result | Failing results |", "|---|---|---|---|---|");
        for (const entry of family.criteria) {
            lines.push(`| ${entry.label}${entry.gating ? "" : " (reported)"} | ${entry.passed}/${entry.applicable} | ${entry.required} | ${entry.ok ? "ok" : "**fail**"} | ${entry.failing.length ? entry.failing.map((index) => `#${index}`).join(", ") : "—"} |`);
        }
        lines.push(`| Median score | ${family.medianScore ?? "n/a"} | 85 | ${family.medianScore !== null && family.medianScore >= 85 ? "ok" : "**fail**"} | |`, "");
        lines.push("Median completion tokens: " + family.medianCompletionTokens.map((row) => `\`${row.model}\` ${row.median ?? "n/a"}`).join(", "), "");
    }
    lines.push("## Results", "", "| # | Brief | Model | Rep | Status | Preset | Score | F/W/I | Probes | Tokens | Cost |", "|---|---|---|---|---|---|---|---|---|---|---|");
    for (const result of report.results) {
        const probes = Object.entries(result.probes).filter(([, outcome]) => outcome !== "n/a").map(([probe, outcome]) => `${probe}:${outcome}`).join(" ");
        const counts = result.profile ? `${result.profile.counts.fail}/${result.profile.counts.warn}/${result.profile.counts.info}` : "—";
        lines.push(`| ${result.job.index} | ${result.job.brief.id} | ${result.job.model.model} | ${result.job.repetition} | ${result.status}${result.error ? ` (${result.error.slice(0, 60)})` : ""} | ${result.presetId ?? "—"} | ${result.profile?.score ?? "—"} | ${counts} | ${probes || "—"} | ${result.completionTokens ?? "—"} | ${result.costEur !== undefined ? eur(result.costEur) : "—"} |`);
    }
    lines.push("");
    return lines.join("\n");
}
