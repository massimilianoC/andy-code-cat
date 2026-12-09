/**
 * E2E: an editor's "Nuovo gioco" on a kiosk (docs/specs/KIOSK_MODE.md §4, §5.5). Real app, real
 * MongoDB; no worker runs here, so the run stays queued — what is checked is how it is started:
 * as the owner's run, with its author recorded, the guide as parent, the monthly count reserved
 * and given back when the start is refused, and the new item on the shelf but hidden until published.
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

const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "andy-kiosk-runs-"));
process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = "test-access-secret-min-32-chars-!!xyz";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-min-32-chars-!!xy";
process.env.EXPORT_JWT_SECRET = "test-export-secret-min-32-chars-!!xyz";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/placeholder";
process.env.SILICONFLOW_API_KEY = "test-siliconflow-key";
process.env.STORAGE_ADAPTER = "local";
process.env.DATA_DIR = DATA_DIR;

let mongod: MongoMemoryServer;
let app: Express;

const owner = new ObjectId();
const editor = new ObjectId();
const guide = new ObjectId().toHexString();
const PROMPT = "Un platform con un gatto astronauta che salta tra i tetti al neon";

const auth = (id: ObjectId) => ({ Authorization: `Bearer ${jwt.sign({ sub: id.toHexString(), roles: ["user"] }, process.env.JWT_ACCESS_SECRET!, { expiresIn: "1h" })}` });

async function db() {
    const { getDb } = await import("../../../../infra/db/mongo");
    return getDb();
}

async function workerOnline() {
    const { MongoWorkerHeartbeat } = await import("../../../../infra/repositories/MongoWorkerHeartbeat");
    await new MongoWorkerHeartbeat().beat("test-worker");
}

describe("kiosk editor runs", () => {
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
        ]);
        await database.collection("projects").insertOne({ _id: new ObjectId(guide), ownerUserId: owner, name: "Brand guide", createdAt: now });
        const kiosk = await request(app).post("/v1/users/me/kiosks").set(auth(owner)).send({ slug: "sala-giochi", title: "Sala giochi" });
        await request(app).patch(`/v1/users/me/kiosks/${kiosk.body.kiosk.id}`).set(auth(owner)).send({ guideProjectId: guide });
        // The owner routes for grants are retired (KIOSK_MODE.md §12.1.9): the grant is written as stored data.
        const { MongoKioskEditorRepository } = await import("../../../../infra/repositories/MongoKioskEditorRepository");
        await new MongoKioskEditorRepository().create({ ownerUserId: owner.toHexString(), editorUserId: editor.toHexString(), monthlyCreations: 1, monthlyImprovements: 0 });
    }, 60_000);

    afterAll(async () => {
        const { closeDb } = await import("../../../../infra/db/mongo");
        await closeDb();
        await mongod?.stop();
        fs.rmSync(DATA_DIR, { recursive: true, force: true });
    });

    it("gives back the editor's unit when the start is refused (no worker)", async () => {
        const res = await request(app).post("/v1/kiosks/sala-giochi/runs").set(auth(editor)).send({ prompt: PROMPT });
        expect(res.status).toBe(503);
        expect(await (await db()).collection("background_runs").countDocuments({})).toBe(0);
        const viewer = await request(app).get("/v1/kiosks/sala-giochi/viewer").set(auth(editor));
        expect(viewer.body.viewer.quota.creations).toEqual({ used: 0, limit: 1 });
    });

    let projectId: string;

    it("starts the owner's run with the editor as author and the guide as parent", async () => {
        await workerOnline();
        const res = await request(app).post("/v1/kiosks/sala-giochi/runs").set(auth(editor)).send({ prompt: PROMPT, uiLanguage: "it" });
        expect(res.status).toBe(201);
        expect(res.body.run).toMatchObject({ kind: "create", status: "queued" });
        expect(res.body.onShelf).toBe(true);
        projectId = res.body.run.projectId;

        const run = await (await db()).collection("background_runs").findOne({});
        expect(run?.userId).toBe(owner.toHexString());
        expect(run?.origin).toEqual({ kioskId: expect.any(String), editorUserId: editor.toHexString() });
        const project = await (await db()).collection("projects").findOne({ _id: new ObjectId(projectId) });
        expect(String(project?.ownerUserId)).toBe(owner.toHexString());
        expect(project?.parentProjectId).toBe(guide);

        const viewer = await request(app).get("/v1/kiosks/sala-giochi/viewer").set(auth(editor));
        expect(viewer.body.viewer.quota.creations).toEqual({ used: 1, limit: 1 });
        expect(viewer.body.viewer.runs.map((r: { projectId: string }) => r.projectId)).toEqual([projectId]);
        // The owner's own view of the kiosk lists the owner's kiosk runs only (none by the owner).
        expect((await request(app).get("/v1/kiosks/sala-giochi/viewer").set(auth(owner))).body.viewer.runs).toEqual([]);
    });

    it("puts the new item on the shelf, hidden from guests until it is published", async () => {
        const kiosks = await request(app).get("/v1/users/me/kiosks").set(auth(owner));
        expect(kiosks.body.kiosks.find((k: { slug: string | null }) => k.slug === "sala-giochi").itemIds).toEqual([projectId]);
        expect((await request(app).get("/v1/kiosks/sala-giochi")).body.kiosk.items).toEqual([]);
    });

    it("refuses a run beyond the monthly count, starting nothing", async () => {
        const res = await request(app).post("/v1/kiosks/sala-giochi/runs").set(auth(editor)).send({ prompt: PROMPT });
        expect(res.status).toBe(429);
        expect(res.body.code).toBe("KIOSK_EDITOR_QUOTA_REACHED");
        expect(await (await db()).collection("background_runs").countDocuments({})).toBe(1);
    });

    it("refuses runs on a paused kiosk", async () => {
        const kiosks = await request(app).get("/v1/users/me/kiosks").set(auth(owner));
        const sala = kiosks.body.kiosks.find((k: { slug: string | null }) => k.slug === "sala-giochi");
        await request(app).patch(`/v1/users/me/kiosks/${sala.id}`).set(auth(owner)).send({ status: "paused" });
        const res = await request(app).post("/v1/kiosks/sala-giochi/runs").set(auth(owner)).send({ prompt: PROMPT });
        expect(res.status).toBe(409);
        expect(res.body.code).toBe("KIOSK_PAUSED");
    });
});
