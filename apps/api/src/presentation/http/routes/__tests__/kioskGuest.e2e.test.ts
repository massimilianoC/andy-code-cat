/**
 * E2E: the guest side of a kiosk (docs/specs/KIOSK_MODE.md §12.6 K3, K4). Real routes, real MongoDB
 * (MongoMemoryServer); the Guided prefill is replaced by a fake that writes one ledger row, and no
 * worker runs, so a run stays queued: what is checked is how it is started and refused.
 *
 * - The public read: the shelf of every game of the owner ("allGames"), the card fields only when on.
 * - Guest creation, the critical tier: every refusal (switches, paused, origin, media type, size,
 *   envelope, honeypot, preset, ticket, caps, rate limits), the monthly count reserved atomically and
 *   given back, the spending cap from the ledger rows carrying the kiosk (proposals count), pending
 *   versus immediate placement, the proposal's draft used only through its ticket and removed
 *   otherwise, the guest's progress view, and the owner's own creation inside the kiosk.
 */
import fs from "fs";
import os from "os";
import path from "path";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import express, { type Express } from "express";
import { ObjectId } from "mongodb";
import jwt from "jsonwebtoken";

const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "andy-kiosk-guest-"));
const APP_ORIGIN = "https://app.example.test";
process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = "test-access-secret-min-32-chars-!!xyz";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-min-32-chars-!!xy";
process.env.EXPORT_JWT_SECRET = "test-export-secret-min-32-chars-!!xyz";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/placeholder";
process.env.SILICONFLOW_API_KEY = "test-siliconflow-key";
process.env.STORAGE_ADAPTER = "local";
process.env.DATA_DIR = DATA_DIR;
process.env.CORS_ORIGIN = APP_ORIGIN;
process.env.BACKGROUND_RUN_MAX_PER_USER = "100";

// The Guided prefill, "proposal" variant: one paid call (a ledger row), then a title and a summary.
const prefill = vi.hoisted(() => ({ mode: "ok" as "ok" | "skip", calls: [] as Array<{ userId: string; projectId: string; prompt: string; variant?: string }> }));
vi.mock("../../../../composition/composeVibeEntryStages", async (importOriginal) => {
    const original = await importOriginal<typeof import("../../../../composition/composeVibeEntryStages")>();
    const { CostTransactionService } = await import("../../../../application/cost/CostTransactionService");
    const { ResourceType } = await import("../../../../domain/entities/CostTransaction");
    return {
        ...original,
        composeVibePrefillStage: () => ({
            async execute(input: { userId: string; projectId: string; prompt: string; variant?: string }) {
                prefill.calls.push(input);
                CostTransactionService.instance.record({ userId: input.userId, projectId: input.projectId, resourceType: ResourceType.LLM_BACKGROUND, providerCostUsd: 0.02 });
                if (prefill.mode === "skip") return { result: { skipped: true, draft: { businessName: "", projectSummary: "" } } };
                return { result: { skipped: false, draft: { businessName: "Gatto Spaziale", projectSummary: "Un gatto salta tra i pianeti." } } };
            },
        }),
    };
});

let mongod: MongoMemoryServer;
let app: Express;
/** The public kiosk routes with room for many starts from the one test IP. */
let guestApp: Express;

const owner = new ObjectId();
const stranger = new ObjectId();
const guide = new ObjectId().toHexString();
const newGame = new ObjectId().toHexString();       // published, leaderboard, newest
const oldGame = new ObjectId().toHexString();       // published long ago, no leaderboard
const deck = new ObjectId().toHexString();          // published, not a game
const unpublishedGame = new ObjectId().toHexString();
const pendingGame = new ObjectId().toHexString();   // published, waiting for approval
const PROMPT = "Create an original, complete browser videogame for the Andy Arcade console: a platformer with a cat.";
const DAY = 24 * 60 * 60 * 1000;

const auth = (id: ObjectId) => ({ Authorization: `Bearer ${jwt.sign({ sub: id.toHexString(), roles: ["user"] }, process.env.JWT_ACCESS_SECRET!, { expiresIn: "1h" })}` });

