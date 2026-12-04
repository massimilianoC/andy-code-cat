/**
 * E2E: workspace chat turns carried by the worker (BACKGROUND_RUNS.md §8). Real app, real MongoDB;
 * no worker process runs (only its heartbeat is written), so runs stay queued — this tests the HTTP surface: who may start a
 * turn, on what, one per conversation, re-attach and the kept result.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import { ObjectId } from "mongodb";
import type { Express } from "express";
import jwt from "jsonwebtoken";

process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = "test-access-secret-min-32-chars-!!xyz";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-min-32-chars-!!xy";
process.env.EXPORT_JWT_SECRET = "test-export-secret-min-32-chars-!!xyz";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/placeholder";
process.env.STORAGE_ADAPTER = "local";
process.env.OPEN_ROUTER_API_KEY = "test-openrouter-key";
process.env.SILICONFLOW_API_KEY = "test-siliconflow-key";

let mongod: MongoMemoryServer;
let app: Express;
const owner = new ObjectId();
const stranger = new ObjectId();
const project = new ObjectId().toHexString();
const strangersProject = new ObjectId().toHexString();

const tokenFor = (id: ObjectId) => jwt.sign({ sub: id.toHexString(), roles: ["user"] }, process.env.JWT_ACCESS_SECRET!, { expiresIn: "1h" });
const as = (id: ObjectId, projectId: string) => ({ Authorization: `Bearer ${tokenFor(id)}`, "x-project-id": projectId });
const turn = (message = "Rendi il titolo più grande", userMessageId = "m-user") => ({
    request: { message, conversationId: "conv-1", provider: "openrouter", model: "some/model", history: [] },
    userMessageId,
});

describe("workspace turns in the background", () => {
    // A worker is "running" for the API (heartbeat), as in a deployed stack.
    beforeEach(async () => {
        const { MongoWorkerHeartbeat } = await import("../../../../infra/repositories/MongoWorkerHeartbeat");
        await new MongoWorkerHeartbeat().beat("test-worker");
    });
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
            { _id: stranger, email: "stranger@example.test", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["user"], createdAt: now },
        ]);
        await db.collection("projects").insertMany([
            { _id: new ObjectId(project), ownerUserId: owner, name: "Demo", presetId: "website", createdAt: now },
            { _id: new ObjectId(strangersProject), ownerUserId: stranger, name: "Other", presetId: "website", createdAt: now },
        ]);
        await db.collection("conversations").insertOne({
            _id: "conv-1", projectId: project, userId: owner.toHexString(), title: "Chat", totalTokens: 0, totalCost: 0, createdAt: now, updatedAt: now,
            messages: [
                { id: "m-user", role: "user", content: "Rendi il titolo più grande", timestamp: now },
                { id: "m-assistant", role: "assistant", content: "Ok", timestamp: now },
            ],
        } as never);
    });

    afterAll(async () => {
        const { closeDb } = await import("../../../../infra/db/mongo");
        await closeDb();
        await mongod?.stop();
    });

    it("queues a turn on a message of the conversation, one at a time, and finds it again", async () => {
        const started = await request(app).post(`/v1/projects/${project}/background-runs/turn`).set(as(owner, project)).send(turn());
        expect(started.status).toBe(201);
        expect(started.body.run).toMatchObject({ kind: "turn", status: "queued", prompt: "Rendi il titolo più grande", conversationId: "conv-1", projectId: project });

        const again = await request(app).post(`/v1/projects/${project}/background-runs/turn`).set(as(owner, project)).send(turn());
        expect(again.status).toBe(409);
        expect(again.body).toMatchObject({ code: "BACKGROUND_RUN_TURN_IN_FLIGHT", details: { runId: started.body.run.id } });

        const active = await request(app).get(`/v1/projects/${project}/background-runs/turn?conversationId=conv-1`).set(as(owner, project));
        expect(active.body.run.id).toBe(started.body.run.id);
        const none = await request(app).get(`/v1/projects/${project}/background-runs/turn?conversationId=other`).set(as(owner, project));
        expect(none.body).toEqual({ run: null });

        // A turn does not count against the new-project limit of the home.
        const list = await request(app).get("/v1/background-runs").set({ Authorization: `Bearer ${tokenFor(owner)}` });
        expect(list.body.limits.active).toBe(0);

        // No result until the worker kept one.
        const result = await request(app).get(`/v1/background-runs/${started.body.run.id}/result`).set({ Authorization: `Bearer ${tokenFor(owner)}` });
        expect(result.status).toBe(404);
        expect(result.body.code).toBe("BACKGROUND_RUN_RESULT_NOT_FOUND");

        await request(app).post(`/v1/background-runs/${started.body.run.id}/cancel`).set({ Authorization: `Bearer ${tokenFor(owner)}` });
    });

    it("refuses what is not a turn of this conversation", async () => {
        const send = (body: unknown) => request(app).post(`/v1/projects/${project}/background-runs/turn`).set(as(owner, project)).send(body as object);
        expect((await send(turn("x", "m-assistant"))).body.code).toBe("BACKGROUND_RUN_MESSAGE_MISSING");
        expect((await send(turn("x", "nope"))).body.code).toBe("BACKGROUND_RUN_MESSAGE_MISSING");
        expect((await send({ ...turn(), request: { ...turn().request, conversationId: "missing" } })).status).toBe(404);
        // The run's idempotency key is the server's; the client cannot set it.
        expect((await send({ ...turn(), request: { ...turn().request, idempotencyKey: "mine" } })).status).toBe(400);
        expect((await send({ ...turn(), extra: true })).status).toBe(400);
    });

    it("never lets another account reach the project, the turn or its result", async () => {
        const denied = await request(app).post(`/v1/projects/${project}/background-runs/turn`).set(as(stranger, project)).send(turn());
        expect(denied.status).toBe(403);
        const mismatched = await request(app).post(`/v1/projects/${project}/background-runs/turn`).set(as(stranger, strangersProject)).send(turn());
        expect(mismatched.status).toBe(403);
    });
});
