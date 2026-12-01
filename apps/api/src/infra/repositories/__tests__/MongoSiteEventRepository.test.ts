import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import type { MongoSiteEventRepository as Repository } from "../MongoSiteEventRepository";

process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = "test-access-secret-min-32-chars-!!xyz";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-min-32-chars-!!xy";
process.env.EXPORT_JWT_SECRET = "test-export-secret-min-32-chars-!!xyz";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/placeholder";

let mongod: MongoMemoryServer;
let RepositoryClass: typeof Repository;

const inc = (ownerUserId: string, pages: Record<string, number>) => ({
    ownerUserId, projectId: "p-1", publishId: "abc123", day: "2026-12-01",
    pages, forms: { stored: 1, failed: 0 }, refused: { "data.X": 1 },
    errors: { e1: { message: "a.b is undefined", file: "script.js", line: 7, count: 1 } },
});

describe("MongoSiteEventRepository", () => {
    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        process.env.MONGODB_URI = mongod.getUri();
        ({ MongoSiteEventRepository: RepositoryClass } = await import("../MongoSiteEventRepository"));
    });

    afterAll(async () => {
        const { closeDb } = await import("../../db/mongo");
        await closeDb();
        await mongod?.stop();
    });

    it("adds daily totals, keeps dotted keys, and reads one owner's project only", async () => {
        const repo = new RepositoryClass();
        await repo.apply([inc("owner-a", { "chi.siamo": 2 })]);
        await repo.apply([inc("owner-a", { "chi.siamo": 1, menu: 1 }), inc("owner-b", { menu: 9 })]);
        const days = await repo.listForProject({ ownerUserId: "owner-a", projectId: "p-1" }, "2026-11-01", "2026-12-31");
        expect(days).toHaveLength(1);
        expect(days[0]).toMatchObject({ pages: { "chi.siamo": 3, menu: 1 }, forms: { stored: 2, failed: 0 }, refused: { "data.X": 2 } });
        expect(days[0]!.errors.e1).toEqual({ message: "a.b is undefined", file: "script.js", line: 7, count: 2 });
    });
});
