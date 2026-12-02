/**
 * E2E: optional accessibility features (docs/specs/ACCESSIBILITY_LAYER_SPEC.md). The superadmin
 * makes them available, the owner turns them on per project, and Layer W reaches the prompt only
 * when both agree.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import jwt from "jsonwebtoken";
import { ObjectId } from "mongodb";
import type { Express } from "express";

const SECRET = "test-access-secret-min-32-chars-!!xyz";
process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = SECRET;
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-min-32-chars-!!xy";
process.env.EXPORT_JWT_SECRET = "test-export-secret-min-32-chars-!!xyz";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/placeholder";

let mongod: MongoMemoryServer;
let app: Express;
const owner = new ObjectId();
const admin = new ObjectId();
const site = new ObjectId().toHexString();
const game = new ObjectId().toHexString();

const token = (id: ObjectId, roles: string[]) => jwt.sign({ sub: id.toHexString(), roles }, SECRET, { expiresIn: "1h" });
const ownerHeaders = (projectId: string) => ({ Authorization: `Bearer ${token(owner, ["user"])}`, "x-project-id": projectId });
const adminHeaders = () => ({ Authorization: `Bearer ${token(admin, ["superadmin"])}` });

const layerW = async (projectId: string) => {
    const res = await request(app).get(`/v1/projects/${projectId}/llm/prompt-preview`).set(ownerHeaders(projectId));
    expect(res.status).toBe(200);
    return { entry: res.body.layers.find((l: { id: string }) => l.id === "W"), prompt: res.body.effectiveSystemPrompt as string };
};

describe("accessibility features", () => {
    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        process.env.MONGODB_URI = mongod.getUri();
        const { createApp } = await import("../../../../app");
        const { getDb } = await import("../../../../infra/db/mongo");
        app = createApp();
        const db = await getDb();
        const now = new Date();
        await db.collection("users").insertMany([
            { _id: owner, email: "owner@example.test", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["user"], createdAt: now },
            { _id: admin, email: "admin@example.test", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["superadmin"], createdAt: now },
        ]);
        await db.collection("projects").insertMany([
            { _id: new ObjectId(site), ownerUserId: owner, name: "Site", presetId: "landing", createdAt: now },
            { _id: new ObjectId(game), ownerUserId: owner, name: "Game", presetId: "videogame", createdAt: now },
        ]);
    }, 30_000);

    afterAll(async () => {
        const { closeDb } = await import("../../../../infra/db/mongo");
        await closeDb();
        await mongod?.stop();
    });

    it("everything is off by default, and switches cannot be turned on", async () => {
        const config = await request(app).get("/v1/admin/config").set(adminHeaders());
        expect(config.status).toBe(200);
        expect(config.body.accessibility).toEqual({ layerAvailable: false, companionAvailable: false, contrastTarget: "AA", defaultOnNewProjects: false });

        const view = await request(app).get(`/v1/projects/${site}/accessibility`).set(ownerHeaders(site));
        expect(view.status).toBe(200);
        expect(view.body.accessibility).toMatchObject({ available: { layer: false, companion: false }, effective: { layer: false, companion: false }, companionSupported: true });

        const refused = await request(app).put(`/v1/projects/${site}/accessibility`).set(ownerHeaders(site)).send({ layer: true });
        expect(refused.status).toBe(409);
        expect(refused.body.code).toBe("ACCESSIBILITY_NOT_AVAILABLE");
        expect((await layerW(site)).entry).toMatchObject({ source: "empty", chars: 0 });
    });

    it("only the superadmin sets availability, and the payload is validated", async () => {
        expect((await request(app).patch("/v1/admin/config").set({ Authorization: `Bearer ${token(owner, ["user"])}` }).send({ accessibility: { layerAvailable: true } })).status).toBe(403);
        expect((await request(app).patch("/v1/admin/config").set(adminHeaders()).send({ accessibility: { contrastTarget: "A" } })).status).toBe(400);
        expect((await request(app).put(`/v1/projects/${site}/accessibility`).set(ownerHeaders(site)).send({ layer: "yes" })).status).toBe(400);

        const saved = await request(app).patch("/v1/admin/config").set(adminHeaders())
            .send({ accessibility: { layerAvailable: true, companionAvailable: true, contrastTarget: "AAA" } });
        expect(saved.status).toBe(200);
        expect(saved.body.accessibility).toEqual({ layerAvailable: true, companionAvailable: true, contrastTarget: "AAA", defaultOnNewProjects: false });

        // A partial update keeps the other settings.
        const partial = await request(app).patch("/v1/admin/config").set(adminHeaders()).send({ accessibility: { contrastTarget: "AA" } });
        expect(partial.body.accessibility).toEqual({ layerAvailable: true, companionAvailable: true, contrastTarget: "AA", defaultOnNewProjects: false });
    });

    it("the owner turns the layer on: Layer W reaches the prompt of that project only", async () => {
        const res = await request(app).put(`/v1/projects/${site}/accessibility`).set(ownerHeaders(site)).send({ layer: true, companion: true });
        expect(res.status).toBe(200);
        expect(res.body.accessibility.effective).toEqual({ layer: true, companion: true });

        const on = await layerW(site);
        expect(on.entry.chars).toBeGreaterThan(0);
        expect(on.entry.source).toBe("platform-accessibility:AA");
        expect(on.prompt).toContain("LAYER W — ACCESSIBILITY");
        expect((await layerW(game)).entry.chars).toBe(0);

        const off = await request(app).put(`/v1/projects/${site}/accessibility`).set(ownerHeaders(site)).send({ layer: false });
        expect(off.body.accessibility.project).toEqual({ layer: false, companion: true });
        expect((await layerW(site)).entry.chars).toBe(0);
    });

    it("the companion is refused on a game, the layer is not", async () => {
        const view = await request(app).get(`/v1/projects/${game}/accessibility`).set(ownerHeaders(game));
        expect(view.body.accessibility.companionSupported).toBe(false);
        expect((await request(app).put(`/v1/projects/${game}/accessibility`).set(ownerHeaders(game)).send({ companion: true })).status).toBe(409);
        expect((await request(app).put(`/v1/projects/${game}/accessibility`).set(ownerHeaders(game)).send({ layer: true })).status).toBe(200);
    });

    it("on by default: new projects start on for sites, never for games; existing ones do not change", async () => {
        const saved = await request(app).patch("/v1/admin/config").set(adminHeaders()).send({ accessibility: { defaultOnNewProjects: true } });
        expect(saved.body.accessibility.defaultOnNewProjects).toBe(true);
        const create = async (presetId?: string) => {
            const res = await request(app).post("/v1/projects").set({ Authorization: `Bearer ${token(owner, ["user"])}` }).send({ name: "New", ...(presetId ? { presetId } : {}) });
            expect(res.status).toBe(201);
            return res.body.project.id as string;
        };

        const landing = await create("landing");
        const view = await request(app).get(`/v1/projects/${landing}/accessibility`).set(ownerHeaders(landing));
        expect(view.body.accessibility).toMatchObject({ byDefault: true, project: { layer: true, companion: true }, effective: { layer: true, companion: true } });
        expect((await layerW(landing)).entry.chars).toBeGreaterThan(0);

        // A Vibe draft has no preset yet: on; it stays on only if the format turns out supported.
        const draft = await create();
        expect((await request(app).get(`/v1/projects/${draft}/accessibility`).set(ownerHeaders(draft))).body.accessibility.effective).toEqual({ layer: true, companion: true });

        const newGame = await create("videogame");
        const gameView = await request(app).get(`/v1/projects/${newGame}/accessibility`).set(ownerHeaders(newGame));
        expect(gameView.body.accessibility).toMatchObject({ byDefault: true, project: { layer: false, companion: false }, effective: { layer: false, companion: false } });
        expect((await layerW(newGame)).entry.chars).toBe(0);

        // The owner's own choice replaces the default, on any format.
        const chosen = await request(app).put(`/v1/projects/${newGame}/accessibility`).set(ownerHeaders(newGame)).send({ layer: true });
        expect(chosen.body.accessibility).toMatchObject({ byDefault: false, project: { layer: true, companion: false } });
        expect((await layerW(newGame)).entry.chars).toBeGreaterThan(0);

        // Projects created before the default keep their own (absent) choice.
        const before = await request(app).get(`/v1/projects/${site}/accessibility`).set(ownerHeaders(site));
        expect(before.body.accessibility.byDefault).toBe(false);
        await request(app).patch("/v1/admin/config").set(adminHeaders()).send({ accessibility: { defaultOnNewProjects: false } });
    });

    it("withdrawing availability turns the feature off everywhere without touching the owner's choice", async () => {
        await request(app).patch("/v1/admin/config").set(adminHeaders()).send({ accessibility: { layerAvailable: false } });
        const view = await request(app).get(`/v1/projects/${game}/accessibility`).set(ownerHeaders(game));
        expect(view.body.accessibility.project.layer).toBe(true);
        expect(view.body.accessibility.effective.layer).toBe(false);
        expect((await layerW(game)).entry.chars).toBe(0);
    });
});
