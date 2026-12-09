/**
 * A background run end to end (BACKGROUND_RUNS.md Phase 2–3): the real app and the real worker
 * composition against MongoMemoryServer, with only the LLM provider stubbed at `fetch`.
 *
 * POST /v1/background-runs → the worker runs classify, prefill, launch, generation, version and
 * publish through the same stages the interactive flow uses → the run is done, the site is live,
 * the notice is in the inbox. Also: an id of someone else's run gives nothing, the per-user limit,
 * and a resumed generation step that finds its turn already persisted does not pay again.
 */
import fs from "fs";
import os from "os";
import path from "path";
import { describe, it, expect, beforeAll, afterAll, afterEach, beforeEach, vi } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import jwt from "jsonwebtoken";
import { ObjectId } from "mongodb";
import type { Express } from "express";
import type { BackgroundRunDto } from "@andy-code-cat/contracts";

const TEST_JWT_ACCESS_SECRET = "test-access-secret-min-32-chars-!!xyz";
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "andy-bgrun-"));
process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = TEST_JWT_ACCESS_SECRET;
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-min-32-chars-!!xy";
process.env.EXPORT_JWT_SECRET = "test-export-secret-min-32-chars-!!xyz";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/placeholder";
process.env.SILICONFLOW_API_KEY = "test-siliconflow-key";
process.env.DATA_DIR = DATA_DIR;
process.env.STORAGE_ADAPTER = "local";
process.env.VIBE_CLASSIFIER_ENABLED = "true";
process.env.BACKGROUND_RUN_MAX_PER_USER = "2";

const token = (userId: string) => jwt.sign({ sub: userId, roles: ["user"] }, TEST_JWT_ACCESS_SECRET, { expiresIn: "1h" });

// One reply for both non-streamed Vibe calls: classify reads templateId/confidence, prefill the brief fields.
const PREFILL_REPLY = JSON.stringify({
    templateId: "landing",
    formatHint: null,
    confidence: 0.9,
    reasoning: "Una landing di presentazione.",
    businessName: "Forno Rossi",
    presetId: "landing",
    primaryGoal: "Far conoscere il forno di quartiere e portare clienti in negozio",
    audience: "Famiglie del quartiere",
    tone: "caldo",
    primaryCta: "Vieni a trovarci",
    outputLanguage: "it",
});
const GENERATION_REPLY = JSON.stringify({
    chat: { summary: "Landing pronta.", bullets: ["Hero"], nextActions: [] },
    artifacts: { html: "<main><section><h1>Forno Rossi</h1></section></main>", css: "h1{color:#a00}", js: "" },
});

let mongod: MongoMemoryServer;
let app: Express;
let owner: string;
let stranger: string;
let realFetch: typeof fetch;
const calls = { vibe: 0, generation: 0 };

function stubProvider() {
    return vi.spyOn(global, "fetch").mockImplementation(async (input: unknown, init?: unknown) => {
        const url = typeof input === "string" ? input : String((input as { url?: string })?.url ?? input);
        if (!url.endsWith("/chat/completions")) return realFetch(input as never, init as never);
        const isStream = JSON.parse(String((init as RequestInit)?.body ?? "{}")).stream === true;
        if (!isStream) {
            calls.vibe += 1;
            return new Response(JSON.stringify({
                choices: [{ message: { content: PREFILL_REPLY }, finish_reason: "stop" }],
                usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 },
            }), { status: 200 });
        }
        calls.generation += 1;
        const encoder = new TextEncoder();
        return new Response(new ReadableStream<Uint8Array>({
            start(controller) {
                controller.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: GENERATION_REPLY }, finish_reason: "stop" }] })}\n\n`));
                controller.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 } })}\n\n`));
                controller.close();
            },
        }), { status: 200 });
    });
}

async function getDb() {
    const mod = await import("../../../infra/db/mongo");
    return mod.getDb();
}

async function runWorkerOnce() {
    const { MongoBackgroundRunRepository } = await import("../../../infra/repositories/MongoBackgroundRunRepository");
    const { BackgroundRunEngine } = await import("../BackgroundRunEngine");
    const { BackgroundRunWorker } = await import("../BackgroundRunWorker");
    const { composeBackgroundRunSteps } = await import("../../../background/composeBackgroundRunSteps");
    const repository = new MongoBackgroundRunRepository();
    const engine = new BackgroundRunEngine(repository, composeBackgroundRunSteps(repository), { maxCostEur: 5, maxAttempts: 5 });
    const worker = new BackgroundRunWorker(repository, engine, { workerId: "test-worker", poolSize: 2, leaseMs: 30_000, pollMs: 1_000 });
    await worker.tick();
    await worker.drain();
}

async function getRun(id: string, userId = owner) {
    return request(app).get(`/v1/background-runs/${id}`).set("Authorization", `Bearer ${token(userId)}`);
}

