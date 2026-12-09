/**
 * E2E: the Kiosk Hub's project sections (docs/specs/KIOSK_MODE.md §11, "Hub project sections").
 * Real app, real MongoDB.
 *
 * - A kiosk is a project (§12.4): its owner reads and writes its brief and style, its brand, its
 *   media and cover, its analytics and its costs through the project routes, which accept a kiosk
 *   explicitly (kiosk-aware sandbox). Another account gets 403 on each.
 * - The artifact guard holds: reading the kiosk as a project, the workspace, image generation,
 *   publish and export answer 403 on a kiosk.
 * - The kiosk page's beacon counts visits and plays on the same anonymous counters as a site's.
 * - Costi: the rows carrying the kiosk's id, and the month against the guests' caps.
 */
import fs from "fs";
import os from "os";
import path from "path";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import type { Express } from "express";
import { ObjectId } from "mongodb";
import jwt from "jsonwebtoken";

const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "andy-kiosk-sections-"));
process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = "test-access-secret-min-32-chars-!!xyz";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-min-32-chars-!!xy";
process.env.EXPORT_JWT_SECRET = "test-export-secret-min-32-chars-!!xyz";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/placeholder";
process.env.STORAGE_ADAPTER = "local";
process.env.DATA_DIR = DATA_DIR;
process.env.CORS_ORIGIN = "https://app.example.test";

const APP_ORIGIN = "https://app.example.test";
const BROWSER_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";
// A 1×1 PNG.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

let mongod: MongoMemoryServer;
let app: Express;

const owner = new ObjectId();
const stranger = new ObjectId();
const game = new ObjectId().toHexString();         // on the kiosk's shelf, published
const pendingGame = new ObjectId().toHexString();  // a guest creation waiting for approval
const rejectedGame = new ObjectId().toHexString(); // a guest creation the owner rejected
const approvedGame = new ObjectId().toHexString(); // a guest creation on the shelf
const artifact = new ObjectId().toHexString();     // an ordinary project of the owner

const auth = (id: ObjectId) => ({ Authorization: `Bearer ${jwt.sign({ sub: id.toHexString(), roles: ["user"] }, process.env.JWT_ACCESS_SECRET!, { expiresIn: "1h" })}` });

async function db() {
    const { getDb } = await import("../../../../infra/db/mongo");
    return getDb();
}

async function publish(projectId: string) {
    const now = new Date();
    await (await db()).collection("preview_snapshots").insertOne({
        _id: `snap-${projectId}` as never, projectId, conversationId: "c1", isActive: true,
        artifacts: { html: "<main>game</main>", css: "", js: "" }, createdAt: now,
    });
    await (await db()).collection("site_deployments").insertOne({
        _id: `dep-${projectId}` as never, publishId: `g${projectId.slice(-8)}`, projectId, userId: owner.toHexString(),
        snapshotId: `snap-${projectId}`, status: "live", url: "/p/x", filesDeployed: ["index.html"], createdAt: now, updatedAt: now,
    });
}

