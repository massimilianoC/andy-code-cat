/**
 * E2E: kiosks (docs/specs/KIOSK_MODE.md §5). Real app, real MongoDB (MongoMemoryServer).
 *
 * - The owner's kiosks: create, address in the namespace shared with published sites, shelf and
 *   guide resolved against the owner's projects.
 * - The public read: only published items of the owner, the leaderboard capability from the
 *   published version's profile, nothing for a paused kiosk or a blocked owner.
 * - Published pages may be framed by the app origins and nobody else.
 * - Guest scores: the form-submit protections, the owner's scope, the IP stored only hashed.
 * - Editors: added by the e-mail of an existing account, one list for all the owner's kiosks.
 */
import fs from "fs";
import os from "os";
import path from "path";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import express, { type Express } from "express";
import { ObjectId } from "mongodb";
import jwt from "jsonwebtoken";

const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "andy-kiosk-"));
const APP_ORIGIN = "https://app.example.test";
process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = "test-access-secret-min-32-chars-!!xyz";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-min-32-chars-!!xy";
process.env.EXPORT_JWT_SECRET = "test-export-secret-min-32-chars-!!xyz";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/placeholder";
process.env.STORAGE_ADAPTER = "local";
process.env.DATA_DIR = DATA_DIR;
process.env.CORS_ORIGIN = APP_ORIGIN;

let mongod: MongoMemoryServer;
let app: Express;

const owner = new ObjectId();
const editor = new ObjectId();
const stranger = new ObjectId();
const blockedOwner = new ObjectId();
const game = new ObjectId().toHexString();          // published, declares a leaderboard
const deck = new ObjectId().toHexString();          // published, no leaderboard
const draft = new ObjectId().toHexString();         // not published
const guide = new ObjectId().toHexString();         // a guide project of the owner
const strangersGame = new ObjectId().toHexString();
const blockedGame = new ObjectId().toHexString();

const tokenFor = (id: ObjectId) => jwt.sign({ sub: id.toHexString(), roles: ["user"] }, process.env.JWT_ACCESS_SECRET!, { expiresIn: "1h" });
const auth = (id: ObjectId) => ({ Authorization: `Bearer ${tokenFor(id)}` });

async function db() {
    const { getDb } = await import("../../../../infra/db/mongo");
    return getDb();
}

async function publish(projectId: string, userId: ObjectId, publishId: string, capabilities: string[] | null, customSlug?: string) {
    const snapshotId = `snap-${publishId}`;
    const now = new Date();
    await (await db()).collection("preview_snapshots").insertOne({
        _id: snapshotId as never,
        projectId,
        conversationId: "c1",
        isActive: true,
        artifacts: { html: "<main>game</main>", css: "", js: "" },
        createdAt: now,
        ...(capabilities ? {
            metadata: {
                artifactProfile: {
                    version: "artifact-profile-v1", scannerVersion: 1, sdk: null, capabilities, forms: { managed: 0, unmanaged: 0 },
                    pages: 0, bytes: { html: 1, css: 0, js: 0 }, counts: { fail: 0, warn: 0, info: 0 }, score: 100, diagnostics: [],
                },
            },
        } : {}),
    });
    await (await db()).collection("site_deployments").insertOne({
        _id: `dep-${publishId}` as never,
        publishId,
        ...(customSlug ? { customSlug } : {}),
        projectId,
        userId: userId.toHexString(),
        snapshotId,
        status: "live",
        url: `/p/${publishId}`,
        filesDeployed: ["index.html"],
        createdAt: now,
        updatedAt: now,
    });
}

function post(pathname: string, body: unknown, headers: Record<string, string> = {}) {
    return request(app).post(pathname).set({ Origin: APP_ORIGIN, ...headers }).send(body as object);
}