describe("background run — the Vibe flow carried by the worker", () => {
    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        process.env.MONGODB_URI = mongod.getUri();
        const { createApp } = await import("../../../app");
        app = createApp();
        const db = await getDb();
        const ownerOid = new ObjectId();
        const strangerOid = new ObjectId();
        await db.collection("users").insertMany([
            { _id: ownerOid, email: "owner@example.com", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["user"], createdAt: new Date() },
            { _id: strangerOid, email: "stranger@example.com", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["user"], createdAt: new Date() },
        ]);
        owner = ownerOid.toHexString();
        stranger = strangerOid.toHexString();
        realFetch = global.fetch;
    }, 60_000);

    afterEach(() => vi.restoreAllMocks());
    // A worker is "running" for the API (heartbeat), as in a deployed stack.
    beforeEach(async () => {
        const { MongoWorkerHeartbeat } = await import("../../../infra/repositories/MongoWorkerHeartbeat");
        await new MongoWorkerHeartbeat().beat("test-worker");
    });


    afterAll(async () => {
        const db = await getDb();
        await db.client.close(true);
        await mongod.stop();
        fs.rmSync(DATA_DIR, { recursive: true, force: true });
    });

    let runId: string;
    let projectId: string;

    it("start: creates the run's own project and queues the run, returning at once", async () => {
        const res = await request(app)
            .post("/v1/background-runs")
            .set("Authorization", `Bearer ${token(owner)}`)
            .send({ prompt: "Una landing per il Forno Rossi, pane e dolci di quartiere", uiLanguage: "it" });
        expect(res.status).toBe(201);
        const run = res.body.run as BackgroundRunDto;
        expect(run.status).toBe("queued");
        expect(run.estimate.totalMs).toBeGreaterThan(0);
        expect(run.estimate.steps.generating.basis).toBe("default");
        runId = run.id;
        projectId = run.projectId;

        // "Automatico": the run is pinned at start to the platform default the box shows, so the
        // brief and the classification run on the same model as the generation (owner, 2026-12-04).
        const stored = await (await getDb()).collection("background_runs").findOne({ _id: runId as never });
        expect(stored?.input.provider).toEqual(expect.any(String));
        expect(stored?.input.model).toEqual(expect.any(String));

        const project = await request(app).get(`/v1/projects/${projectId}`)
            .set("Authorization", `Bearer ${token(owner)}`).set("x-project-id", projectId);
        expect(project.status).toBe(200);
    });

    it("an id is not a credential: another user cannot read, list or cancel the run", async () => {
        expect((await getRun(runId, stranger)).status).toBe(404);
        const cancel = await request(app).post(`/v1/background-runs/${runId}/cancel`).set("Authorization", `Bearer ${token(stranger)}`);
        expect(cancel.status).toBe(404);
        const list = await request(app).get("/v1/background-runs").set("Authorization", `Bearer ${token(stranger)}`);
        expect(list.body.runs).toEqual([]);
        expect((await getRun(runId)).body.run.cancelRequested).toBe(false);
        expect((await request(app).get(`/v1/background-runs/${runId}`)).status).toBe(401);
    });

    it("the worker carries the whole flow: brief, launch, generation, active version, live site, notice", async () => {
        stubProvider();
        await runWorkerOnce();

        const run = (await getRun(runId)).body.run as BackgroundRunDto;
        expect(run.error).toBeUndefined();
        expect(run.status).toBe("done");
        expect(run.projectName).toBe("Forno Rossi");
        expect(run.conversationId).toBeTruthy();
        expect(run.site?.publicUrl).toContain(run.site!.publishId);
        expect(run.site?.proposedSlug).toBe("forno-rossi");
        expect(run.transitions.filter((t) => t.phase === "completed").map((t) => t.status)).toEqual([
            "queued", "reading_links", "classifying", "briefing", "launching", "generating", "snapshotting", "publishing",
        ]);
        // No link in the prompt: the reading step did nothing and left nothing.
        expect(run.webReferences).toBeUndefined();
        expect(calls.generation).toBe(1);
        expect(calls.vibe).toBe(2); // classify + prefill

        const db = await getDb();
        const stored = await (await getDb()).collection("background_runs").findOne({ _id: runId as never });
        // The run launched through the one launch path, with the brief the prefill drafted.
        // Classification applied the preset it picked, as the home does.
        const project = await db.collection("projects").findOne({ _id: new ObjectId(projectId) });
        expect(project?.presetId).toBe("landing");
        const pipelineRun = await db.collection("pipeline_runs").findOne({ projectId });
        expect(pipelineRun?.optimizationPolicy).toBe("skip");
        expect(pipelineRun?.canonicalBrief?.content).toContain("Famiglie del quartiere");
        // The generation is the workspace auto-send: the brief as the user message, journalled
        // under the run's idempotency key, its version active and live.
        const journal = await db.collection("prompt_execution_logs").findOne({ projectId, taskKey: "chat" });
        expect(journal?.idempotencyKey).toBe(`bgrun-${runId}-generate`);
        expect(journal?.pipelineRunId).toBe(String(pipelineRun?._id));
        const snapshot = await db.collection("preview_snapshots").findOne({ projectId, isActive: true });
        expect(snapshot?._id ? String(snapshot._id) : snapshot?.id).toBe(stored?.outputs?.snapshot?.snapshotId);
        const deployment = await db.collection("site_deployments").findOne({ projectId, status: "live" });
        expect(deployment?.publishId).toBe(run.site?.publishId);

        const notices = await request(app).get("/v1/notifications").set("Authorization", `Bearer ${token(owner)}`);
        const notice = notices.body.notifications.find((n: { sourceEventType: string }) => n.sourceEventType === "background_run_done");
        expect(notice?.metadata.backgroundRunId).toBe(runId);
        expect(notice?.metadata.workspacePath).toBe(`/workspace/${projectId}?conv=${run.conversationId}`);
        expect(notice?.metadata.publicUrl).toBe(run.site?.publicUrl);
    });

    it("a resumed generation step that finds its turn persisted does not call the provider again", async () => {
        const db = await getDb();
        await db.collection("background_runs").updateOne(
            { _id: runId as never },
            { $set: { status: "generating", lease: null, finishedAt: null }, $unset: { "outputs.snapshot": "", "outputs.publish": "" } },
        );
        stubProvider();
        const before = calls.generation;
        await runWorkerOnce();
        expect(calls.generation).toBe(before);
        expect((await getRun(runId)).body.run.status).toBe("done");
    });

    it("refuses a start with the reason when no worker is running, instead of queuing it for nobody", async () => {
        const { getDb } = await import("../../../infra/db/mongo");
        await (await getDb()).collection("worker_heartbeats").updateOne({ _id: "background-worker" as never }, { $set: { seenAt: new Date(Date.now() - 10 * 60_000) } });
        const res = await request(app).post("/v1/background-runs").set("Authorization", `Bearer ${token(owner)}`).send({ prompt: "Un sito per una libreria di quartiere" });
        expect(res.status).toBe(503);
        expect(res.body.code).toBe("BACKGROUND_WORKER_OFFLINE");
        expect(res.body.userMessage).toMatch(/non è attivo/);
    });

    it("refuses a start beyond the per-user limit of active runs", async () => {
        const start = () => request(app)
            .post("/v1/background-runs")
            .set("Authorization", `Bearer ${token(owner)}`)
            .send({ prompt: "Un sito per una palestra di quartiere a Bologna" });
        expect((await start()).status).toBe(201);
        expect((await start()).status).toBe(201);
        const third = await start();
        expect(third.status).toBe(429);
        expect(third.body.code).toBe("BACKGROUND_RUN_LIMIT_REACHED");
    });

    it("the per-user limit is the superadmin's setting, applied at once and reported to the home", async () => {
        const db = await getDb();
        const adminOid = new ObjectId();
        await db.collection("users").insertOne({ _id: adminOid, email: "admin@example.com", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["superadmin"], createdAt: new Date() });
        const adminToken = jwt.sign({ sub: adminOid.toHexString(), roles: ["superadmin"] }, TEST_JWT_ACCESS_SECRET, { expiresIn: "1h" });

        const before = await request(app).get("/v1/admin/config").set("Authorization", `Bearer ${adminToken}`);
        expect(before.body.backgroundRuns).toMatchObject({ maxPerUser: 2, source: "environment" });

        const saved = await request(app).patch("/v1/admin/config").set("Authorization", `Bearer ${adminToken}`)
            .send({ backgroundRuns: { maxPerUser: 3 } });
        expect(saved.status).toBe(200);
        expect(saved.body.backgroundRuns).toMatchObject({ maxPerUser: 3, source: "config" });
        expect((await request(app).patch("/v1/admin/config").set("Authorization", `Bearer ${token(owner)}`)
            .send({ backgroundRuns: { maxPerUser: 9 } })).status).toBe(403);

        const start = () => request(app).post("/v1/background-runs").set("Authorization", `Bearer ${token(owner)}`)
            .send({ prompt: "Un sito per una libreria indipendente a Bologna" });
        expect((await start()).status).toBe(201);
        expect((await start()).status).toBe(429);
        const list = await request(app).get("/v1/background-runs").set("Authorization", `Bearer ${token(owner)}`);
        expect(list.body.limits).toEqual({ maxPerUser: 3, active: 3 });
    });

    it("a superadmin inspecting the generated site leaves an audit row with the reason given", async () => {
        const db = await getDb();
        const admin = await db.collection("users").findOne({ email: "admin@example.com" });
        const adminToken = jwt.sign({ sub: admin!._id.toHexString(), roles: ["superadmin"] }, TEST_JWT_ACCESS_SECRET, { expiresIn: "1h" });
        const stored = await (await getDb()).collection("background_runs").findOne({ _id: runId as never });
        const snapshotId = stored!.outputs.snapshot.snapshotId as string;

        const res = await request(app)
            .get(`/v1/admin/projects/${projectId}/preview-snapshots/${snapshotId}`)
            .query({ reason: "  Segnalazione contenuto  " })
            .set("Authorization", `Bearer ${adminToken}`);
        expect(res.status).toBe(200);
        expect(res.body.snapshot.artifacts.html).toContain("Forno Rossi");

        let row: Record<string, unknown> | null = null;
        // The audit row is written without delaying the response: under a loaded full-suite run it
        // can land well after 500 ms, so wait up to 5 s for it.
        for (let i = 0; i < 100 && !row; i += 1) {
            row = await db.collection("admin_audit_logs").findOne({ action: "admin_viewed_project_snapshot", targetSnapshotId: snapshotId });
            if (!row) await new Promise((resolve) => setTimeout(resolve, 50));
        }
        expect(row?.metadata).toMatchObject({ reason: "Segnalazione contenuto" });
        expect(row?.targetUserId).toBe(owner);

        const tooLong = await request(app)
            .get(`/v1/admin/projects/${projectId}/preview-snapshots/${snapshotId}`)
            .query({ reason: "x".repeat(501) })
            .set("Authorization", `Bearer ${adminToken}`);
        expect(tooLong.status).toBe(400);
    });

    it("a site whose data waits for approval ends the run done, unpublished, with a notice to approve — never failed", async () => {
        const db = await getDb();
        const stored = await (await getDb()).collection("background_runs").findOne({ _id: runId as never });
        const snapshotId = stored!.outputs.snapshot.snapshotId as string;
        // The generated version reads a data collection the owner has not approved yet.
        await db.collection("preview_snapshots").updateOne({ _id: snapshotId as never }, {
            $set: {
                serviceManifest: {
                    version: "service-manifest-v2",
                    collections: [{
                        id: "events", label: "Eventi", seed: [{ key: "festa", values: [{ field: "title", value: "Festa" }] }],
                        fields: [{ id: "title", type: "text", label: "Titolo", required: true, indexed: false }],
                    }],
                },
            },
        });
        // Publishing again from scratch: no live site of this version, the step resumes.
        await db.collection("site_deployments").deleteMany({ projectId });
        await db.collection("system_notifications").deleteMany({ sourceEventType: "background_run_done" });
        await db.collection("background_runs").updateOne(
            { _id: runId as never },
            { $set: { status: "publishing", lease: null, finishedAt: null }, $unset: { "outputs.publish": "", error: "" } },
        );
        stubProvider();
        const journalBefore = await db.collection("prompt_execution_logs").countDocuments({ projectId });
        await runWorkerOnce();

        const run = (await getRun(runId)).body.run as BackgroundRunDto;
        expect(run.status).toBe("done");
        expect(run.error).toBeUndefined();
        expect(run.site).toBeUndefined();
        expect(run.publishHeld).toEqual({ code: "DATA_COLLECTIONS_NOT_APPROVED", snapshotId, collections: ["events"] });
        expect(run.transitions.filter((t) => t.phase === "failed")).toEqual([]);
        // Only publishing ran again: no new generation for this project.
        expect(await db.collection("prompt_execution_logs").countDocuments({ projectId })).toBe(journalBefore);
        // Rule Zero: nothing published, nothing created or imported without the owner.
        expect(await db.collection("site_deployments").countDocuments({ projectId })).toBe(0);
        expect(await db.collection("project_capabilities").countDocuments({ projectId, kind: "records" })).toBe(0);
        expect(await db.collection("project_records").countDocuments({ projectId })).toBe(0);

        const notices = await request(app).get("/v1/notifications").set("Authorization", `Bearer ${token(owner)}`);
        const notice = notices.body.notifications.find((n: { sourceEventType: string; metadata: { backgroundRunId?: string } }) =>
            n.sourceEventType === "background_run_done" && n.metadata.backgroundRunId === runId);
        expect(notice?.severity).toBe("info");
        expect(notice?.title).toMatch(/^Approva i dati per pubblicare/);
        expect(notice?.metadata.publishHeld).toBe("DATA_COLLECTIONS_NOT_APPROVED");
        expect(notice?.metadata.approveDataPath).toBe(`/workspace/${projectId}?conv=${run.conversationId}&approveData=${snapshotId}`);
        expect(notice?.metadata.publicUrl ?? null).toBeNull();

        // The deep link's dialog reads what waits for approval.
        const pending = await request(app).get(`/v1/projects/${projectId}/data/collections/pending?snapshotId=${snapshotId}`)
            .set("Authorization", `Bearer ${token(owner)}`).set("x-project-id", projectId);
        expect(pending.status).toBe(200);
        expect(pending.body.pending.collections.map((c: { id: string }) => c.id)).toEqual(["events"]);
    });

    describe("auto-mode with attachments", () => {
        let filer: string;
        let filerProject: string;
        let assetId: string;

        beforeAll(async () => {
            const db = await getDb();
            const oid = new ObjectId();
            await db.collection("users").insertOne({ _id: oid, email: "filer@example.com", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["user"], createdAt: new Date() });
            filer = oid.toHexString();
            const created = await request(app).post("/v1/projects").set("Authorization", `Bearer ${token(filer)}`).send({ name: "Con allegati" });
            filerProject = created.body.project.id;
            const { MongoProjectAssetRepository } = await import("../../../infra/repositories/MongoProjectAssetRepository");
            const asset = await new MongoProjectAssetRepository().create({
                projectId: filerProject, userId: filer, originalName: "listino.csv", storedFilename: "listino.csv",
                mimeType: "text/csv", fileSize: 120, source: "user_upload", scope: "project", useInProject: true,
            } as never);
            assetId = asset.id;
            // Its analysis is done (the upload pipeline wrote the context): the run does not wait.
            await db.collection("project_assets").updateOne({ _id: assetId as never }, { $set: { enrichmentTrace: {
                provenance: { enrichmentStatus: "ready", processingMs: 1, enrichmentModel: "test", enrichedAt: new Date().toISOString() },
                renderedFragment: "Listino del forno: 3 prodotti (pane, torta, crostata).",
            } } });
        });

        it("refuses another user's project, a file outside it, and files without a project", async () => {
            const start = (userId: string, body: object) => request(app).post("/v1/background-runs").set("Authorization", `Bearer ${token(userId)}`)
                .send({ prompt: "Un sito per il listino del forno", ...body });
            expect((await start(stranger, { projectId: filerProject, attachmentAssetIds: [assetId] })).status).toBe(404);
            const foreign = await start(filer, { projectId: filerProject, attachmentAssetIds: ["not-in-this-project"] });
            expect(foreign.status).toBe(400);
            expect(foreign.body.code).toBe("ATTACHMENT_NOT_FOUND");
            expect((await start(filer, { attachmentAssetIds: [assetId] })).status).toBe(400);
        });

        it("runs in the project the files were uploaded to and names them to classify and brief", async () => {
            const res = await request(app).post("/v1/background-runs").set("Authorization", `Bearer ${token(filer)}`)
                .send({ prompt: "Un sito per il listino del forno", projectId: filerProject, attachmentAssetIds: [assetId] });
            expect(res.status).toBe(201);
            expect(res.body.run.projectId).toBe(filerProject);
            const bodies: string[] = [];
            const spy = stubProvider();
            const stubbed = spy.getMockImplementation()!;
            spy.mockImplementation(async (input: unknown, init?: unknown) => {
                bodies.push(String((init as RequestInit | undefined)?.body ?? ""));
                return stubbed(input as never, init as never);
            });
            // Runs left queued by earlier tests come first (the test pool takes two at a time).
            let run = (await getRun(res.body.run.id, filer)).body.run as BackgroundRunDto;
            for (let round = 0; round < 6 && run.status !== "done" && run.status !== "failed"; round += 1) {
                await runWorkerOnce();
                run = (await getRun(res.body.run.id, filer)).body.run as BackgroundRunDto;
            }
            expect(run.error).toBeUndefined();
            expect(run.status).toBe("done");
            const vibeCalls = bodies.filter((body) => body.includes("listino.csv"));
            expect(vibeCalls.length).toBeGreaterThanOrEqual(2); // classify + prefill both see the file
        }, 120_000);
    });

    describe("a preset pinned at start (a generator's format wheel)", () => {
        let pinner: string;

        beforeAll(async () => {
            const oid = new ObjectId();
            await (await getDb()).collection("users").insertOne({ _id: oid, email: "pinner@example.com", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["user"], createdAt: new Date() });
            pinner = oid.toHexString();
        });

        const start = (body: object) => request(app).post("/v1/background-runs").set("Authorization", `Bearer ${token(pinner)}`)
            .send({ prompt: "Le slide della serata di gala del Forno Rossi", uiLanguage: "it", ...body });

        it("refuses an unknown preset, and a malformed one", async () => {
            const unknown = await start({ presetId: "no-such-preset" });
            expect(unknown.status).toBe(400);
            expect(unknown.body.code).toBe("UNKNOWN_PRESET");
            expect((await start({ presetId: "Not A Preset!" })).status).toBe(400);
        });

        it("sets it on the project and skips the classification call", async () => {
            const res = await start({ presetId: "slideshow" });
            expect(res.status).toBe(201);
            const projectId = res.body.run.projectId as string;
            const db = await getDb();
            expect((await db.collection("projects").findOne({ _id: new ObjectId(projectId) }))?.presetId).toBe("slideshow");

            const before = calls.vibe;
            stubProvider();
            let run = (await getRun(res.body.run.id, pinner)).body.run as BackgroundRunDto;
            for (let round = 0; round < 6 && run.status !== "done" && run.status !== "failed"; round += 1) {
                await runWorkerOnce();
                run = (await getRun(res.body.run.id, pinner)).body.run as BackgroundRunDto;
            }
            expect(run.error).toBeUndefined();
            expect(run.status).toBe("done");
            const stored = await db.collection("background_runs").findOne({ _id: res.body.run.id as never });
            expect(stored?.outputs.classification).toMatchObject({ templateId: "slideshow", skipped: true });
            // Only the brief asked a model before the generation: no classification call.
            expect(calls.vibe - before).toBe(1);
            expect((await db.collection("projects").findOne({ _id: new ObjectId(projectId) }))?.presetId).toBe("slideshow");
        }, 120_000);
    });

    describe("a guide project (KIOSK_MODE.md §9.1): its guidelines and brand reach the brief and the generation", () => {
        let kiosk: string;
        let guideId: string;
        const auth = () => `Bearer ${token(kiosk)}`;

        beforeAll(async () => {
            const oid = new ObjectId();
            await (await getDb()).collection("users").insertOne({ _id: oid, email: "kiosk@example.com", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["user"], createdAt: new Date() });
            kiosk = oid.toHexString();
            const guide = await request(app).post("/v1/projects").set("Authorization", auth()).send({ name: "Forno Rossi — linee guida" });
            guideId = guide.body.project.id;
            const moodboard = await request(app).put(`/v1/projects/${guideId}/moodboard`).set("Authorization", auth()).set("x-project-id", guideId)
                .send({ projectBrief: "Sempre la mascotte Briciola, un gattino panettiere", styleNotes: "Pixel art calda, mai neon" });
            expect(moodboard.status).toBe(200);
            const brand = await request(app).post(`/v1/projects/${guideId}/brand-assets`).set("Authorization", auth()).set("x-project-id", guideId)
                .send({ role: "brand_tagline", policy: "must_use", valueType: "text", textValue: "Il pane di quartiere dal 1952" });
            expect(brand.status).toBe(201);
        });

        it("refuses a guide of someone else, itself, and a guide of a guide", async () => {
            const own = await request(app).post("/v1/projects").set("Authorization", auth()).send({ name: "Un progetto" });
            const ownId = own.body.project.id as string;
            const patch = (id: string, parentProjectId: string | null, who = kiosk) => request(app).patch(`/v1/projects/${id}`)
                .set("Authorization", `Bearer ${token(who)}`).set("x-project-id", id).send({ parentProjectId });

            const foreign = await request(app).post("/v1/projects").set("Authorization", `Bearer ${token(stranger)}`).send({ name: "Non tuo" });
            expect((await patch(ownId, foreign.body.project.id)).body.code).toBe("GUIDE_NOT_FOUND");
            expect((await patch(ownId, ownId)).body.code).toBe("GUIDE_INVALID");

            const set = await patch(ownId, guideId);
            expect(set.status).toBe(200);
            expect(set.body.project.parentProjectId).toBe(guideId);
            // The guide now has a child: it cannot get a guide; the child cannot be a guide.
            expect((await patch(guideId, ownId)).body.code).toBe("GUIDE_NESTED");
            const grandchild = await request(app).post("/v1/projects").set("Authorization", auth()).send({ name: "Nipote", parentProjectId: ownId });
            expect(grandchild.body.code).toBe("GUIDE_NESTED");
            // Refused before the row exists: no orphan project.
            const names = (await request(app).get("/v1/projects").set("Authorization", auth())).body.projects.map((p: { name: string }) => p.name);
            expect(names).not.toContain("Nipote");

            const cleared = await patch(ownId, null);
            expect(cleared.status).toBe(200);
            expect(cleared.body.project.parentProjectId).toBeUndefined();
        });

        it("the prefill checks the guide before making a draft, and null clears it on the same draft", async () => {
            stubProvider();
            const db = await getDb();
            const drafts = async () => db.collection("projects").countDocuments({ ownerUserId: new ObjectId(kiosk), name: /^Vibe draft/ });
            const child = await request(app).post("/v1/projects").set("Authorization", auth()).send({ name: "Figlio", parentProjectId: guideId });
            const prefill = (body: Record<string, unknown>) => request(app).post("/v1/vibecore/prefill").set("Authorization", auth())
                .send({ prompt: "Un gioco arcade con i dolci che cadono", generationMode: "auto", uiLanguage: "it", variant: "proposal", ...body });

            const before = await drafts();
            const refused = await prefill({ parentProjectId: child.body.project.id });
            expect(refused.body.code).toBe("GUIDE_NESTED");
            expect(await drafts()).toBe(before);

            const first = await prefill({ parentProjectId: guideId });
            const draftId = first.body.projectId as string;
            expect(draftId).toBeTruthy();
            expect(await drafts()).toBe(before + 1);
            expect((await db.collection("projects").findOne({ _id: new ObjectId(draftId) }))?.parentProjectId).toBe(guideId);
            await prefill({ projectId: draftId, parentProjectId: null });
            expect((await db.collection("projects").findOne({ _id: new ObjectId(draftId) }))?.parentProjectId).toBeUndefined();
        });

        it("a run started with the guide: the brief and the generation carry its guidelines and its brand", async () => {
            const res = await request(app).post("/v1/background-runs").set("Authorization", auth())
                .send({ prompt: "Un gioco arcade per il forno, con i dolci che cadono dal cielo", uiLanguage: "it", parentProjectId: guideId });
            expect(res.status).toBe(201);
            const db = await getDb();
            expect((await db.collection("projects").findOne({ _id: new ObjectId(res.body.run.projectId) }))?.parentProjectId).toBe(guideId);

            const bodies: Array<{ stream: boolean; system: string }> = [];
            const spy = stubProvider();
            const stubbed = spy.getMockImplementation()!;
            spy.mockImplementation(async (input: unknown, init?: unknown) => {
                const raw = String((init as RequestInit | undefined)?.body ?? "");
                if (raw.includes("dolci che cadono") || raw.includes("Briciola")) {
                    const body = JSON.parse(raw) as { stream?: boolean; messages: Array<{ role: string; content: string }> };
                    bodies.push({ stream: body.stream === true, system: body.messages.filter((m) => m.role === "system").map((m) => m.content).join("\n") });
                }
                return stubbed(input as never, init as never);
            });
            let run = (await getRun(res.body.run.id, kiosk)).body.run as BackgroundRunDto;
            for (let round = 0; round < 6 && run.status !== "done" && run.status !== "failed"; round += 1) {
                await runWorkerOnce();
                run = (await getRun(res.body.run.id, kiosk)).body.run as BackgroundRunDto;
            }
            expect(run.error).toBeUndefined();
            expect(run.status).toBe("done");

            const brief = bodies.find((b) => !b.stream && b.system.includes("GUIDELINES"));
            expect(brief?.system).toContain("Sempre la mascotte Briciola");
            const generation = bodies.find((b) => b.stream);
            expect(generation?.system).toContain("## GUIDELINES");
            expect(generation?.system).toContain("Pixel art calda, mai neon");
            expect(generation?.system).toContain("Il pane di quartiere dal 1952");
            expect(generation?.system).toMatch(/\[MUST USE \/ Guide\]|Guide\]/);
        }, 120_000);

        // KIOSK_MODE.md §11: the kiosk is the guide of what is created in it. Its own brief, style and
        // brand win; its guide project fills what it leaves empty — through the one resolver.
        it("a run created in a kiosk inherits the kiosk's brief and brand, then its guide project's style", async () => {
            const created = await request(app).post("/v1/users/me/kiosks").set("Authorization", auth()).send({ slug: "sala-forno", title: "Sala del forno" });
            expect(created.status).toBe(201);
            const kioskId = created.body.kiosk.id as string;
            expect((await request(app).patch(`/v1/users/me/kiosks/${kioskId}`).set("Authorization", auth()).send({ guideProjectId: guideId })).status).toBe(200);
            // The Kiosk Hub's Brief e stile and brand, on the kiosk's own id (kiosk-aware routes).
            const brief = await request(app).put(`/v1/projects/${kioskId}/moodboard`).set("Authorization", auth()).set("x-project-id", kioskId)
                .send({ projectBrief: "Sala giochi del forno: protagonista il fornaio Gigi" });
            expect(brief.status).toBe(200);
            const brand = await request(app).post(`/v1/projects/${kioskId}/brand-assets`).set("Authorization", auth()).set("x-project-id", kioskId)
                .send({ role: "brand_tagline", policy: "must_use", valueType: "text", textValue: "Gioca col forno di Gigi" });
            expect(brand.status).toBe(201);

            const res = await request(app).post("/v1/background-runs").set("Authorization", auth())
                .send({ prompt: "Un gioco arcade nel kiosk, con le pagnotte da prendere al volo", uiLanguage: "it", kioskId });
            expect(res.status, JSON.stringify(res.body)).toBe(201);
            const db = await getDb();
            expect((await db.collection("projects").findOne({ _id: new ObjectId(res.body.run.projectId) }))?.parentProjectId).toBe(kioskId);

            const bodies: Array<{ stream: boolean; system: string }> = [];
            const spy = stubProvider();
            const stubbed = spy.getMockImplementation()!;
            spy.mockImplementation(async (input: unknown, init?: unknown) => {
                const raw = String((init as RequestInit | undefined)?.body ?? "");
                if (raw.includes("pagnotte") || raw.includes("Gigi")) {
                    const body = JSON.parse(raw) as { stream?: boolean; messages: Array<{ role: string; content: string }> };
                    bodies.push({ stream: body.stream === true, system: body.messages.filter((m) => m.role === "system").map((m) => m.content).join("\n") });
                }
                return stubbed(input as never, init as never);
            });
            let run = (await getRun(res.body.run.id, kiosk)).body.run as BackgroundRunDto;
            for (let round = 0; round < 6 && run.status !== "done" && run.status !== "failed"; round += 1) {
                await runWorkerOnce();
                run = (await getRun(res.body.run.id, kiosk)).body.run as BackgroundRunDto;
            }
            expect(run.error).toBeUndefined();
            expect(run.status).toBe("done");

            const briefCall = bodies.find((b) => !b.stream && b.system.includes("GUIDELINES"));
            expect(briefCall?.system).toContain('## GUIDELINES (from the guide project "Sala del forno")');
            expect(briefCall?.system).toContain("protagonista il fornaio Gigi");
            const generation = bodies.find((b) => b.stream);
            const guidelines = generation?.system.slice(generation.system.indexOf("## GUIDELINES")) ?? "";
            // The kiosk's brief wins over its guide project's; the guide project's style fills the rest.
            expect(guidelines).toContain("Brief: Sala giochi del forno: protagonista il fornaio Gigi");
            expect(guidelines).not.toContain("Sempre la mascotte Briciola");
            expect(guidelines).toContain("Style notes: Pixel art calda, mai neon");
            // Brand: the kiosk's tagline and its guide project's, both from the guide chain.
            expect(generation?.system).toContain("Gioca col forno di Gigi");
            expect(generation?.system).toContain("Il pane di quartiere dal 1952");
        }, 120_000);

        // Sorprendimi in a kiosk (owner report 2026-12-09): a kiosk guided by a social cooperative's
        // site proposed an unrelated idea. The proposal reads the kiosk's guidelines through the one
        // resolver, for the owner (the prefill, with the kiosk as guide) and for a guest (the kiosk's
        // draft), with the guide's concept and the rule that keeps the idea in its world.
        it("Sorprendimi in a kiosk with a guide project: the proposal carries the inherited brief, for the owner and for a guest", async () => {
            const { buildCanonicalGenerationBrief } = await import("../../prompting/buildCanonicalGenerationBrief");
            const { PROPOSAL_GUIDELINES_RULE } = await import("../../use-cases/VibePrefill");
            const caffe = await request(app).post("/v1/projects").set("Authorization", auth()).send({ name: "Caffè Solidale" });
            const caffeId = caffe.body.project.id as string;
            // A guide made with Vibe: its moodboard holds the structured brief of its own site, as the
            // Vibe flow writes it (longer than the Hub's 500-character field, so stored directly).
            const brief = buildCanonicalGenerationBrief({
                businessName: "Caffè Solidale",
                presetId: "landing",
                primaryGoal: "Raccogliere prenotazioni per il pranzo sospeso",
                projectSummary: "Un caffè di quartiere gestito da una cooperativa sociale, con uno sportello di aiuto solidale",
                audience: "Abitanti del quartiere e volontari",
                visualDirection: "Acquerelli caldi, carta riciclata",
                primaryCta: "Prenota un pranzo sospeso",
            } as never).content;
            expect((await request(app).put(`/v1/projects/${caffeId}/moodboard`).set("Authorization", auth()).set("x-project-id", caffeId).send({ projectBrief: "x" })).status).toBe(200);
            await (await getDb()).collection("project_moodboards").updateOne({ projectId: caffeId }, { $set: { projectBrief: brief } });
            const created = await request(app).post("/v1/users/me/kiosks").set("Authorization", auth()).send({ slug: "sala-caffe", title: "Sala del caffè" });
            const kioskId = created.body.kiosk.id as string;
            expect((await request(app).patch(`/v1/users/me/kiosks/${kioskId}`).set("Authorization", auth())
                .send({ guideProjectId: caffeId, settings: { access: "guests", functions: ["create", "surprise"] } })).status).toBe(200);

            const systems: string[] = [];
            const spy = stubProvider();
            const stubbed = spy.getMockImplementation()!;
            spy.mockImplementation(async (input: unknown, init?: unknown) => {
                const raw = String((init as RequestInit | undefined)?.body ?? "");
                if (raw.includes("pianeti")) {
                    const body = JSON.parse(raw) as { messages: Array<{ role: string; content: string }> };
                    systems.push(body.messages.filter((m) => m.role === "system").map((m) => m.content).join("\n"));
                }
                return stubbed(input as never, init as never);
            });
            const expectInherited = (system: string | undefined) => {
                expect(system).toContain('## GUIDELINES (from the guide project "Sala del caffè")');
                expect(system).toContain("Brand: Caffè Solidale");
                expect(system).toContain("cooperativa sociale, con uno sportello di aiuto solidale");
                expect(system).toContain("Abitanti del quartiere e volontari");
                expect(system).toContain(PROPOSAL_GUIDELINES_RULE);
                // The guide's own site stays there: its goal and its call to action.
                expect(system).not.toMatch(/pranzo sospeso/i);
            };

            // The owner, inside the kiosk (/k/{slug}): the prefill's proposal with the kiosk as guide.
            const owned = await request(app).post("/v1/vibecore/prefill").set("Authorization", auth())
                .send({ prompt: "Un gioco tra i pianeti", generationMode: "auto", uiLanguage: "it", variant: "proposal", parentProjectId: kioskId });
            expect(owned.status, JSON.stringify(owned.body)).toBe(200);
            expect((await (await getDb()).collection("projects").findOne({ _id: new ObjectId(owned.body.projectId) }))?.parentProjectId).toBe(kioskId);
            expectInherited(systems.at(-1));

            // A guest: the kiosk's generator composes the request; the draft has the kiosk as guide.
            const before = systems.length;
            const guest = await request(app).post("/v1/kiosks/sala-caffe/guest-proposals").set("Origin", "http://127.0.0.1")
                .send({ values: {}, seed: "un gioco tra i pianeti", uiLanguage: "it" });
            expect(guest.status, JSON.stringify(guest.body)).toBe(200);
            expect(systems.length).toBe(before + 1);
            expectInherited(systems.at(-1));
        }, 120_000);
    });
});