describe("Kiosk Hub project sections", () => {
    let kioskId: string;
    const as = (who: ObjectId, id = kioskId) => ({ ...auth(who), "x-project-id": id });

    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        process.env.MONGODB_URI = mongod.getUri();
        const { createApp } = await import("../../../../app");
        app = createApp();
        const database = await db();
        const now = new Date();
        await database.collection("users").insertMany([
            { _id: owner, email: "owner@example.test", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["user"], createdAt: now },
            { _id: stranger, email: "stranger@example.test", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["user"], createdAt: now },
        ]);
        await database.collection("projects").insertMany([
            { _id: new ObjectId(game), ownerUserId: owner, name: "Gatto astronauta", presetId: "videogame", createdAt: now },
            { _id: new ObjectId(pendingGame), ownerUserId: owner, name: "In attesa", presetId: "videogame", createdAt: now },
            { _id: new ObjectId(rejectedGame), ownerUserId: owner, name: "Rifiutato", presetId: "videogame", createdAt: now },
            { _id: new ObjectId(approvedGame), ownerUserId: owner, name: "Approvato", presetId: "videogame", createdAt: now },
            { _id: new ObjectId(artifact), ownerUserId: owner, name: "Un sito", presetId: "landing", createdAt: now },
        ]);
        const created = await request(app).post("/v1/users/me/kiosks").set(auth(owner)).send({ slug: "sala-sezioni", title: "Sala sezioni" });
        expect(created.status).toBe(201);
        kioskId = created.body.kiosk.id;
        expect((await request(app).patch(`/v1/users/me/kiosks/${kioskId}`).set(auth(owner)).send({ itemIds: [game, approvedGame] })).status).toBe(200);
        await publish(game);
    }, 60_000);

    afterAll(async () => {
        const { closeDb } = await import("../../../../infra/db/mongo");
        await closeDb();
        await mongod?.stop();
        fs.rmSync(DATA_DIR, { recursive: true, force: true });
    });

    describe("Brief e stile and brand", () => {
        it("the owner reads and writes the kiosk's brief and style; another account cannot", async () => {
            const put = await request(app).put(`/v1/projects/${kioskId}/moodboard`).set(as(owner))
                .send({ projectBrief: "Sala giochi della biblioteca", styleNotes: "Colori pastello", visualTags: [] });
            expect(put.status).toBe(200);
            const read = await request(app).get(`/v1/projects/${kioskId}/moodboard`).set(as(owner));
            expect(read.status).toBe(200);
            expect(read.body.moodboard ?? read.body).toMatchObject({ projectBrief: "Sala giochi della biblioteca", styleNotes: "Colori pastello" });

            expect((await request(app).get(`/v1/projects/${kioskId}/moodboard`).set(as(stranger))).status).toBe(403);
            expect((await request(app).put(`/v1/projects/${kioskId}/moodboard`).set(as(stranger)).send({ projectBrief: "no" })).status).toBe(403);
        });

        it("the owner adds and lists the kiosk's brand assets; another account cannot", async () => {
            const added = await request(app).post(`/v1/projects/${kioskId}/brand-assets`).set(as(owner))
                .send({ role: "brand_tagline", policy: "must_use", valueType: "text", textValue: "Leggi, gioca, crea" });
            expect(added.status).toBe(201);
            const list = await request(app).get(`/v1/projects/${kioskId}/brand-assets`).set(as(owner));
            expect(list.status).toBe(200);
            expect(JSON.stringify(list.body)).toContain("Leggi, gioca, crea");

            expect((await request(app).get(`/v1/projects/${kioskId}/brand-assets`).set(as(stranger))).status).toBe(403);
            expect((await request(app).post(`/v1/projects/${kioskId}/brand-assets`).set(as(stranger))
                .send({ role: "brand_tagline", policy: "must_use", valueType: "text", textValue: "no" })).status).toBe(403);
        });
    });

    describe("Media", () => {
        it("the owner uploads an image, lists it and makes it the kiosk's cover, shown on the kiosk", async () => {
            const uploaded = await request(app).post(`/v1/projects/${kioskId}/assets`).set(as(owner))
                .attach("file", PNG, { filename: "copertina.png", contentType: "image/png" });
            expect(uploaded.status, JSON.stringify(uploaded.body)).toBe(201);
            const assetId = (uploaded.body.asset?.id ?? uploaded.body.id) as string;
            expect(assetId).toBeTruthy();

            const list = await request(app).get(`/v1/projects/${kioskId}/assets`).set(as(owner));
            expect(list.status).toBe(200);
            expect(JSON.stringify(list.body)).toContain(assetId);

            const cover = await request(app).put(`/v1/projects/${kioskId}/cover`).set(as(owner)).send({ assetId });
            expect(cover.status).toBe(200);
            const kiosks = await request(app).get("/v1/users/me/kiosks").set(auth(owner));
            const kiosk = (kiosks.body.kiosks as Array<{ id: string; coverAssetId?: string }>).find((k) => k.id === kioskId);
            expect(kiosk?.coverAssetId).toBe(assetId);

            // A cover is a kiosk's only behind the kiosk-aware route: an artifact's cover route is unchanged.
            expect((await request(app).put(`/v1/projects/${artifact}/cover`).set(as(owner, artifact)).send({ assetId })).status).toBe(404);
        });

        it("another account cannot upload, list or set the cover", async () => {
            expect((await request(app).post(`/v1/projects/${kioskId}/assets`).set(as(stranger))
                .attach("file", PNG, { filename: "x.png", contentType: "image/png" })).status).toBe(403);
            expect((await request(app).get(`/v1/projects/${kioskId}/assets`).set(as(stranger))).status).toBe(403);
            expect((await request(app).put(`/v1/projects/${kioskId}/cover`).set(as(stranger)).send({ assetId: null })).status).toBe(403);
        });
    });

    describe("Analytics", () => {
        it("the beacon counts visits and plays on the kiosk; the owner reads them, another account cannot", async () => {
            const beacon = (body: unknown, origin = APP_ORIGIN) => request(app).post("/v1/kiosks/sala-sezioni/beacon")
                .set({ Origin: origin, "User-Agent": BROWSER_UA, "Content-Type": "text/plain" }).send(JSON.stringify(body));
            expect((await beacon({ t: "visit" })).status).toBe(204);
            expect((await beacon({ t: "visit" })).status).toBe(204);
            expect((await beacon({ t: "play", i: game })).status).toBe(204);
            // Dropped: another origin, an item guests cannot open, a malformed body, an unknown kiosk.
            expect((await beacon({ t: "visit" }, "https://elsewhere.example")).status).toBe(204);
            expect((await beacon({ t: "play", i: artifact })).status).toBe(204);
            expect((await beacon({ t: "play", i: "nope" })).status).toBe(204);
            expect((await request(app).post("/v1/kiosks/nessuna/beacon").set({ Origin: APP_ORIGIN, "User-Agent": BROWSER_UA })
                .send(JSON.stringify({ t: "visit" }))).status).toBe(204);
            const { flushKioskAnalytics } = await import("../kioskBeaconRoutes");
            await flushKioskAnalytics();

            const visits = await request(app).get(`/v1/projects/${kioskId}/analytics/visits`).set(as(owner));
            expect(visits.status).toBe(200);
            expect(visits.body.totals.views).toBe(2);

            const activity = await request(app).get(`/v1/projects/${kioskId}/analytics/kiosk`).set(as(owner));
            expect(activity.status).toBe(200);
            expect(activity.body.plays).toEqual([{ projectId: game, title: "Gatto astronauta", plays: 1 }]);

            expect((await request(app).get(`/v1/projects/${kioskId}/analytics/visits`).set(as(stranger))).status).toBe(403);
            expect((await request(app).get(`/v1/projects/${kioskId}/analytics/kiosk`).set(as(stranger))).status).toBe(403);
            // An ordinary project is not a kiosk.
            expect((await request(app).get(`/v1/projects/${artifact}/analytics/kiosk`).set(as(owner, artifact))).status).toBe(404);
        });

        it("counts guests' creations, the owner's decisions and the scores posted on the kiosk's boards", async () => {
            const database = await db();
            const now = new Date();
            const run = (projectId: string, status: string, guest: boolean) => ({
                _id: new ObjectId().toHexString() as never, userId: owner.toHexString(), projectId, kind: "vibe", status,
                origin: { kioskId, ...(guest ? { guest: true } : {}) }, createdAt: now, updatedAt: now,
            });
            await database.collection("background_runs").insertMany([
                run(pendingGame, "done", true), run(rejectedGame, "done", true), run(approvedGame, "done", true),
                run(new ObjectId().toHexString(), "failed", true), run(new ObjectId().toHexString(), "queued", true),
                run(game, "done", false),
                // Another kiosk's run and another account's: not counted.
                { ...run(game, "done", true), origin: { kioskId: new ObjectId().toHexString(), guest: true } },
                { ...run(game, "done", true), userId: stranger.toHexString() },
            ]);
            await database.collection("projects").updateOne({ _id: new ObjectId(kioskId) }, {
                $set: { "kiosk.pendingItemIds": [pendingGame], "kiosk.rejectedItemIds": [rejectedGame] },
            });
            const score = (projectId: string, kiosk = kioskId) => ({
                _id: new ObjectId().toHexString() as never, ownerUserId: owner.toHexString(), projectId, boardId: "main",
                player: "AAA", score: 10, createdAt: now, source: { kioskId: kiosk, ipHash: "h" },
            });
            await database.collection("leaderboard_scores").insertMany([score(game), score(game), score(approvedGame), score(game, new ObjectId().toHexString())]);

            const activity = await request(app).get(`/v1/projects/${kioskId}/analytics/kiosk`).set(as(owner));
            expect(activity.status).toBe(200);
            expect(activity.body.creations).toMatchObject({
                guestRuns: { working: 1, done: 3, failed: 1 },
                ownerRuns: { working: 0, done: 1, failed: 0 },
                runsThisMonth: 5,
                pending: 1,
                approved: 1,
                rejected: 1,
            });
            expect(activity.body.leaderboard).toEqual({
                entries: 3,
                byItem: [{ projectId: game, title: "Gatto astronauta", entries: 2 }, { projectId: approvedGame, title: "Approvato", entries: 1 }],
            });
        });
    });

    describe("Costi", () => {
        it("reads the rows carrying the kiosk's id and the month against the guests' caps; another account cannot", async () => {
            const now = new Date();
            const row = (totalEur: number, extra: Record<string, unknown>) => ({
                _id: new ObjectId().toHexString() as never, txId: new ObjectId().toHexString(), userId: owner.toHexString(), actorUserId: owner.toHexString(),
                resourceType: "llm_chat", providerCostUsd: 0, providerCostEur: totalEur, infraCostEur: 0, platformMarkupEur: 0, totalEur,
                status: "settled", sourceRef: {}, meta: {}, createdAt: now, ...extra,
            });
            await (await db()).collection("cost_transactions").insertMany([
                row(0.3, { projectId: pendingGame, kioskId, kioskGuest: true }),  // a guest's run
                row(0.2, { projectId: kioskId, kioskId, kioskGuest: true }),      // a guest's proposal
                row(0.5, { projectId: game, kioskId }),                           // the owner's run in the kiosk
                row(9, { projectId: artifact }),                                  // elsewhere: not the kiosk's
            ]);
            const cost = await request(app).get(`/v1/projects/${kioskId}/cost`).set(as(owner));
            expect(cost.status).toBe(200);
            expect(cost.body.summary.totalEur).toBeCloseTo(1, 6);
            expect(cost.body.kiosk).toMatchObject({ guestMonthlyCreations: expect.any(Number), guestMonthlySpendCapEur: expect.any(Number) });
            expect(cost.body.kiosk.totalEur).toBeCloseTo(1, 6);
            expect(cost.body.kiosk.guestEur).toBeCloseTo(0.5, 6);
            expect(cost.body.kiosk.ownerEur).toBeCloseTo(0.5, 6);
            expect(cost.body.kiosk.month).toBe(now.toISOString().slice(0, 7));

            const rows = await request(app).get(`/v1/projects/${kioskId}/cost/transactions`).set(as(owner));
            expect(rows.status).toBe(200);
            expect(rows.body.total ?? rows.body.items?.length).toBe(3);

            // An ordinary project's cost has no kiosk block and only its own rows.
            const plain = await request(app).get(`/v1/projects/${artifact}/cost`).set(as(owner, artifact));
            expect(plain.body.kiosk).toBeUndefined();
            expect(plain.body.summary.totalEur).toBeCloseTo(9, 6);

            expect((await request(app).get(`/v1/projects/${kioskId}/cost`).set(as(stranger))).status).toBe(403);
            expect((await request(app).get(`/v1/projects/${kioskId}/cost/transactions`).set(as(stranger))).status).toBe(403);
        });
    });

    describe("the artifact guard", () => {
        it("a kiosk is not an artifact: reading it as a project, the workspace, generation, publish and export are refused", async () => {
            const refused: Array<[string, () => request.Test]> = [
                ["read as project", () => request(app).get(`/v1/projects/${kioskId}`).set(as(owner))],
                ["workspace conversation", () => request(app).get(`/v1/projects/${kioskId}/conversation`).set(as(owner))],
                ["generate", () => request(app).post(`/v1/projects/${kioskId}/llm/chat-preview`).set(as(owner)).send({})],
                ["generate image", () => request(app).post(`/v1/projects/${kioskId}/assets/generate-image`).set(as(owner)).send({ prompt: "un gatto" })],
                ["publish", () => request(app).post(`/v1/projects/${kioskId}/publish`).set(as(owner)).send({})],
                ["publish state", () => request(app).get(`/v1/projects/${kioskId}/publish`).set(as(owner))],
                ["export", () => request(app).post(`/v1/projects/${kioskId}/export/layer1`).set(as(owner)).send({})],
                ["duplicate", () => request(app).post(`/v1/projects/${kioskId}/duplicate`).set(as(owner)).send({})],
            ];
            for (const [action, send] of refused) expect((await send()).status, action).toBe(403);
            // Nothing was published or exported for the kiosk.
            expect(await (await db()).collection("site_deployments").countDocuments({ projectId: kioskId })).toBe(0);
        });
    });
});
