import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MongoClient, ObjectId, type Db } from "mongodb";
import { MongoMemoryServer } from "mongodb-memory-server";
import { migrateKiosksToProjects } from "../migrate-kiosks-to-projects";

describe("migrateKiosksToProjects", () => {
    let mongod: MongoMemoryServer;
    let client: MongoClient;
    let db: Db;
    const owner = new ObjectId();
    const legacyId = "6f1c2b9e-0000-4000-8000-000000000001";
    const now = new Date("2026-12-01T10:00:00Z");

    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        client = await MongoClient.connect(mongod.getUri());
        db = client.db("test");
        await db.collection("kiosks").insertOne({
            _id: legacyId as never, ownerUserId: owner.toHexString(), slug: "sala-giochi", title: "Sala giochi", itemIds: ["p1", "p2"],
            guideProjectId: "guide-1", status: "active", skin: "console", brand: "owner", createdAt: now, updatedAt: now,
        });
        await db.collection("leaderboard_scores").insertOne({ projectId: "p1", source: { kioskId: legacyId, ipHash: "h" } });
        await db.collection("cost_transactions").insertOne({ userId: "u", kioskId: legacyId });
        await db.collection("background_runs").insertOne({ origin: { kioskId: legacyId, editorUserId: "e" } });
        await db.collection("projects").insertOne({ _id: new ObjectId(), ownerUserId: owner, name: "A site", createdAt: now });
    }, 60_000);

    afterAll(async () => {
        await client?.close();
        await mongod?.stop();
    });

    it("writes nothing on a dry run", async () => {
        const report = await migrateKiosksToProjects(db, { apply: false });
        expect(report).toMatchObject({ kiosks: 1, inserted: 1, alreadyMoved: 0 });
        expect(report.references).toEqual({ "cost_transactions.kioskId": 1, "background_runs.origin.kioskId": 1, "leaderboard_scores.source.kioskId": 1 });
        expect(await db.collection("projects").countDocuments({ kind: "kiosk" })).toBe(0);
    });

    it("moves the kiosk into a project of kind kiosk and repoints every reference, deleting nothing", async () => {
        const report = await migrateKiosksToProjects(db, { apply: true });
        expect(report).toMatchObject({ kiosks: 1, inserted: 1 });
        const kiosk = await db.collection("projects").findOne({ kind: "kiosk" });
        expect(kiosk).toMatchObject({
            ownerUserId: owner, name: "Sala giochi", parentProjectId: "guide-1", createdAt: now,
            kiosk: { slug: "sala-giochi", itemIds: ["p1", "p2"], status: "active", skin: "console", brand: "owner", updatedAt: now },
        });
        const id = kiosk!._id.toHexString();
        expect((await db.collection("leaderboard_scores").findOne({}))?.source.kioskId).toBe(id);
        expect((await db.collection("cost_transactions").findOne({}))?.kioskId).toBe(id);
        expect((await db.collection("background_runs").findOne({}))?.origin.kioskId).toBe(id);
        expect(await db.collection("kiosks").countDocuments()).toBe(1);
    });

    it("is idempotent", async () => {
        const report = await migrateKiosksToProjects(db, { apply: true });
        expect(report).toMatchObject({ kiosks: 1, inserted: 0, alreadyMoved: 1 });
        expect(await db.collection("projects").countDocuments({ kind: "kiosk" })).toBe(1);
    });

    it("finds a moved kiosk by its old id even after a rename, and never takes a slug someone else holds", async () => {
        await db.collection("projects").updateOne({ kind: "kiosk" }, { $set: { "kiosk.slug": "sala-nuova" } });
        expect(await migrateKiosksToProjects(db, { apply: true })).toMatchObject({ inserted: 0, alreadyMoved: 1 });

        const other = "6f1c2b9e-0000-4000-8000-000000000002";
        await db.collection("projects").insertOne({ _id: new ObjectId(), ownerUserId: new ObjectId(), name: "Altro", createdAt: now, kind: "kiosk", kiosk: { slug: "preso", itemIds: [], status: "active", skin: "console", brand: "owner", updatedAt: now } });
        await db.collection("kiosks").insertOne({
            _id: other as never, ownerUserId: owner.toHexString(), slug: "preso", title: "Conflitto", itemIds: [],
            status: "active", skin: "console", brand: "owner", createdAt: now, updatedAt: now,
        });
        const report = await migrateKiosksToProjects(db, { apply: true });
        expect(report).toMatchObject({ inserted: 1, slugConflicts: 1 });
        const moved = await db.collection("projects").findOne({ "kiosk.legacyId": other });
        expect(moved?.ownerUserId).toEqual(owner);
        expect(moved?.kiosk).not.toHaveProperty("slug");
    });
});
