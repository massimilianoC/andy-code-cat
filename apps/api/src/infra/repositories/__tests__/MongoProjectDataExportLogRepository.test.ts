import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import type { MongoProjectDataExportLogRepository as Repository } from "../MongoProjectDataExportLogRepository";

process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = "test-access-secret-min-32-chars-!!xyz";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-min-32-chars-!!xy";
process.env.EXPORT_JWT_SECRET = "test-export-secret-min-32-chars-!!xyz";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/placeholder";

let mongod: MongoMemoryServer;
let RepositoryClass: typeof Repository;

const tenant = { ownerUserId: "owner-a", projectId: "project-1" };
const neighbours = [
    { ownerUserId: "owner-a", projectId: "project-2" },
    { ownerUserId: "owner-b", projectId: "project-1" },
];

function entry(scope: { ownerUserId: string; projectId: string }, at: Date, rows = 1) {
    return {
        ...scope,
        userId: scope.ownerUserId,
        capability: "forms",
        filter: {},
        format: "csv" as const,
        rows,
        sha256: "a".repeat(64),
        at,
    };
}

describe("MongoProjectDataExportLogRepository", () => {
    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        process.env.MONGODB_URI = mongod.getUri();
        ({ MongoProjectDataExportLogRepository: RepositoryClass } = await import("../MongoProjectDataExportLogRepository"));
    });

    afterAll(async () => {
        const { closeDb } = await import("../../db/mongo");
        await closeDb();
        await mongod?.stop();
    });

    it("lists only the tenant's exports, newest first, page by page", async () => {
        const repo = new RepositoryClass();
        const base = Date.parse("2026-12-01T10:00:00.000Z");
        for (let i = 0; i < 3; i += 1) await repo.record(entry(tenant, new Date(base + i * 1000), i));
        for (const scope of neighbours) await repo.record(entry(scope, new Date(base + 10_000)));

        const first = await repo.listForProject(tenant, { limit: 2 });
        expect(first.map((e) => e.rows)).toEqual([2, 1]);
        expect(first.every((e) => e.ownerUserId === "owner-a" && e.projectId === "project-1")).toBe(true);
        const last = first[first.length - 1]!;
        const second = await repo.listForProject(tenant, { limit: 2, before: { at: last.at, id: last.id } });
        expect(second.map((e) => e.rows)).toEqual([0]);

        // The superadmin sees every project; a project filter narrows it.
        expect(await repo.listAll({ limit: 10 })).toHaveLength(5);
        expect((await repo.listAll({ limit: 10, projectId: "project-2" })).map((e) => e.projectId)).toEqual(["project-2"]);
    });
});