async function db() {
    const { getDb } = await import("../../../../infra/db/mongo");
    return getDb();
}

async function kiosks() {
    const { MongoKioskRepository } = await import("../../../../infra/repositories/MongoKioskRepository");
    return new MongoKioskRepository();
}

async function flushLedger() {
    const { CostTransactionService } = await import("../../../../application/cost/CostTransactionService");
    await CostTransactionService.instance.flush();
}

async function workerOnline() {
    const { MongoWorkerHeartbeat } = await import("../../../../infra/repositories/MongoWorkerHeartbeat");
    await new MongoWorkerHeartbeat().beat("test-worker");
}

async function publish(projectId: string, publishId: string, capabilities: string[], publishedAt: Date) {
    const snapshotId = `snap-${publishId}`;
    await (await db()).collection("preview_snapshots").insertOne({
        _id: snapshotId as never, projectId, conversationId: "c1", isActive: true, artifacts: { html: "<main>x</main>", css: "", js: "" }, createdAt: publishedAt,
        metadata: {
            artifactProfile: {
                version: "artifact-profile-v1", scannerVersion: 1, sdk: null, capabilities, forms: { managed: 0, unmanaged: 0 },
                pages: 0, bytes: { html: 1, css: 0, js: 0 }, counts: { fail: 0, warn: 0, info: 0 }, score: 100, diagnostics: [],
            },
        },
    });
    await (await db()).collection("site_deployments").insertOne({
        _id: `dep-${publishId}` as never, publishId, projectId, userId: owner.toHexString(), snapshotId, status: "live",
        url: `/p/${publishId}`, filesDeployed: ["index.html"], createdAt: publishedAt, updatedAt: publishedAt,
    });
}

function guestPost(target: Express, pathname: string, body: unknown, headers: Record<string, string> = {}) {
    return request(target).post(pathname).set({ Origin: APP_ORIGIN, ...headers }).send(body as object);
}

async function kioskDoc(slug: string) {
    return (await db()).collection("projects").findOne({ kind: "kiosk", "kiosk.slug": slug });
}