describe("kiosks", () => {
    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        process.env.MONGODB_URI = mongod.getUri();
        const { createApp } = await import("../../../../app");
        app = createApp();
        const database = await db();
        const now = new Date();
        await database.collection("users").insertMany([
            { _id: owner, email: "owner@example.test", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["user"], createdAt: now },
            { _id: editor, email: "editor@example.test", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["user"], createdAt: now },
            { _id: stranger, email: "stranger@example.test", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["user"], createdAt: now },
            { _id: blockedOwner, email: "blocked@example.test", passwordHash: "x", emailVerified: true, isBlocked: true, roles: ["user"], createdAt: now },
        ]);
        await database.collection("projects").insertMany([
            { _id: new ObjectId(game), ownerUserId: owner, name: "Neon Cat", presetId: "videogame", createdAt: now, siteMeta: { synopsis: "Jump over neon roofs.", tags: ["platform"], source: "brief", updatedAt: now } },
            { _id: new ObjectId(deck), ownerUserId: owner, name: "Pitch deck", presetId: "slides", createdAt: now },
            { _id: new ObjectId(draft), ownerUserId: owner, name: "Unpublished", presetId: "videogame", createdAt: now },
            { _id: new ObjectId(guide), ownerUserId: owner, name: "Brand guide", createdAt: now },
            { _id: new ObjectId(strangersGame), ownerUserId: stranger, name: "Not yours", presetId: "videogame", createdAt: now },
            { _id: new ObjectId(blockedGame), ownerUserId: blockedOwner, name: "Blocked", presetId: "videogame", createdAt: now },
        ]);
        await publish(game, owner, "aa11bb22", ["arcade", "leaderboard"]);
        await publish(deck, owner, "cc33dd44", ["ui"]);
        await publish(strangersGame, stranger, "ee55ff66", ["arcade", "leaderboard"], "taken-site");
        await publish(blockedGame, blockedOwner, "gg77hh88", ["arcade", "leaderboard"]);
        await database.collection("brand_assets").insertOne({
            _id: "palette-1" as never, scope: "user", ownerUserId: owner.toHexString(), role: "brand_color_palette", policy: "prefer",
            valueType: "color_list", textValue: "#FF00aa, #123456 and #abc", isActive: true, priority: 0, createdAt: now, updatedAt: now,
        });
    }, 60_000);

    afterAll(async () => {
        const { closeDb } = await import("../../../../infra/db/mongo");
        await closeDb();
        await mongod?.stop();
        fs.rmSync(DATA_DIR, { recursive: true, force: true });
    });

    let kioskId: string;

    describe("owner screens", () => {
        it("creates a kiosk at /k/{slug}, refusing bad, reserved and taken addresses", async () => {
            const created = await request(app).post("/v1/users/me/kiosks").set(auth(owner)).send({ slug: "fiera-2026", title: "Fiera 2026" });
            expect(created.status).toBe(201);
            expect(created.body.kiosk).toMatchObject({ slug: "fiera-2026", title: "Fiera 2026", status: "active", path: "/k/fiera-2026", itemIds: [], guideProjectId: null });
            kioskId = created.body.kiosk.id;

            for (const slug of ["Fiera", "k", "admin", "deadbeef", "-x-"]) {
                const res = await request(app).post("/v1/users/me/kiosks").set(auth(owner)).send({ slug, title: "x" });
                expect(res.status, slug).toBe(400);
            }
            // One namespace with published sites: a live site's slug and another kiosk's slug are taken.
            const site = await request(app).post("/v1/users/me/kiosks").set(auth(owner)).send({ slug: "taken-site", title: "x" });
            expect(site.status).toBe(409);
            expect(site.body.code).toBe("KIOSK_SLUG_TAKEN");
            const again = await request(app).post("/v1/users/me/kiosks").set(auth(stranger)).send({ slug: "fiera-2026", title: "x" });
            expect(again.status).toBe(409);
            expect((await request(app).post("/v1/users/me/kiosks").send({ slug: "anon-kiosk", title: "x" })).status).toBe(401);
        });

        it("is a project of kind kiosk that no artifact route can reach (KIOSK_MODE §12.4)", async () => {
            const stored = await (await db()).collection("projects").findOne({ _id: new ObjectId(kioskId) });
            expect(stored).toMatchObject({ kind: "kiosk", name: "Fiera 2026", ownerUserId: owner, kiosk: { slug: "fiera-2026", itemIds: [] } });
            const list = await request(app).get("/v1/projects").set(auth(owner));
            expect(list.status).toBe(200);
            expect(JSON.stringify(list.body)).not.toContain(kioskId);
            // Every project route goes through the sandbox, which reads artifact projects only.
            const scoped = { ...auth(owner), "x-project-id": kioskId };
            expect((await request(app).get(`/v1/projects/${kioskId}`).set(scoped)).status).toBe(403);
            expect((await request(app).delete(`/v1/projects/${kioskId}`).set(scoped)).status).toBe(403);
            expect(await (await db()).collection("projects").countDocuments({ _id: new ObjectId(kioskId) })).toBe(1);
        });

        it("makes a kiosk slug unavailable to published sites (check-slug, publish, slug change)", async () => {
            const check = await request(app).get("/v1/publish/check-slug?slug=fiera-2026");
            expect(check.body).toMatchObject({ available: false, reason: "taken" });
            const { MongoSiteDeploymentRepository } = await import("../../../../infra/repositories/MongoSiteDeploymentRepository");
            const deployments = new MongoSiteDeploymentRepository();
            expect(await deployments.isCustomSlugTaken("fiera-2026")).toBe(true);
            // A deployment that writes the name anyway (a race past the check) gives it back.
            await expect(deployments.create({ publishId: "zz99yy88", customSlug: "fiera-2026", projectId: draft, userId: owner.toHexString(), snapshotId: "s", url: "/p/zz99yy88", filesDeployed: [] }))
                .rejects.toMatchObject({ statusCode: 409 });
            expect(await (await db()).collection("site_deployments").countDocuments({ publishId: "zz99yy88" })).toBe(0);
            await expect(deployments.updateCustomSlug("dep-cc33dd44", "fiera-2026")).rejects.toMatchObject({ statusCode: 409 });
            expect((await (await db()).collection("site_deployments").findOne({ _id: "dep-cc33dd44" as never }))?.customSlug).toBeUndefined();
        });

        it("lists only the caller's kiosks and refuses someone else's", async () => {
            const mine = await request(app).get("/v1/users/me/kiosks").set(auth(owner));
            // Arcade, the default kiosk, comes first and is created on first use.
            expect(mine.body.kiosks.map((k: { id: string; isDefault: boolean }) => [k.id === kioskId, k.isDefault])).toEqual([[false, true], [true, false]]);
            expect((await request(app).get("/v1/users/me/kiosks").set(auth(stranger))).body.kiosks.map((k: { isDefault: boolean }) => k.isDefault)).toEqual([true]);
            expect((await request(app).get(`/v1/users/me/kiosks/${kioskId}`).set(auth(stranger))).status).toBe(404);
            expect((await request(app).patch(`/v1/users/me/kiosks/${kioskId}`).set(auth(stranger)).send({ title: "mine" })).status).toBe(404);
            expect((await request(app).delete(`/v1/users/me/kiosks/${kioskId}`).set(auth(stranger))).status).toBe(404);
        });

        it("gives each owner one Arcade without an address, which cannot be deleted, and stores settings", async () => {
            const [first, second] = await Promise.all([
                request(app).get("/v1/users/me/kiosks/default").set(auth(owner)),
                request(app).get("/v1/users/me/kiosks/default").set(auth(owner)),
            ]);
            expect(first.status).toBe(200);
            expect(second.body.kiosk.id).toBe(first.body.kiosk.id);
            expect(first.body.kiosk).toMatchObject({ isDefault: true, slug: null, path: null, title: "Arcade", settings: { view: "arcade", shelfSource: "allGames" } });
            const arcadeId = first.body.kiosk.id as string;
            const refused = await request(app).delete(`/v1/users/me/kiosks/${arcadeId}`).set(auth(owner));
            expect(refused.status).toBe(409);
            expect(refused.body.code).toBe("KIOSK_DEFAULT_UNDELETABLE");

            const patched = await request(app).patch(`/v1/users/me/kiosks/${kioskId}`).set(auth(owner)).send({ settings: { view: "arcade", createLabel: "Crea il tuo gioco" } });
            expect(patched.status).toBe(200);
            expect(patched.body.kiosk.settings).toMatchObject({ view: "arcade", createLabel: "Crea il tuo gioco", access: "owner" });
            expect((await request(app).get(`/v1/users/me/kiosks/${kioskId}`).set(auth(owner))).body.kiosk.settings.view).toBe("arcade");
            await request(app).patch(`/v1/users/me/kiosks/${kioskId}`).set(auth(owner)).send({ settings: { view: "libreria", createLabel: "" } });
        });

        it("keeps on the shelf only the owner's own projects, and a valid guide", async () => {
            const foreign = await request(app).patch(`/v1/users/me/kiosks/${kioskId}`).set(auth(owner)).send({ itemIds: [game, strangersGame] });
            expect(foreign.status).toBe(400);
            expect(foreign.body.code).toBe("KIOSK_ITEM_INVALID");
            expect((await request(app).patch(`/v1/users/me/kiosks/${kioskId}`).set(auth(owner)).send({ itemIds: [game, game] })).status).toBe(400);
            expect((await request(app).patch(`/v1/users/me/kiosks/${kioskId}`).set(auth(owner)).send({ guideProjectId: strangersGame })).body.code).toBe("GUIDE_NOT_FOUND");

            const ok = await request(app).patch(`/v1/users/me/kiosks/${kioskId}`).set(auth(owner)).send({ itemIds: [deck, draft, game], guideProjectId: guide, title: "Fiera" });
            expect(ok.status).toBe(200);
            expect(ok.body.kiosk).toMatchObject({ itemIds: [deck, draft, game], guideProjectId: guide, title: "Fiera" });
        });
    });

    describe("public read", () => {
        it("shows the published items of the owner, in order, at their published address", async () => {
            const res = await request(app).get("/v1/kiosks/fiera-2026");
            expect(res.status).toBe(200);
            const kiosk = res.body.kiosk;
            expect(kiosk).toMatchObject({ slug: "fiera-2026", title: "Fiera", skin: "console" });
            // The unpublished project is on the shelf but not shown.
            expect(kiosk.items.map((item: { projectId: string }) => item.projectId)).toEqual([deck, game]);
            expect(kiosk.items[1]).toEqual({
                projectId: game,
                title: "Neon Cat",
                synopsis: "Jump over neon roofs.",
                tags: ["platform"],
                coverUrl: null,
                publicUrl: "/p/aa11bb22/",
                leaderboard: true,
            });
            expect(kiosk.items[0].leaderboard).toBe(false);
            // The owner's palette themes the shell (no guide palette here).
            expect(kiosk.theme.colors).toEqual(["#ff00aa", "#123456", "#abc"]);
            // Nothing private leaks: no owner, no editors, no ids beyond the items.
            expect(JSON.stringify(kiosk)).not.toContain(owner.toHexString());
        });

        it("is not found for an unknown or malformed slug, a paused kiosk or a blocked owner", async () => {
            expect((await request(app).get("/v1/kiosks/nobody-here")).status).toBe(404);
            expect((await request(app).get("/v1/kiosks/BAD")).status).toBe(404);
            await request(app).patch(`/v1/users/me/kiosks/${kioskId}`).set(auth(owner)).send({ status: "paused" });
            expect((await request(app).get("/v1/kiosks/fiera-2026")).status).toBe(404);
            await request(app).patch(`/v1/users/me/kiosks/${kioskId}`).set(auth(owner)).send({ status: "active" });
            expect((await request(app).get("/v1/kiosks/fiera-2026")).status).toBe(200);

            const { MongoKioskRepository } = await import("../../../../infra/repositories/MongoKioskRepository");
            const blocked = await new MongoKioskRepository().create({ ownerUserId: blockedOwner.toHexString(), slug: "blocked-kiosk", title: "B" });
            await new MongoKioskRepository().update(blocked.id, blockedOwner.toHexString(), { itemIds: [blockedGame] });
            expect((await request(app).get("/v1/kiosks/blocked-kiosk")).status).toBe(404);
        });

        it("hides an item whose site was blocked by the superadmin", async () => {
            await (await db()).collection("site_deployments").updateOne({ publishId: "cc33dd44" }, { $set: { isAdminBlocked: true } });
            const res = await request(app).get("/v1/kiosks/fiera-2026");
            expect(res.body.kiosk.items.map((item: { projectId: string }) => item.projectId)).toEqual([game]);
            await (await db()).collection("site_deployments").updateOne({ publishId: "cc33dd44" }, { $unset: { isAdminBlocked: "" } });
        });
    });

    describe("framing of published pages", () => {
        it("allows exactly the app origin(s) to frame a published page, never *, keeping the published CSP", async () => {
            const { localFileStorage } = await import("../../../../infra/storage/LocalFileStorage");
            await localFileStorage.writePublishFiles("aa11bb22", { "index.html": "<!doctype html><main>game</main>" });
            const res = await request(app).get("/p/aa11bb22/").set("Host", "localhost");
            expect(res.status).toBe(200);
            const csp = String(res.headers["content-security-policy"]);
            expect(csp).toContain("script-src 'self' https: 'unsafe-inline' 'unsafe-eval'");
            expect(csp).toMatch(/frame-ancestors 'self' https:\/\/app\.example\.test;/);
            expect(csp).not.toMatch(/frame-ancestors[^;]*\*/);
            expect(res.headers["x-frame-options"]).toBeUndefined();
            // App responses keep helmet's frame protection.
            expect((await request(app).get("/health")).headers["x-frame-options"]).toBe("SAMEORIGIN");
        });
    });

    describe("guest scores", () => {
        const scores = `/v1/kiosks/fiera-2026/items/${game}/scores`;

        it("stores a score on the owner's board, hashing the IP and never returning it", async () => {
            const res = await post(scores, { player: "ANA", score: 420 });
            expect(res.status).toBe(201);
            expect(res.body.rank).toBe(1);
            expect(res.body.entry).toMatchObject({ player: "ANA", score: 420, boardId: "default" });
            expect(JSON.stringify(res.body)).not.toMatch(/ipHash|kioskId|source/);

            const stored = await (await db()).collection("leaderboard_scores").findOne({ player: "ANA" });
            expect(stored).toMatchObject({ ownerUserId: owner.toHexString(), projectId: game, boardId: "default" });
            expect(stored?.source?.kioskId).toBe(kioskId);
            expect(stored?.source?.ipHash).toMatch(/^[0-9a-f]{64}$/);

            // The same board the owner's Arcade reads.
            const ownerView = await request(app).get(`/v1/projects/${game}/leaderboard`).set({ ...auth(owner), "x-project-id": game });
            expect(ownerView.body.entries.map((e: { player: string }) => e.player)).toContain("ANA");

            const top = await request(app).get(`/v1/kiosks/fiera-2026/items/${game}/leaderboard`);
            expect(top.status).toBe(200);
            expect(top.body.entries[0]).toMatchObject({ player: "ANA", score: 420 });
        });

        it("refuses without the app's Origin, with another origin or an opaque one", async () => {
            expect((await request(app).post(scores).send({ player: "X", score: 1 })).body.code).toBe("KIOSK_ORIGIN_REFUSED");
            expect((await post(scores, { player: "X", score: 1 }, { Origin: "https://evil.example" })).status).toBe(403);
            expect((await post(scores, { player: "X", score: 1 }, { Origin: "null" })).status).toBe(403);
            // A published site (another origin) cannot post scores either.
            expect((await post(scores, { player: "X", score: 1 }, { Origin: "https://sites.example.test" })).status).toBe(403);
        });

        it("refuses other media types, large bodies, bad values and unknown fields", async () => {
            const text = await request(app).post(scores).set({ Origin: APP_ORIGIN, "Content-Type": "text/plain" }).send("score=1");
            expect(text.status).toBe(415);
            const big = await post(scores, { player: "X", score: 1, hp: "", pad: "x".repeat(4000) });
            expect(big.status).toBe(413);
            for (const body of [{ player: "", score: 1 }, { player: "<b>", score: 1 }, { player: "X", score: -1 }, { player: "X", score: 1.5 }, { player: "X", score: 1, ownerUserId: stranger.toHexString() }]) {
                expect((await post(scores, body)).status, JSON.stringify(body)).toBe(400);
            }
        });

        it("answers a filled honeypot like a stored score and stores nothing", async () => {
            const res = await post(scores, { player: "BOT", score: 999999, hp: "http://spam" });
            expect(res.status).toBe(202);
            expect(await (await db()).collection("leaderboard_scores").countDocuments({ player: "BOT" })).toBe(0);
        });

        it("has no scores for an item without a leaderboard, off the shelf, unpublished or of another kiosk", async () => {
            expect((await post(`/v1/kiosks/fiera-2026/items/${deck}/scores`, { player: "X", score: 1 })).body.code).toBe("KIOSK_SCORES_UNAVAILABLE");
            expect((await post(`/v1/kiosks/fiera-2026/items/${draft}/scores`, { player: "X", score: 1 })).status).toBe(404);
            expect((await post(`/v1/kiosks/fiera-2026/items/${strangersGame}/scores`, { player: "X", score: 1 })).status).toBe(404);
            expect((await post(`/v1/kiosks/fiera-2026/items/not-an-id/scores`, { player: "X", score: 1 })).status).toBe(404);
            expect((await request(app).get(`/v1/kiosks/fiera-2026/items/${deck}/leaderboard`)).status).toBe(404);
            expect(await (await db()).collection("leaderboard_scores").countDocuments({ player: "X" })).toBe(0);
        });

        it("limits scores per IP and per kiosk", async () => {
            const { createKioskPublicRoutes } = await import("../kioskRoutes");
            const small = express();
            small.use("/v1", createKioskPublicRoutes({ limits: { perIp: 2, perKiosk: 1000, windowMs: 60_000 } }));
            const send = () => request(small).post(scores).set({ Origin: APP_ORIGIN }).send({ player: "RL", score: 1 });
            expect((await send()).status).toBe(201);
            expect((await send()).status).toBe(201);
            const limited = await send();
            expect(limited.status).toBe(429);
            expect(limited.body.code).toBe("KIOSK_RATE_LIMITED");

            const perKiosk = express();
            perKiosk.use("/v1", createKioskPublicRoutes({ limits: { perIp: 1000, perKiosk: 1, windowMs: 60_000 } }));
            expect((await request(perKiosk).post(scores).set({ Origin: APP_ORIGIN }).send({ player: "RK", score: 1 })).status).toBe(201);
            expect((await request(perKiosk).post(scores).set({ Origin: APP_ORIGIN }).send({ player: "RK", score: 2 })).status).toBe(429);
        });
    });

    describe("editors", () => {
        it("adds an existing account by e-mail, never the owner, never twice, never an unknown one", async () => {
            const added = await request(app).post("/v1/users/me/kiosk-editors").set(auth(owner)).send({ email: "Editor@Example.test", monthlyCreations: 1, monthlyImprovements: 2 });
            expect(added.status).toBe(201);
            expect(added.body.editor).toMatchObject({ userId: editor.toHexString(), email: "editor@example.test", monthlyCreations: 1, monthlyImprovements: 2 });
            expect(added.body.editor.usage).toMatchObject({ creations: 0, improvements: 0 });

            expect((await request(app).post("/v1/users/me/kiosk-editors").set(auth(owner)).send({ email: "editor@example.test", monthlyCreations: 1, monthlyImprovements: 1 })).body.code).toBe("KIOSK_EDITOR_EXISTS");
            expect((await request(app).post("/v1/users/me/kiosk-editors").set(auth(owner)).send({ email: "owner@example.test", monthlyCreations: 1, monthlyImprovements: 1 })).body.code).toBe("KIOSK_EDITOR_SELF");
            expect((await request(app).post("/v1/users/me/kiosk-editors").set(auth(owner)).send({ email: "nobody@example.test", monthlyCreations: 1, monthlyImprovements: 1 })).body.code).toBe("KIOSK_EDITOR_ACCOUNT_NOT_FOUND");
            expect((await request(app).post("/v1/users/me/kiosk-editors").set(auth(owner)).send({ email: "stranger@example.test", monthlyCreations: 101, monthlyImprovements: 1 })).status).toBe(400);

            const updated = await request(app).patch(`/v1/users/me/kiosk-editors/${editor.toHexString()}`).set(auth(owner)).send({ monthlyCreations: 3, monthlyImprovements: 0 });
            expect(updated.body.editor).toMatchObject({ monthlyCreations: 3, monthlyImprovements: 0 });
            // Another owner sees none of them.
            expect((await request(app).get("/v1/users/me/kiosk-editors").set(auth(stranger))).body.editors).toEqual([]);
        });

        it("tells each visitor their role on the kiosk", async () => {
            const asEditor = await request(app).get("/v1/kiosks/fiera-2026/viewer").set(auth(editor));
            expect(asEditor.body.viewer).toMatchObject({ role: "editor", quota: { creations: { used: 0, limit: 3 }, improvements: { used: 0, limit: 0 } }, runs: [] });
            expect((await request(app).get("/v1/kiosks/fiera-2026/viewer").set(auth(owner))).body.viewer).toMatchObject({ role: "owner", runs: [] });
            expect((await request(app).get("/v1/kiosks/fiera-2026/viewer").set(auth(stranger))).body.viewer).toEqual({ role: "guest", runs: [] });
            expect((await request(app).get("/v1/kiosks/fiera-2026/viewer")).status).toBe(401);
        });

        it("refuses a run from someone who is not an editor, before anything starts", async () => {
            const res = await request(app).post("/v1/kiosks/fiera-2026/runs").set(auth(stranger)).send({ prompt: "Un platform con un gatto astronauta" });
            expect(res.status).toBe(403);
            expect(res.body.code).toBe("KIOSK_NOT_EDITOR");
            expect(await (await db()).collection("background_runs").countDocuments({})).toBe(0);
        });

        it("removes an editor", async () => {
            const { MongoKioskEditorRepository } = await import("../../../../infra/repositories/MongoKioskEditorRepository");
            await new MongoKioskEditorRepository().create({ ownerUserId: owner.toHexString(), editorUserId: stranger.toHexString(), monthlyCreations: 1, monthlyImprovements: 1 });
            expect((await request(app).delete(`/v1/users/me/kiosk-editors/${stranger.toHexString()}`).set(auth(owner))).status).toBe(204);
            expect((await request(app).delete(`/v1/users/me/kiosk-editors/${stranger.toHexString()}`).set(auth(owner))).status).toBe(404);
        });
    });

    describe("deleting a kiosk", () => {
        it("removes the shelf only: the items stay the owner's projects", async () => {
            expect((await request(app).delete(`/v1/users/me/kiosks/${kioskId}`).set(auth(owner))).status).toBe(204);
            expect((await request(app).get("/v1/kiosks/fiera-2026")).status).toBe(404);
            expect(await (await db()).collection("projects").countDocuments({ _id: new ObjectId(game) })).toBe(1);
            // The address is free again, for a site or a kiosk.
            expect((await request(app).get("/v1/publish/check-slug?slug=fiera-2026")).body.available).toBe(true);
        });
    });
});
