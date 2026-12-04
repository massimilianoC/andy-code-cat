import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import type { Db } from "mongodb";
import type { MongoPreviewSnapshotRepository as Repo } from "../MongoPreviewSnapshotRepository";

// Owner, 2026-12-04: two versions of a project never share a number. The server numbers them once,
// in creation order; a deleted version leaves a gap, nothing is renumbered.
let mongod: MongoMemoryServer;
let db: Db;
let repo: Repo;

const artifacts = { html: "<main></main>", css: "", js: "" };
const save = (projectId: string, parentSnapshotId?: string) =>
    repo.create({ projectId, conversationId: "c", parentSnapshotId, artifacts, activate: true });

describe("version numbers", () => {
    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        process.env.MONGODB_URI = mongod.getUri();
        process.env.JWT_ACCESS_SECRET ??= "test-access-secret-at-least-32-characters";
        process.env.JWT_REFRESH_SECRET ??= "test-refresh-secret-at-least-32-characters";
        const { getDb } = await import("../../db/mongo");
        db = await getDb();
        const { MongoPreviewSnapshotRepository } = await import("../MongoPreviewSnapshotRepository");
        repo = new MongoPreviewSnapshotRepository();
    });

    afterAll(async () => {
        const { closeDb } = await import("../../db/mongo");
        await closeDb();
        await mongod.stop();
    });

    it("gives a branch from an old version its own number, not the chain depth", async () => {
        const v1 = await save("p-branch");
        const v2 = await save("p-branch", v1.id);
        const branch = await save("p-branch", v1.id);
        expect([v1.versionNumber, v2.versionNumber, branch.versionNumber]).toEqual([1, 2, 3]);
    });

    it("never reuses the number of a deleted version", async () => {
        await save("p-delete");
        const v2 = await save("p-delete");
        await repo.deleteById("p-delete", v2.id);
        expect((await save("p-delete")).versionNumber).toBe(3);
    });

    it("numbers versions saved before numbers existed by creation order, before the next one", async () => {
        const at = (minute: number) => new Date(Date.UTC(2026, 10, 1, 10, minute));
        await db.collection("preview_snapshots").insertMany([
            { _id: "old-2", projectId: "p-old", conversationId: "c", isActive: false, artifacts, createdAt: at(2) },
            { _id: "old-1", projectId: "p-old", conversationId: "c", isActive: false, artifacts, createdAt: at(1) },
        ] as never[]);
        const listed = await repo.listByProject("p-old");
        expect(listed.map((s) => [s.id, s.versionNumber])).toEqual([["old-2", 2], ["old-1", 1]]);
        expect((await save("p-old")).versionNumber).toBe(3);
    });

    it("gives distinct numbers to versions saved at the same moment", async () => {
        const saved = await Promise.all(Array.from({ length: 8 }, () => save("p-race")));
        expect(new Set(saved.map((s) => s.versionNumber)).size).toBe(8);
    });
});
