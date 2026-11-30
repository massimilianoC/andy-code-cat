/**
 * Quotas of project records (PROJECT_DATA_STORE.md §4.5): collections, records, bytes and record
 * size are refused at the limit with PROJECT_DATA_QUOTA_EXCEEDED / PROJECT_RECORD_TOO_LARGE —
 * nothing is stored past them. Small limits, real MongoDB.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import type { ManageProjectRecords } from "../ManageProjectRecords";

process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = "test-access-secret-min-32-chars-!!xyz";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-min-32-chars-!!xy";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/placeholder";

let mongod: MongoMemoryServer;
let manage: ManageProjectRecords;
const scope = { ownerUserId: "owner-a", projectId: "project-1" };

const notes = (id: string) => ({
    collection: { id, label: id, kind: "table" as const, titleField: "title", fields: [
        { key: "title", label: "Title", type: "text" as const, required: true },
        { key: "body", label: "Body", type: "longtext" as const },
    ] },
});

describe("project records quotas", () => {
    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        process.env.MONGODB_URI = mongod.getUri();
        const { ManageProjectRecords } = await import("../ManageProjectRecords");
        const { MongoRecordCollectionRepository } = await import("../../../infra/repositories/MongoRecordCollectionRepository");
        const { MongoProjectRecordRepository } = await import("../../../infra/repositories/MongoProjectRecordRepository");
        const collections = new MongoRecordCollectionRepository();
        const records = new MongoProjectRecordRepository();
        await collections.ensureIndexes();
        await records.ensureIndexes();
        manage = new ManageProjectRecords(collections, records, { exists: async () => false }, {
            collectionsPerProject: 2,
            recordsPerProject: 3,
            bytesPerProject: 400,
            recordBytes: 250,
        });
    });

    afterAll(async () => {
        const { closeDb } = await import("../../../infra/db/mongo");
        await closeDb();
        await mongod?.stop();
    });

    it("refuses a collection past the limit, and a blueprint that would pass it", async () => {
        await manage.createCollections(scope, notes("a"));
        await expect(manage.createCollections(scope, { blueprint: "catalogue" })).rejects.toMatchObject({ code: "PROJECT_DATA_QUOTA_EXCEEDED" });
        await manage.createCollections(scope, notes("b"));
        await expect(manage.createCollections(scope, notes("c"))).rejects.toMatchObject({ code: "PROJECT_DATA_QUOTA_EXCEEDED", statusCode: 409 });
        expect((await manage.overview(scope)).usage.collections).toBe(2);
    });

    it("refuses a record over the size limit", async () => {
        await expect(manage.createRecord(scope, "a", { data: { title: "x", body: "y".repeat(300) } }, "owner-a"))
            .rejects.toMatchObject({ code: "PROJECT_RECORD_TOO_LARGE", statusCode: 413 });
        await expect(manage.createRecord(scope, "a", { data: { title: "x" }, status: "published" }, "owner-a"))
            .rejects.toMatchObject({ code: "PROJECT_RECORDS_INVALID" });
    });

    it("refuses records past the project's bytes, then past its count — updates included", async () => {
        const first = await manage.createRecord(scope, "a", { data: { title: "1", body: "y".repeat(150) } }, "owner-a");
        await manage.createRecord(scope, "b", { data: { title: "2", body: "y".repeat(150) } }, "owner-a");
        await expect(manage.createRecord(scope, "a", { data: { title: "3", body: "y".repeat(150) } }, "owner-a"))
            .rejects.toMatchObject({ code: "PROJECT_DATA_QUOTA_EXCEEDED" });
        // Growing a record counts only the difference.
        await manage.updateRecord(scope, "a", first.id, { data: { title: "1", body: "y".repeat(160) }, revision: 1 });
        await expect(manage.updateRecord(scope, "a", first.id, { data: { title: "1", body: "y".repeat(210) }, revision: 2 }))
            .rejects.toMatchObject({ code: "PROJECT_DATA_QUOTA_EXCEEDED" });

        await manage.createRecord(scope, "a", { data: { title: "small" } }, "owner-a");
        await expect(manage.createRecord(scope, "b", { data: { title: "four" } }, "owner-a"))
            .rejects.toMatchObject({ code: "PROJECT_DATA_QUOTA_EXCEEDED" });
        expect((await manage.overview(scope)).usage.records).toBe(3);
    });
});
