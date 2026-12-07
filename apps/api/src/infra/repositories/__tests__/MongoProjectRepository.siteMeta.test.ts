import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import { ObjectId } from "mongodb";
import type { MongoProjectRepository as Repository } from "../MongoProjectRepository";

process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = "test-access-secret-min-32-chars-!!xyz";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-min-32-chars-!!xy";
process.env.EXPORT_JWT_SECRET = "test-export-secret-min-32-chars-!!xyz";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/placeholder";

let mongod: MongoMemoryServer;
let RepositoryClass: typeof Repository;

const meta = (synopsis: string, source: "brief" | "user" = "brief") => ({ synopsis, tags: ["gatti"], source, updatedAt: new Date("2026-12-07T18:00:00Z") });

describe("MongoProjectRepository — site meta written once", () => {
    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        process.env.MONGODB_URI = mongod.getUri();
        ({ MongoProjectRepository: RepositoryClass } = await import("../MongoProjectRepository"));
    });

    afterAll(async () => {
        const { closeDb } = await import("../../db/mongo");
        await closeDb();
        await mongod?.stop();
    });

    it("writes only when absent, even when two writes race; the owner's edit replaces it", async () => {
        const repo = new RepositoryClass();
        const owner = new ObjectId().toHexString();
        const project = await repo.create(owner, "Miagolo");
        expect(project.siteMeta).toBeUndefined();

        const results = await Promise.all([repo.setSiteMetaIfAbsent(project.id, owner, meta("first")), repo.setSiteMetaIfAbsent(project.id, owner, meta("second"))]);
        expect(results.filter(Boolean)).toHaveLength(1);
        const stored = (await repo.findById(project.id))!.siteMeta!;
        expect(["first", "second"]).toContain(stored.synopsis);

        expect(await repo.setSiteMetaIfAbsent(project.id, owner, meta("later brief"))).toBe(false);
        const edited = await repo.setSiteMeta(project.id, owner, meta("mine", "user"));
        expect(edited?.siteMeta).toMatchObject({ synopsis: "mine", source: "user" });
        expect(await repo.setSiteMetaIfAbsent(project.id, owner, meta("brief again"))).toBe(false);
        expect((await repo.findById(project.id))!.siteMeta!.synopsis).toBe("mine");
    });

    it("never writes another owner's project", async () => {
        const repo = new RepositoryClass();
        const owner = new ObjectId().toHexString();
        const stranger = new ObjectId().toHexString();
        const project = await repo.create(owner, "Altro");
        expect(await repo.setSiteMetaIfAbsent(project.id, stranger, meta("x"))).toBe(false);
        expect(await repo.setSiteMeta(project.id, stranger, meta("x", "user"))).toBeNull();
        expect((await repo.findById(project.id))!.siteMeta).toBeUndefined();
    });
});
