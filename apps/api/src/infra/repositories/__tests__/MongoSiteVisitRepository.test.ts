import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import type { MongoSiteVisitRepository as Repository } from "../MongoSiteVisitRepository";

process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = "test-access-secret-min-32-chars-!!xyz";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-min-32-chars-!!xy";
process.env.EXPORT_JWT_SECRET = "test-export-secret-min-32-chars-!!xyz";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/placeholder";

let mongod: MongoMemoryServer;
let RepositoryClass: typeof Repository;

const increment = (ownerUserId: string, projectId: string, day: string, views: number) => ({
    ownerUserId, projectId, publishId: "abc123", day, path: "/", views, internalViews: 1, uniques: 1, ips: 1, returning: 0,
    referrers: { "www.example.com": views, direct: 1 }, devices: { mobile: 0, desktop: views },
});

describe("MongoSiteVisitRepository", () => {
    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        process.env.MONGODB_URI = mongod.getUri();
        ({ MongoSiteVisitRepository: RepositoryClass } = await import("../MongoSiteVisitRepository"));
    });

    afterAll(async () => {
        const { closeDb } = await import("../../db/mongo");
        await closeDb();
        await mongod?.stop();
    });

    it("adds increments to one daily document, keeps dotted domains, and reads one owner's project only", async () => {
        const repo = new RepositoryClass();
        await repo.apply([increment("owner-a", "project-1", "2026-12-01", 2)]);
        await repo.apply([increment("owner-a", "project-1", "2026-12-01", 3), increment("owner-b", "project-1", "2026-12-01", 9), increment("owner-a", "project-2", "2026-12-01", 7)]);
        const days = await repo.listForProject({ ownerUserId: "owner-a", projectId: "project-1" }, "2026-11-01", "2026-12-31");
        expect(days).toHaveLength(1);
        expect(days[0]).toMatchObject({ day: "2026-12-01", views: 5, internalViews: 2, uniques: 2, ips: 2, returning: 0, referrers: { "www.example.com": 5, direct: 2 }, devices: { desktop: 5 } });
        expect(await repo.listForProject({ ownerUserId: "owner-a", projectId: "project-1" }, "2026-12-02", "2026-12-31")).toEqual([]);
    });

    it("sums external views per day across the owner's sites only", async () => {
        const repo = new RepositoryClass();
        await repo.apply([increment("owner-c", "project-9", "2026-11-30", 4), increment("owner-c", "project-8", "2026-11-30", 6), increment("owner-d", "project-9", "2026-11-30", 50)]);
        // increment() records one internal view per document: 4 + 6 views, 2 internal → 8 external.
        expect(await repo.externalViewsByDayForOwner("owner-c", "2026-11-01", "2026-12-31")).toEqual([{ day: "2026-11-30", views: 8, internalViews: 2 }]);
        expect(await repo.externalViewsByDayForOwner("owner-c", "2026-12-01", "2026-12-31")).toEqual([]);
    });
});
