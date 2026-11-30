/**
 * stress-batch.ts — generates a batch of projects through the normal path (background Vibe runs,
 * as a dedicated test account), scans every result with the M1 scanner, runs the five dynamic
 * probes and writes a report (JSON + Markdown) against the pass criteria of
 * docs/research/PROMPT_PIPELINE_AND_CONTRACTS_REVIEW_2026-11-30.md §6.
 *
 * It COSTS MONEY: every job is a paid generation. It first prints a cost estimate from the
 * prompt-execution journal (median cost of a full generation per model, plus the median of the
 * two calls before it) and refuses to start unless `--confirm-cost=<max EUR>` is given and the
 * estimate is within it. The owner approves the amount; the script never assumes it.
 *
 * Runs where the API runs (it reads the journal and the stored versions from MongoDB, and calls
 * the API over HTTP like a browser would), e.g. inside the API container:
 *
 *   STRESS_EMAIL=… STRESS_PASSWORD=… node apps/api/dist/scripts/stress-batch.js \
 *     --models=openrouter:google/gemini-3-flash,siliconflow:MiniMax/MiniMax-M3 \
 *     --repetitions=2 --label=batch-0 --api=http://localhost:4000 --confirm-cost=6
 *
 * Options:
 *   --models=p:m[,p:m]    required; provider:model as the catalogue names them
 *   --repetitions=n       default 2
 *   --briefs=path.json    default: the bundled stress-batch/briefs.v1.json (15 briefs)
 *   --only=family[,…]     multipage | form | arcade
 *   --api=url             default $STRESS_API_BASE or http://localhost:4000
 *   --concurrency=n       default 2 (the per-user background run limit still applies)
 *   --timeout-min=n       per run, default 25
 *   --out=dir             default ./stress-reports
 *   --label=text          default stress-<date>
 *   --keep-sites          leave the published test sites online (default: unpublish after scanning)
 *   --confirm-cost=EUR    the maximum the owner accepts; without it the script only estimates
 *
 * Env: STRESS_EMAIL, STRESS_PASSWORD (the dedicated test account), MONGODB_URI and the API's own
 * configuration (it is loaded to read the journal and the versions).
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { ARCADE_GAME_PRESET_IDS, type BackgroundRunDto, type ServiceManifestV1 } from "@andy-code-cat/contracts";
import bundledBriefs from "./stress-batch/briefs.v1.json";
import {
    STRESS_FAMILIES,
    buildReport,
    estimateCost,
    parseModels,
    planJobs,
    renderReportMarkdown,
    validateBriefs,
    type CostSamples,
    type StressFamily,
    type StressJob,
    type StressResult,
} from "../application/stress/stressBatch";
import { scanArtifact } from "../application/artifacts/scanner/scanArtifact";
import { prepareArtifactServices } from "../application/platform-runtime/prepareArtifactServices";
import { StressProber, inlineDelivery } from "../infra/capture/stressProbes";

type Args = Record<string, string | true>;

function parseArgs(argv: string[]): Args {
    const args: Args = {};
    for (const arg of argv) {
        const match = /^--([a-z-]+)(?:=(.*))?$/.exec(arg);
        if (!match) throw new Error(`Unknown argument "${arg}"`);
        args[match[1]!] = match[2] ?? true;
    }
    return args;
}

const str = (args: Args, key: string, fallback?: string) => (typeof args[key] === "string" ? args[key] as string : fallback);
const num = (args: Args, key: string, fallback: number) => {
    const value = str(args, key);
    if (value === undefined) return fallback;
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed <= 0) throw new Error(`--${key} must be a positive number`);
    return parsed;
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function costSamples(): Promise<CostSamples> {
    const { getDb } = await import("../infra/db/mongo");
    const db = await getDb();
    const since = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000);
    const rows = await db.collection("prompt_execution_logs").find(
        { status: "succeeded", createdAt: { $gte: since }, taskKey: { $in: ["chat", "vibe_intent_classify", "vibe_intent_prefill"] } },
        { projection: { _id: 0, taskKey: 1, provider: 1, model: 1, "costEstimate.amount": 1, "usage.completionTokens": 1 } },
    ).toArray();
    const samples: CostSamples = { generationByModel: new Map(), generationAll: [], overhead: { classify: [], prefill: [] } };
    for (const row of rows as unknown as Array<{ taskKey: string; provider?: string; model?: string; costEstimate?: { amount?: number }; usage?: { completionTokens?: number } }>) {
        const cost = row.costEstimate?.amount;
        if (typeof cost !== "number") continue;
        if (row.taskKey === "vibe_intent_classify") samples.overhead.classify.push(cost);
        else if (row.taskKey === "vibe_intent_prefill") samples.overhead.prefill.push(cost);
        else if ((row.usage?.completionTokens ?? 0) >= 4_000) {
            // A full generation, not a chat-only reply.
            const key = `${row.provider}:${row.model}`;
            samples.generationByModel.set(key, [...(samples.generationByModel.get(key) ?? []), cost]);
            samples.generationAll.push(cost);
        }
    }
    return samples;
}

class Api {
    private token = "";
    constructor(private readonly base: string) { }

    async login(email: string, password: string): Promise<string> {
        const body = await this.request<{ accessToken: string; user: { id: string } }>("POST", "/v1/auth/login", { email, password }, false);
        this.token = body.accessToken;
        return body.user.id;
    }

    async request<T>(method: string, route: string, body?: unknown, auth = true, projectId?: string): Promise<T> {
        const response = await fetch(`${this.base}${route}`, {
            method,
            headers: {
                "content-type": "application/json",
                ...(auth ? { authorization: `Bearer ${this.token}` } : {}),
                ...(projectId ? { "x-project-id": projectId } : {}),
            },
            body: body === undefined ? undefined : JSON.stringify(body),
        });
        const text = await response.text();
        const parsed = text ? JSON.parse(text) as unknown : undefined;
        if (!response.ok) {
            const error = Object.assign(new Error(`${method} ${route} → ${response.status} ${text.slice(0, 200)}`), {
                status: response.status,
                code: (parsed as { code?: string } | undefined)?.code,
            });
            throw error;
        }
        return parsed as T;
    }
}

const TERMINAL = new Set(["done", "failed", "cancelled"]);

async function runJob(job: StressJob, ctx: {
    api: Api; userId: string; prober: StressProber; timeoutMs: number; keepSites: boolean;
}): Promise<StressResult> {
    const started = Date.now();
    const result: StressResult = { job, status: "refused", probes: {} };
    let run: BackgroundRunDto | undefined;
    for (let attempt = 0; !run; attempt++) {
        try {
            run = (await ctx.api.request<{ run: BackgroundRunDto }>("POST", "/v1/background-runs", {
                prompt: job.brief.prompt,
                uiLanguage: job.brief.uiLanguage,
                provider: job.model.provider,
                model: job.model.model,
                generationMode: job.brief.generationMode,
            })).run;
        } catch (error) {
            const code = (error as { code?: string }).code;
            if (code === "BACKGROUND_RUN_LIMIT_REACHED" && attempt < 240) { await sleep(15_000); continue; }
            result.error = error instanceof Error ? error.message : String(error);
            return result;
        }
    }
    result.runId = run.id;
    result.projectId = run.projectId;
    while (!TERMINAL.has(run.status)) {
        if (Date.now() - started > ctx.timeoutMs) {
            await ctx.api.request("POST", `/v1/background-runs/${run.id}/cancel`).catch(() => undefined);
            result.status = "timeout";
            result.error = `no terminal state after ${Math.round(ctx.timeoutMs / 60_000)} min (cancel requested)`;
            return result;
        }
        await sleep(10_000);
        run = (await ctx.api.request<{ run: BackgroundRunDto }>("GET", `/v1/background-runs/${run.id}`)).run;
    }
    result.status = run.status as StressResult["status"];
    result.costEur = run.costEur;
    result.durationMs = Date.now() - started;
    if (run.status !== "done") {
        result.error = run.error ? `${run.error.code}: ${run.error.message}`.slice(0, 300) : run.status;
        return result;
    }

    const { MongoProjectRepository } = await import("../infra/repositories/MongoProjectRepository");
    const { MongoPreviewSnapshotRepository } = await import("../infra/repositories/MongoPreviewSnapshotRepository");
    const { MongoSiteDeploymentRepository } = await import("../infra/repositories/MongoSiteDeploymentRepository");
    const project = await new MongoProjectRepository().findByIdForUser(run.projectId, ctx.userId);
    const snapshot = await new MongoPreviewSnapshotRepository().getActiveForProject(run.projectId);
    result.presetId = project?.presetId;
    if (!snapshot) {
        result.status = "failed";
        result.error = "run done but the project has no active version";
        return result;
    }
    result.completionTokens = snapshot.metadata?.tokenUsage?.completionTokens;
    const manifest = snapshot.serviceManifest as ServiceManifestV1 | undefined;
    result.profile = snapshot.metadata?.artifactProfile
        ?? scanArtifact({ ...snapshot.artifacts, serviceManifest: manifest, presetId: project?.presetId });
    if (!snapshot.metadata?.artifactProfile) result.probeNotes = ["profile computed by the harness (the version has none)"];

    const game = job.brief.family === "arcade" || (project?.presetId !== undefined && (ARCADE_GAME_PRESET_IDS as readonly string[]).includes(project.presetId));
    const prepared = prepareArtifactServices({
        artifacts: snapshot.artifacts,
        serviceManifest: manifest,
        formSettings: project?.serviceConfig?.forms,
        delivery: "inline-preview",
        ...(game ? { force: ["arcade"] as const } : {}),
    });
    const probed = await ctx.prober.run({
        html: inlineDelivery(prepared.artifacts.html, prepared.artifacts.css, prepared.artifacts.js),
        formFields: (manifest?.forms ?? []).map((form) => ({
            formId: form.id,
            fieldIds: form.steps.flatMap((step) => step.fields.map((field) => field.id)),
        })),
        pages: result.profile.pages,
        lists: result.profile.capabilities.includes("data-lists") ? 1 : 0,
        game,
    });
    result.probes = probed.probes;
    result.probeNotes = [...(result.probeNotes ?? []), ...probed.notes];

    if (!ctx.keepSites) {
        const deployment = await new MongoSiteDeploymentRepository().findActiveByProjectId(run.projectId);
        if (deployment) {
            await ctx.api.request("DELETE", `/v1/projects/${run.projectId}/publish/${deployment.id}`, undefined, true, run.projectId)
                .catch((error: unknown) => { result.probeNotes = [...(result.probeNotes ?? []), `unpublish failed: ${String(error).slice(0, 120)}`]; });
        }
    }
    return result;
}

async function main(): Promise<void> {
    const args = parseArgs(process.argv.slice(2));
    const modelsSpec = str(args, "models");
    if (!modelsSpec) throw new Error("--models=provider:model[,provider:model] is required");
    const models = parseModels(modelsSpec);
    const repetitions = Math.floor(num(args, "repetitions", 2));
    const briefsPath = str(args, "briefs");
    let briefs = validateBriefs(briefsPath ? JSON.parse(fs.readFileSync(briefsPath, "utf8")) : bundledBriefs);
    const only = str(args, "only");
    if (only) {
        const families = only.split(",").map((value) => value.trim()) as StressFamily[];
        for (const family of families) if (!STRESS_FAMILIES.includes(family)) throw new Error(`--only: unknown family "${family}"`);
        briefs = briefs.filter((brief) => families.includes(brief.family));
    }
    const jobs = planJobs(briefs, models, repetitions);

    const estimate = estimateCost(await costSamples(), jobs);
    console.log(`Stress batch: ${jobs.length} generations (${briefs.length} briefs × ${models.length} models × ${repetitions} repetitions)`);
    for (const row of estimate.perModel) {
        console.log(`  ${row.model}: ${row.generations} × €${row.perGeneration.toFixed(4)} = €${row.subtotal.toFixed(2)}  (basis: ${row.basis}, ${row.samples} samples of this model)`);
    }
    console.log(`  overhead per run (classify + prefill medians): €${estimate.overheadPerRun.toFixed(4)}`);
    console.log(`  ESTIMATED TOTAL: €${estimate.totalEur.toFixed(2)}${estimate.unknown ? " — at least one model has no journal samples: the estimate is incomplete" : ""}`);

    const confirm = str(args, "confirm-cost");
    if (confirm === undefined) {
        console.log("Not started: pass --confirm-cost=<max EUR> once the owner has approved the amount.");
        process.exitCode = 2;
        return;
    }
    const ceiling = Number(confirm);
    if (!Number.isFinite(ceiling) || ceiling <= 0) throw new Error("--confirm-cost must be a positive amount in EUR");
    if (estimate.unknown) throw new Error("Refused: the estimate is incomplete (a model without journal samples); run one generation of it first.");
    if (estimate.totalEur > ceiling) throw new Error(`Refused: estimate €${estimate.totalEur.toFixed(2)} is above the confirmed €${ceiling.toFixed(2)}.`);

    const email = process.env.STRESS_EMAIL;
    const password = process.env.STRESS_PASSWORD;
    if (!email || !password) throw new Error("STRESS_EMAIL and STRESS_PASSWORD (the dedicated test account) are required");
    const api = new Api((str(args, "api") ?? process.env.STRESS_API_BASE ?? "http://localhost:4000").replace(/\/$/, ""));
    const userId = await api.login(email, password);

    const outDir = path.resolve(str(args, "out", "stress-reports")!);
    fs.mkdirSync(outDir, { recursive: true });
    const label = str(args, "label", `stress-${new Date().toISOString().slice(0, 10)}`)!.replace(/[^\w.-]+/g, "-");
    const prober = new StressProber();
    await prober.open();
    const startedAt = new Date();
    const results: StressResult[] = [];
    const queue = [...jobs];
    const concurrency = Math.floor(num(args, "concurrency", 2));
    const timeoutMs = num(args, "timeout-min", 25) * 60_000;
    try {
        await Promise.all(Array.from({ length: concurrency }, async () => {
            for (let job = queue.shift(); job; job = queue.shift()) {
                console.log(`[${job.index + 1}/${jobs.length}] ${job.brief.id} · ${job.model.model} · rep ${job.repetition}`);
                const result = await runJob(job, { api, userId, prober, timeoutMs, keepSites: args["keep-sites"] === true })
                    .catch((error: unknown): StressResult => ({ job, status: "failed", error: String(error).slice(0, 300), probes: {} }));
                results.push(result);
                console.log(`    → ${result.status}${result.profile ? ` score ${result.profile.score}, F${result.profile.counts.fail}/W${result.profile.counts.warn}` : ""}${result.error ? ` (${result.error.slice(0, 100)})` : ""}`);
                // Written after every job: an interrupted batch keeps what it measured.
                writeReport(outDir, label, { startedAt, models, repetitions, estimate, results });
            }
        }));
    } finally {
        await prober.close();
    }
    const report = writeReport(outDir, label, { startedAt, models, repetitions, estimate, results });
    console.log(`Batch ${report.ok ? "PASSED" : "FAILED"} — measured cost €${report.actualCostEur.toFixed(2)}; report in ${outDir}/${label}.{json,md}`);
}

function writeReport(outDir: string, label: string, input: Omit<Parameters<typeof buildReport>[0], "label" | "finishedAt">) {
    const report = buildReport({ ...input, label, finishedAt: new Date(), results: [...input.results].sort((a, b) => a.job.index - b.job.index) });
    fs.writeFileSync(path.join(outDir, `${label}.json`), JSON.stringify(report, null, 2));
    fs.writeFileSync(path.join(outDir, `${label}.md`), renderReportMarkdown(report));
    return report;
}

main().then(
    () => process.exit(process.exitCode ?? 0),
    (error: unknown) => {
        console.error(error instanceof Error ? error.message : error);
        process.exit(1);
    },
);
