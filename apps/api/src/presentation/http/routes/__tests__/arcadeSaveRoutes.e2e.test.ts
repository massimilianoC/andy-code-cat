/**
 * E2E: Arcade saves (docs/specs/ARCADE_SDK.md "Saves", PROJECT_DATA_STORE.md phase D2).
 * Real app, real MongoDB. A save is the player's, per game; every write names the revision read.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import { ObjectId } from "mongodb";
import type { Express } from "express";
import jwt from "jsonwebtoken";
import { ARCADE_STATE_LIMITS } from "@andy-code-cat/contracts";

process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = "test-access-secret-min-32-chars-!!xyz";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-min-32-chars-!!xy";
process.env.EXPORT_JWT_SECRET = "test-export-secret-min-32-chars-!!xyz";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/placeholder";
process.env.STORAGE_ADAPTER = "local";

let mongod: MongoMemoryServer;
let app: Express;

const owner = new ObjectId();
const stranger = new ObjectId();
const gameA = new ObjectId().toHexString();
const gameB = new ObjectId().toHexString();
const strangersGame = new ObjectId().toHexString();

const tokenFor = (id: ObjectId) => jwt.sign({ sub: id.toHexString(), roles: ["user"] }, process.env.JWT_ACCESS_SECRET!, { expiresIn: "1h" });

function as(id: ObjectId, projectId: string) {
    const headers = { Authorization: `Bearer ${tokenFor(id)}`, "x-project-id": projectId };
    const base = `/v1/projects/${projectId}/arcade/saves`;
    return {
        list: () => request(app).get(base).set(headers),
        load: (key: string) => request(app).get(`${base}/${key}`).set(headers),
        save: (key: string, body: unknown) => request(app).put(`${base}/${key}`).set(headers).send(body as object),
        remove: (key: string, revision?: number) => request(app).delete(`${base}/${key}${revision === undefined ? "" : `?revision=${revision}`}`).set(headers),
        data: (path: string) => request(app).get(`/v1/projects/${projectId}/data${path}`).set(headers),
    };
}

describe("Arcade saves", () => {
    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        process.env.MONGODB_URI = mongod.getUri();
        const { createApp } = await import("../../../../app");
        const { getDb } = await import("../../../../infra/db/mongo");
        const { ensureDatabaseIndexes } = await import("../../../../infra/db/ensureDatabaseIndexes");
        app = createApp();
        const db = await getDb();
        await ensureDatabaseIndexes(db);
        const now = new Date();
        await db.collection("users").insertMany([
            { _id: owner, email: "owner@example.test", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["user"], createdAt: now },
            { _id: stranger, email: "stranger@example.test", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["user"], createdAt: now },
        ]);
        await db.collection("projects").insertMany([
            { _id: new ObjectId(gameA), ownerUserId: owner, name: "Game A", presetId: "videogame", createdAt: now },
            { _id: new ObjectId(gameB), ownerUserId: owner, name: "Game B", presetId: "videogame", createdAt: now },
            { _id: new ObjectId(strangersGame), ownerUserId: stranger, name: "Not yours", presetId: "videogame", createdAt: now },
        ]);
    });

    afterAll(async () => {
        const { closeDb } = await import("../../../../infra/db/mongo");
        await closeDb();
        await mongod?.stop();
    });

    it("saves, restores and updates a slot with the revision read", async () => {
        const player = as(owner, gameA);
        const created = await player.save("slot-1", { value: { level: 2, lives: 3, name: "Ada $ok.key" }, revision: 0 });
        expect(created.status).toBe(200);
        expect(created.body).toMatchObject({ key: "slot-1", revision: 1 });

        const loaded = await player.load("slot-1");
        expect(loaded.body).toMatchObject({ key: "slot-1", revision: 1, value: { level: 2, lives: 3, name: "Ada $ok.key" } });

        const updated = await player.save("slot-1", { value: { level: 3 }, revision: 1 });
        expect(updated.body.revision).toBe(2);
        expect((await player.list()).body).toMatchObject({
            entries: [{ key: "slot-1", revision: 2 }],
            limits: { maxValueBytes: ARCADE_STATE_LIMITS.maxValueBytes, maxKeysPerPlayer: ARCADE_STATE_LIMITS.maxKeysPerPlayer },
        });
    });

    it("refuses a write with a stale revision, and a second create of the same key", async () => {
        const player = as(owner, gameA);
        const stale = await player.save("slot-1", { value: { level: 99 }, revision: 1 });
        expect(stale.status).toBe(409);
        expect(stale.body.code).toBe("STATE_REVISION_STALE");
        const again = await player.save("slot-1", { value: { level: 99 }, revision: 0 });
        expect(again.body.code).toBe("STATE_REVISION_STALE");
        expect((await player.load("slot-1")).body.value).toEqual({ level: 3 });
    });

    it("keeps each game's saves apart, and never lets another account reach them", async () => {
        expect((await as(owner, gameB).load("slot-1")).body.code).toBe("STATE_NOT_FOUND");
        expect((await as(stranger, gameA).load("slot-1")).status).toBe(403);
        // A matching header does not help when the path names another project.
        const mismatched = await request(app).get(`/v1/projects/${gameA}/arcade/saves/slot-1`)
            .set({ Authorization: `Bearer ${tokenFor(stranger)}`, "x-project-id": strangersGame });
        expect(mismatched.status).toBe(403);
    });

    it("refuses invalid keys, non-JSON bodies, oversized values and a key past the limit", async () => {
        const player = as(owner, gameB);
        expect((await player.save("Bad Key", { value: 1, revision: 0 })).body.code).toBe("STATE_INVALID");
        expect((await player.save("ok", { revision: 0 })).body.code).toBe("STATE_INVALID");
        expect((await player.save("ok", { value: 1, revision: 0, extra: true })).body.code).toBe("STATE_INVALID");
        const big = await player.save("big", { value: "x".repeat(ARCADE_STATE_LIMITS.maxValueBytes), revision: 0 });
        expect(big.status).toBe(413);
        expect(big.body.code).toBe("STATE_VALUE_TOO_LARGE");

        for (let i = 0; i < ARCADE_STATE_LIMITS.maxKeysPerPlayer; i++) {
            expect((await player.save(`k${i}`, { value: i, revision: 0 })).status).toBe(200);
        }
        const over = await player.save("one-more", { value: 1, revision: 0 });
        expect(over.status).toBe(409);
        expect(over.body.code).toBe("STATE_KEY_LIMIT");
        // Updating an existing key is still allowed at the limit.
        expect((await player.save("k0", { value: "updated", revision: 1 })).status).toBe(200);
    });

    it("removes a key only with the revision read", async () => {
        const player = as(owner, gameA);
        await player.save("progress", { value: { stars: 1 }, revision: 0 });
        expect((await player.remove("progress")).body.code).toBe("STATE_INVALID");
        expect((await player.remove("progress", 7)).body.code).toBe("STATE_REVISION_STALE");
        expect((await player.remove("progress", 1)).status).toBe(204);
        expect((await player.remove("progress", 1)).body.code).toBe("STATE_NOT_FOUND");
    });

    it("shows the saves in the owner's data panel, with their limits, and clears them there", async () => {
        const owners = as(owner, gameA);
        const summary = await owners.data("");
        const saves = summary.body.capabilities.find((capability: { id: string }) => capability.id === "arcade_saves");
        expect(saves).toMatchObject({
            label: "Arcade saves",
            records: 1,
            policy: { maxRecordBytes: ARCADE_STATE_LIMITS.maxValueBytes, maxRecordsPerSubject: ARCADE_STATE_LIMITS.maxKeysPerPlayer, atLimit: "refuse" },
            groups: [{ id: "slot-1", records: 1 }],
        });
        const records = await owners.data("/arcade_saves/records");
        expect(records.body.items[0]).toMatchObject({ groupId: "slot-1", data: { player: `user:${owner.toHexString()}`, revision: 2, value: { level: 3 } } });

        const cleared = await request(app).post(`/v1/projects/${gameA}/data/arcade_saves/clear`)
            .set({ Authorization: `Bearer ${tokenFor(owner)}`, "x-project-id": gameA })
            .send({ confirm: "arcade_saves" });
        expect(cleared.body).toEqual({ removed: 1 });
        expect((await owners.load("slot-1")).body.code).toBe("STATE_NOT_FOUND");
        expect((await as(owner, gameB).list()).body.entries.length).toBe(ARCADE_STATE_LIMITS.maxKeysPerPlayer);
    });
});