describe("kiosk guests", () => {
    let arcadeId: string;
    let salaId: string;

    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        process.env.MONGODB_URI = mongod.getUri();
        const { createApp } = await import("../../../../app");
        app = createApp();
        const { createKioskPublicRoutes } = await import("../kioskRoutes");
        guestApp = express();
        guestApp.use("/v1", createKioskPublicRoutes({ guestLimits: { proposalsPerIp: 1000, runsPerIp: 1000, perKiosk: 1000, windowMs: 60_000 } }));

        const database = await db();
        const now = new Date();
        await database.collection("users").insertMany([
            { _id: owner, email: "owner@example.test", firstName: "Ada", lastName: "Lovelace", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["user"], createdAt: now },
            { _id: stranger, email: "stranger@example.test", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["user"], createdAt: now },
        ]);
        await database.collection("projects").insertMany([
            { _id: new ObjectId(guide), ownerUserId: owner, name: "Brand guide", createdAt: now },
            { _id: new ObjectId(newGame), ownerUserId: owner, name: "Neon Cat", presetId: "videogame", createdAt: new Date(now.getTime() - DAY), siteMeta: { synopsis: "Jump.", tags: ["platform"], source: "brief", updatedAt: now } },
            { _id: new ObjectId(oldGame), ownerUserId: owner, name: "Old Snake", presetId: "videogame", createdAt: new Date(now.getTime() - 60 * DAY) },
            { _id: new ObjectId(deck), ownerUserId: owner, name: "Pitch deck", presetId: "slides", createdAt: now },
            { _id: new ObjectId(unpublishedGame), ownerUserId: owner, name: "Draft game", presetId: "videogame", createdAt: now },
            { _id: new ObjectId(pendingGame), ownerUserId: owner, name: "Guest game", presetId: "videogame", createdAt: now },
        ]);
        await publish(newGame, "aa11bb22", ["arcade", "leaderboard"], new Date(now.getTime() - DAY));
        await publish(oldGame, "cc33dd44", ["arcade"], new Date(now.getTime() - 60 * DAY));
        await publish(deck, "ee55ff66", ["ui"], now);
        await publish(pendingGame, "gg77hh88", ["arcade"], now);
        await database.collection("leaderboard_scores").insertOne({ ownerUserId: owner.toHexString(), projectId: newGame, boardId: "default", player: "ADA", score: 900, createdAt: now });
        await database.collection("cost_transactions").insertOne({
            txId: "TX-1", userId: owner.toHexString(), actorUserId: owner.toHexString(), projectId: newGame, resourceType: "llm_background",
            providerCostUsd: 0, providerCostEur: 0.5, infraCostEur: 0, platformMarkupEur: 0, totalEur: 0.5, ratesSnapshot: {}, units: {}, sourceRef: {}, meta: {}, status: "settled", createdAt: now,
        });

        const repo = await kiosks();
        // Arcade, the default kiosk, given an address: every game of the owner.
        const arcade = await repo.ensureDefault(owner.toHexString(), "Arcade");
        arcadeId = arcade.id;
        await repo.update(arcade.id, owner.toHexString(), { slug: "arcade-ada", itemIds: [deck], settings: { cardFields: [] } });
        await (await db()).collection("projects").updateOne({ _id: new ObjectId(arcade.id) }, { $set: { "kiosk.pendingItemIds": [pendingGame] } });
        // A hand-picked kiosk where guests create.
        const sala = await repo.create({ ownerUserId: owner.toHexString(), slug: "sala-giochi", title: "Sala giochi" });
        salaId = sala.id;
        await repo.update(sala.id, owner.toHexString(), {
            guideProjectId: guide,
            itemIds: [newGame],
            settings: { access: "guests", functions: ["leaderboards", "surprise", "create", "controls"], guestMonthlyCreations: 2, guestMonthlySpendCapEur: 100 },
        });
    }, 60_000);

    afterAll(async () => {
        const { closeDb } = await import("../../../../infra/db/mongo");
        await closeDb();
        await mongod?.stop();
        fs.rmSync(DATA_DIR, { recursive: true, force: true });
    });

    describe("public read", () => {
        it("shows every published game of the owner on an allGames shelf, newest first, never a pending one", async () => {
            const res = await request(app).get("/v1/kiosks/arcade-ada");
            expect(res.status).toBe(200);
            expect(res.body.kiosk.items.map((item: { projectId: string }) => item.projectId)).toEqual([newGame, oldGame]);
            expect(res.body.kiosk.experience).toMatchObject({ view: "arcade", guestCanCreate: false, cardFields: [] });
        });

        it("sends no optional card field when the kiosk shows none", async () => {
            const res = await request(app).get("/v1/kiosks/arcade-ada");
            for (const item of res.body.kiosk.items) {
                expect(Object.keys(item).sort()).toEqual(["coverUrl", "leaderboard", "projectId", "publicUrl", "synopsis", "tags", "title"]);
            }
        });

        it("sends author, date, record, NUOVO and cost when they are on", async () => {
            await (await kiosks()).update(arcadeId, owner.toHexString(), { settings: { cardFields: ["author", "date", "record", "newBadge", "cost"] } });
            const res = await request(app).get("/v1/kiosks/arcade-ada");
            const [fresh, old] = res.body.kiosk.items;
            expect(fresh).toMatchObject({ projectId: newGame, author: "Ada Lovelace", record: { player: "ADA", score: 900 }, isNew: true, costEur: 0.5 });
            expect(Date.parse(fresh.publishedAt)).toBeGreaterThan(0);
            // No leaderboard: no record field at all; old: not new; never the owner's e-mail.
            expect(old).not.toHaveProperty("record");
            expect(old).toMatchObject({ isNew: false, costEur: 0 });
            expect(JSON.stringify(res.body)).not.toContain("owner@example.test");
        });

        it("takes scores for the games of an allGames shelf, never for a pending item", async () => {
            expect((await guestPost(app, `/v1/kiosks/arcade-ada/items/${newGame}/scores`, { player: "BOB", score: 10 })).status).toBe(201);
            expect((await guestPost(app, `/v1/kiosks/arcade-ada/items/${pendingGame}/scores`, { player: "BOB", score: 10 })).status).toBe(404);
            expect((await guestPost(app, `/v1/kiosks/arcade-ada/items/${deck}/scores`, { player: "BOB", score: 10 })).status).toBe(404);
        });
    });

    describe("guest creation refusals", () => {
        const proposal = { values: { genre: "maze" }, seed: "" };
        const run = { prompt: PROMPT };

        it("refuses where guests may not create, or Sorprendimi is off, before any work", async () => {
            const offProposal = await guestPost(guestApp, "/v1/kiosks/arcade-ada/guest-proposals", proposal);
            expect(offProposal.status).toBe(403);
            expect(offProposal.body.code).toBe("KIOSK_GUEST_CREATION_OFF");
            expect((await guestPost(guestApp, "/v1/kiosks/arcade-ada/guest-runs", run)).body.code).toBe("KIOSK_GUEST_CREATION_OFF");
            expect((await guestPost(guestApp, "/v1/kiosks/nobody-here/guest-runs", run)).status).toBe(404);

            await (await kiosks()).update(salaId, owner.toHexString(), { settings: { functions: ["create"] } });
            const noSurprise = await guestPost(guestApp, "/v1/kiosks/sala-giochi/guest-proposals", proposal);
            expect(noSurprise.status).toBe(403);
            expect(noSurprise.body.code).toBe("KIOSK_GUEST_SURPRISE_OFF");
            await (await kiosks()).update(salaId, owner.toHexString(), { settings: { functions: ["leaderboards", "surprise", "create", "controls"] } });

            await (await kiosks()).update(salaId, owner.toHexString(), { status: "paused" });
            expect((await guestPost(guestApp, "/v1/kiosks/sala-giochi/guest-runs", run)).status).toBe(404);
            await (await kiosks()).update(salaId, owner.toHexString(), { status: "active" });
            expect(prefill.calls).toEqual([]);
            expect(await (await db()).collection("background_runs").countDocuments({})).toBe(0);
        });

        it("refuses another origin, other media types, large bodies, bad envelopes and unknown fields", async () => {
            const target = "/v1/kiosks/sala-giochi/guest-runs";
            expect((await request(guestApp).post(target).send(run)).body.code).toBe("KIOSK_ORIGIN_REFUSED");
            expect((await guestPost(guestApp, target, run, { Origin: "https://evil.example" })).body.code).toBe("KIOSK_ORIGIN_REFUSED");
            expect((await guestPost(guestApp, target, run, { Origin: "null" })).status).toBe(403);
            const text = await request(guestApp).post(target).set({ Origin: APP_ORIGIN, "Content-Type": "text/plain" }).send("prompt");
            expect(text.status).toBe(415);
            const huge = await guestPost(guestApp, target, { prompt: "x".repeat(20_000) });
            expect(huge.status).toBe(413);
            expect((await guestPost(guestApp, target, { prompt: "x".repeat(7000) })).body.code).toBe("KIOSK_GUEST_INVALID");
            expect((await guestPost(guestApp, target, { ...run, projectId: newGame })).body.code).toBe("KIOSK_GUEST_INVALID");
            expect((await guestPost(guestApp, target, { ...run, generationMode: "website" })).body.code).toBe("KIOSK_GUEST_INVALID");
            expect((await guestPost(guestApp, "/v1/kiosks/sala-giochi/guest-proposals", { values: {}, seed: "", prompt: "free text" })).body.code).toBe("KIOSK_GUEST_INVALID");
            expect(await (await db()).collection("background_runs").countDocuments({})).toBe(0);
        });

        it("answers a filled honeypot as accepted and does nothing", async () => {
            const res = await guestPost(guestApp, "/v1/kiosks/sala-giochi/guest-runs", { ...run, hp: "http://spam" });
            expect(res.status).toBe(202);
            expect((await guestPost(guestApp, "/v1/kiosks/sala-giochi/guest-proposals", { ...proposal, hp: "x" })).status).toBe(202);
            expect(await (await db()).collection("background_runs").countDocuments({})).toBe(0);
            expect(prefill.calls).toEqual([]);
        });

        it("refuses a preset that is not one of the kiosk generator's format row, and a bad ticket", async () => {
            const preset = await guestPost(guestApp, "/v1/kiosks/sala-giochi/guest-runs", { ...run, presetId: "website" });
            expect(preset.status).toBe(400);
            expect(preset.body.code).toBe("KIOSK_GUEST_PRESET_REFUSED");
            const forged = await guestPost(guestApp, "/v1/kiosks/sala-giochi/guest-runs", { ...run, proposalTicket: "eyJrIjoicHJvcG9zYWwifQ.c2lnbmF0dXJlLWZvcmdlZA" });
            expect(forged.body.code).toBe("KIOSK_GUEST_TICKET_INVALID");
            expect(await (await db()).collection("background_runs").countDocuments({})).toBe(0);
        });

        it("gives the creation back when the start is refused (no worker)", async () => {
            const res = await guestPost(guestApp, "/v1/kiosks/sala-giochi/guest-runs", run);
            expect(res.status).toBe(503);
            expect((await kioskDoc("sala-giochi"))?.kiosk.guestUsage?.creations).toBe(0);
            expect(await (await db()).collection("background_runs").countDocuments({})).toBe(0);
        });
    });

    describe("guest creation", () => {
        let proposalTicket: string;
        let draftId: string;
        let runId: string;
        let runTicket: string;

        it("writes Andy's proposal as the owner, on a tracked draft, with every ledger row charged to the kiosk", async () => {
            const res = await guestPost(guestApp, "/v1/kiosks/sala-giochi/guest-proposals", { values: { genre: "maze", hero: "robot-chef", twist: "not-an-option" }, seed: "un gatto in biblioteca", uiLanguage: "it" });
            expect(res.status).toBe(200);
            expect(res.body.proposal).toMatchObject({ title: "Gatto Spaziale", summary: "Un gatto salta tra i pianeti." });
            proposalTicket = res.body.proposal.ticket;
            const call = prefill.calls.at(-1)!;
            expect(call.userId).toBe(owner.toHexString());
            // The generator engine's request: the drawn reels and the guest's text as the seed.
            expect(call.prompt).toContain("a maze chase");
            expect(call.prompt).toContain("Player's own idea: un gatto in biblioteca");
            expect(call.prompt).toContain("Write the title and the summary in Italian.");
            draftId = call.projectId;
            const draft = await (await db()).collection("projects").findOne({ _id: new ObjectId(draftId) });
            expect(draft?.name).toMatch(/^Vibe draft — /);
            expect(draft?.parentProjectId).toBe(guide);
            expect((await kioskDoc("sala-giochi"))?.kiosk.guestDrafts.map((d: { projectId: string }) => d.projectId)).toEqual([draftId]);
            await flushLedger();
            const row = await (await db()).collection("cost_transactions").findOne({ projectId: draftId });
            expect(row).toMatchObject({ userId: owner.toHexString(), kioskId: salaId });
        });

        it("reuses the draft for the next proposal with the ticket", async () => {
            const res = await guestPost(guestApp, "/v1/kiosks/sala-giochi/guest-proposals", { values: {}, seed: "", proposalTicket });
            expect(res.status).toBe(200);
            expect(prefill.calls.at(-1)!.projectId).toBe(draftId);
            proposalTicket = res.body.proposal.ticket;
            expect((await kioskDoc("sala-giochi"))?.kiosk.guestDrafts).toHaveLength(1);
        });

        it("starts the owner's run on the proposal's draft, as a guest run of the kiosk, waiting for approval", async () => {
            await workerOnline();
            const res = await guestPost(guestApp, "/v1/kiosks/sala-giochi/guest-runs", { prompt: PROMPT, uiLanguage: "it", proposalTicket });
            expect(res.status).toBe(201);
            expect(res.body.run).toMatchObject({ awaitsApproval: true });
            runId = res.body.run.runId;
            runTicket = res.body.run.ticket;
            const stored = await (await db()).collection("background_runs").findOne({ _id: runId as never });
            expect(stored).toMatchObject({ userId: owner.toHexString(), projectId: draftId, origin: { kioskId: salaId, guest: true } });
            expect(stored?.input).toMatchObject({ generationMode: "auto", prompt: PROMPT });
            const sala = await kioskDoc("sala-giochi");
            expect(sala?.kiosk.pendingItemIds).toEqual([draftId]);
            expect(sala?.kiosk.itemIds).toEqual([newGame]);
            expect(sala?.kiosk.guestDrafts).toEqual([]);
            expect(sala?.kiosk.guestUsage).toMatchObject({ creations: 1 });
            // Nothing pending is shown to guests.
            expect((await request(app).get("/v1/kiosks/sala-giochi")).body.kiosk.items.map((i: { projectId: string }) => i.projectId)).toEqual([newGame]);
        });

        it("never lets a ticket start a second run", async () => {
            const again = await guestPost(guestApp, "/v1/kiosks/sala-giochi/guest-runs", { prompt: PROMPT, proposalTicket });
            expect(again.body.code).toBe("KIOSK_GUEST_TICKET_INVALID");
            expect((await kioskDoc("sala-giochi"))?.kiosk.guestUsage).toMatchObject({ creations: 1 });
        });

        it("shows the run's progress only with its own ticket", async () => {
            const res = await request(app).get(`/v1/kiosks/sala-giochi/guest-runs/${runId}?ticket=${encodeURIComponent(runTicket)}`);
            expect(res.status).toBe(200);
            expect(res.body.run).toEqual({ runId, phase: "working" });
            expect((await request(app).get(`/v1/kiosks/sala-giochi/guest-runs/${runId}?ticket=${encodeURIComponent(proposalTicket)}`)).status).toBe(404);
            expect((await request(app).get(`/v1/kiosks/sala-giochi/guest-runs/${runId}`)).status).toBe(404);
            expect((await request(app).get(`/v1/kiosks/arcade-ada/guest-runs/${runId}?ticket=${encodeURIComponent(runTicket)}`)).status).toBe(404);
            await (await db()).collection("background_runs").updateOne({ _id: runId as never }, { $set: { status: "done" } });
            const done = await request(app).get(`/v1/kiosks/sala-giochi/guest-runs/${runId}?ticket=${encodeURIComponent(runTicket)}`);
            expect(done.body.run.phase).toBe("awaitingApproval");
            expect(JSON.stringify(done.body)).not.toMatch(/prompt|cost|owner/i);
        });

        it("puts the item on the shelf at once in the immediate publish mode, then stops at the monthly count", async () => {
            await (await kiosks()).update(salaId, owner.toHexString(), { settings: { publishMode: "immediate" } });
            const res = await guestPost(guestApp, "/v1/kiosks/sala-giochi/guest-runs", { prompt: PROMPT });
            expect(res.status).toBe(201);
            expect(res.body.run.awaitsApproval).toBe(false);
            const stored = await (await db()).collection("background_runs").findOne({ _id: res.body.run.runId });
            expect(stored?.projectId).not.toBe(draftId);
            expect((await kioskDoc("sala-giochi"))?.kiosk.itemIds).toEqual([newGame, stored?.projectId]);
            // A run's project is the owner's, with the kiosk's guide.
            expect((await (await db()).collection("projects").findOne({ _id: new ObjectId(stored!.projectId) }))?.parentProjectId).toBe(guide);

            const over = await guestPost(guestApp, "/v1/kiosks/sala-giochi/guest-runs", { prompt: PROMPT });
            expect(over.status).toBe(429);
            expect(over.body.code).toBe("KIOSK_GUEST_QUOTA_REACHED");
            expect(await (await db()).collection("background_runs").countDocuments({ "origin.guest": true })).toBe(2);
        });

        it("stops at the monthly spending cap, read from the ledger rows of the kiosk (proposals included)", async () => {
            await (await kiosks()).update(salaId, owner.toHexString(), { settings: { guestMonthlyCreations: 50, guestMonthlySpendCapEur: 0.01 } });
            await flushLedger();
            const proposal = await guestPost(guestApp, "/v1/kiosks/sala-giochi/guest-proposals", { values: {}, seed: "" });
            expect(proposal.status).toBe(429);
            expect(proposal.body.code).toBe("KIOSK_GUEST_SPEND_CAP_REACHED");
            const started = await guestPost(guestApp, "/v1/kiosks/sala-giochi/guest-runs", { prompt: PROMPT });
            expect(started.body.code).toBe("KIOSK_GUEST_SPEND_CAP_REACHED");
            expect((await kioskDoc("sala-giochi"))?.kiosk.guestUsage).toMatchObject({ creations: 2 });
            await (await kiosks()).update(salaId, owner.toHexString(), { settings: { guestMonthlySpendCapEur: 100 } });
        });

        it("removes a draft when Andy's proposal fails, and a draft no run took when its ticket expires", async () => {
            prefill.mode = "skip";
            const failed = await guestPost(guestApp, "/v1/kiosks/sala-giochi/guest-proposals", { values: {}, seed: "" });
            prefill.mode = "ok";
            expect(failed.status).toBe(503);
            expect(failed.body.code).toBe("KIOSK_GUEST_PROPOSAL_FAILED");
            const failedDraft = prefill.calls.at(-1)!.projectId;
            expect((await (await db()).collection("projects").findOne({ _id: new ObjectId(failedDraft) }))?.deletedAt).toBeInstanceOf(Date);

            const ok = await guestPost(guestApp, "/v1/kiosks/sala-giochi/guest-proposals", { values: {}, seed: "" });
            expect(ok.status).toBe(200);
            const abandoned = prefill.calls.at(-1)!.projectId;
            await (await db()).collection("projects").updateOne({ _id: new ObjectId(salaId) }, { $set: { "kiosk.guestDrafts.0.expiresAt": new Date(Date.now() - 1000) } });
            // The kiosk's next read sweeps it.
            await request(app).get("/v1/kiosks/sala-giochi");
            await vi.waitFor(async () => {
                expect((await (await db()).collection("projects").findOne({ _id: new ObjectId(abandoned) }))?.deletedAt).toBeInstanceOf(Date);
            }, { timeout: 5000 });
            expect((await kioskDoc("sala-giochi"))?.kiosk.guestDrafts).toEqual([]);
            // Its ticket no longer starts anything.
            const late = await guestPost(guestApp, "/v1/kiosks/sala-giochi/guest-runs", { prompt: PROMPT, proposalTicket: ok.body.proposal.ticket });
            expect(late.body.code).toBe("KIOSK_GUEST_TICKET_INVALID");
            // No live "Vibe draft" is left in the owner's projects.
            expect(await (await db()).collection("projects").countDocuments({ ownerUserId: owner, name: /^Vibe draft/, deletedAt: { $exists: false }, _id: { $ne: new ObjectId(draftId) } })).toBe(0);
        });

        it("reserves the monthly count atomically under concurrent starts", async () => {
            const repo = await kiosks();
            const month = new Date().toISOString().slice(0, 7);
            await (await db()).collection("projects").updateOne({ _id: new ObjectId(salaId) }, { $unset: { "kiosk.guestUsage": "" } });
            const taken = await Promise.all(Array.from({ length: 12 }, () => repo.reserveGuestCreation(salaId, month, 3)));
            expect(taken.filter(Boolean)).toHaveLength(3);
            expect((await kioskDoc("sala-giochi"))?.kiosk.guestUsage).toEqual({ month, creations: 3 });
            await repo.releaseGuestCreation(salaId, month);
            expect((await kioskDoc("sala-giochi"))?.kiosk.guestUsage).toEqual({ month, creations: 2 });
            // A new month starts from zero.
            expect(await repo.reserveGuestCreation(salaId, "2099-01", 1)).toBe(true);
            expect((await kioskDoc("sala-giochi"))?.kiosk.guestUsage).toEqual({ month: "2099-01", creations: 1 });
        });
    });

    describe("rate limits", () => {
        it("limits proposals and runs per IP and per kiosk, before any work", async () => {
            const { createKioskPublicRoutes } = await import("../kioskRoutes");
            const perIp = express();
            perIp.use("/v1", createKioskPublicRoutes({ guestLimits: { proposalsPerIp: 1, runsPerIp: 1, perKiosk: 1000, windowMs: 60_000 } }));
            await guestPost(perIp, "/v1/kiosks/sala-giochi/guest-runs", { prompt: "x" });
            const limited = await guestPost(perIp, "/v1/kiosks/sala-giochi/guest-runs", { prompt: "x" });
            expect(limited.status).toBe(429);
            expect(limited.body.code).toBe("KIOSK_RATE_LIMITED");
            await guestPost(perIp, "/v1/kiosks/sala-giochi/guest-proposals", { values: {}, seed: "", hp: "x" });
            expect((await guestPost(perIp, "/v1/kiosks/sala-giochi/guest-proposals", { values: {}, seed: "" })).status).toBe(429);

            const perKiosk = express();
            perKiosk.use("/v1", createKioskPublicRoutes({ guestLimits: { proposalsPerIp: 1000, runsPerIp: 1000, perKiosk: 1, windowMs: 60_000 } }));
            await guestPost(perKiosk, "/v1/kiosks/sala-giochi/guest-runs", { prompt: "x" });
            expect((await guestPost(perKiosk, "/v1/kiosks/sala-giochi/guest-proposals", { values: {}, seed: "" })).status).toBe(429);
            // Another kiosk keeps its own budget.
            expect((await guestPost(perKiosk, "/v1/kiosks/arcade-ada/guest-runs", { prompt: "x" })).status).not.toBe(429);
        });
    });

    describe("the owner inside their own kiosk", () => {
        it("starts the normal run with the kiosk as origin and its guide, without the guest caps", async () => {
            await (await kiosks()).update(salaId, owner.toHexString(), { settings: { guestMonthlyCreations: 0 } });
            const res = await request(app).post("/v1/background-runs").set(auth(owner)).send({ prompt: PROMPT, kioskId: salaId });
            expect(res.status).toBe(201);
            const stored = await (await db()).collection("background_runs").findOne({ _id: res.body.run.id });
            expect(stored?.origin).toEqual({ kioskId: salaId, editorUserId: owner.toHexString() });
            expect((await (await db()).collection("projects").findOne({ _id: new ObjectId(stored!.projectId) }))?.parentProjectId).toBe(guide);
            expect((await kioskDoc("sala-giochi"))?.kiosk.itemIds).toContain(stored!.projectId);
            // Someone else's kiosk is not found.
            const foreign = await request(app).post("/v1/background-runs").set(auth(stranger)).send({ prompt: PROMPT, kioskId: salaId });
            expect(foreign.status).toBe(404);
        });

        it("charges every ledger row written inside a kiosk run to the kiosk", async () => {
            const { runWithCostAttribution } = await import("../../../../application/cost/costAttribution");
            const { CostTransactionService } = await import("../../../../application/cost/CostTransactionService");
            const { ResourceType } = await import("../../../../domain/entities/CostTransaction");
            const row = await runWithCostAttribution({ kioskId: salaId, actorUserId: owner.toHexString() }, () =>
                CostTransactionService.instance.recordAsync({ userId: owner.toHexString(), projectId: newGame, resourceType: ResourceType.LLM_BACKGROUND, providerCostUsd: 0.01 }));
            expect(row).toMatchObject({ kioskId: salaId, actorUserId: owner.toHexString() });
            const outside = await CostTransactionService.instance.recordAsync({ userId: owner.toHexString(), projectId: newGame, resourceType: ResourceType.LLM_BACKGROUND, providerCostUsd: 0.01 });
            expect(outside.kioskId).toBeUndefined();
        });
    });
});
