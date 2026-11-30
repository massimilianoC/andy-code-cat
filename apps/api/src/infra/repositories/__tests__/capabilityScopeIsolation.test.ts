/**
 * Every record-storing capability repository keeps each tenant's data to itself
 * (scopeIsolationHarness.ts). A new capability adds its suite to SUITES.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import type { Db } from "mongodb";
import { assertCaseIsolated, NEIGHBOURS, publicMethods, TENANT, type IsolationSuite, type SeededIds, type TenantScope } from "./scopeIsolationHarness";
import type { MongoFormSubmissionRepository } from "../MongoFormSubmissionRepository";
import type { MongoLeaderboardRepository } from "../MongoLeaderboardRepository";

process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = "test-access-secret-min-32-chars-!!xyz";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-min-32-chars-!!xy";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/placeholder";

let mongod: MongoMemoryServer;
let db: Db;
let FormRepository: typeof MongoFormSubmissionRepository;
let LeaderboardRepository: typeof MongoLeaderboardRepository;

const IN_A_DAY = () => new Date(Date.now() + 24 * 60 * 60 * 1000);

async function seedEach(create: (scope: TenantScope, group: string, rank: number) => Promise<{ id: string }>): Promise<SeededIds> {
    const ids: SeededIds = { tenant: [], neighbours: [] };
    for (const group of ["main", "other"]) {
        ids.tenant.push((await create(TENANT, group, 1)).id);
        for (const [index, neighbour] of NEIGHBOURS.entries()) {
            // Neighbours rank higher, so a leaking ranking or ordering shows up at the top.
            ids.neighbours.push((await create(neighbour, group, 10 + index)).id);
        }
    }
    return ids;
}

const leaderboardSuite: IsolationSuite<MongoLeaderboardRepository> = {
    collection: "leaderboard_scores",
    repository: () => new LeaderboardRepository(),
    internal: ["col", "ensureIndexes"],
    seed: (repo) => seedEach((scope, boardId, rank) => repo.create({ ...scope, boardId }, { player: "ABC", score: rank * 100 })),
    cases: {
        create: async (repo) => ({ returned: await repo.create({ ...TENANT, boardId: "main" }, { player: "NEW", score: 5 }) }),
        top: async (repo) => {
            const top = await repo.top({ ...TENANT, boardId: "main" }, 10);
            expect(top).toHaveLength(1);
            return { returned: top };
        },
        rankOf: async (repo) => {
            const [own] = await repo.top({ ...TENANT, boardId: "main" }, 1);
            if (!own) throw new Error("the tenant's board is empty");
            expect(await repo.rankOf({ ...TENANT, boardId: "main" }, own)).toBe(1);
            return {};
        },
        deleteById: async (repo, ids) => {
            for (const id of ids.neighbours) expect(await repo.deleteById({ ...TENANT, boardId: "main" }, id)).toBe(false);
            return {};
        },
        prune: async (repo) => {
            expect(await repo.prune({ ...TENANT, boardId: "main" }, 0)).toBe(1);
            return {};
        },
        bestPerProject: async (repo) => {
            const rows = await repo.bestPerProject(TENANT.ownerUserId, "main");
            expect(rows.map((row) => row.projectId).sort()).toEqual(["project-1", "project-2"]);
            return { returned: rows, level: "owner" };
        },
        boards: async (repo) => {
            const boards = await repo.boards(TENANT);
            expect(boards.map((board) => [board.boardId, board.entries])).toEqual([["main", 1], ["other", 1]]);
            return {};
        },
        listNewest: async (repo) => {
            const page = await repo.listNewest(TENANT, { skip: 0, limit: 50 });
            expect(page.total).toBe(2);
            return { returned: page.items };
        },
        deleteInProject: async (repo, ids) => {
            for (const id of ids.neighbours) expect(await repo.deleteInProject(TENANT, id)).toBe(false);
            return {};
        },
        clear: async (repo) => {
            expect(await repo.clear(TENANT)).toBe(2);
            return {};
        },
    },
};

const formSuite: IsolationSuite<MongoFormSubmissionRepository> = {
    collection: "form_submissions",
    repository: () => new FormRepository(),
    internal: ["col", "ensureIndexes"],
    seed: (repo) => seedEach((scope, formId) => repo.create({ ...scope, formId }, {
        publishId: "pub", snapshotId: "snap", fields: { name: "Ada", email: "ada@example.test" }, privacyNoticeVersion: "v1", ipHash: "h",
    }, IN_A_DAY())),
    cases: {
        create: async (repo) => ({
            returned: await repo.create({ ...TENANT, formId: "main" }, {
                publishId: "pub", snapshotId: "snap", fields: { name: "New" }, privacyNoticeVersion: "v1", ipHash: "h",
            }, IN_A_DAY()),
        }),
        usage: async (repo) => {
            const usage = await repo.usage({ ...TENANT, formId: "main" });
            expect([usage.formRecords, usage.projectRecords]).toEqual([1, 2]);
            return {};
        },
        groups: async (repo) => {
            const groups = await repo.groups(TENANT);
            expect(groups.map((group) => [group.formId, group.records])).toEqual([["main", 1], ["other", 1]]);
            return {};
        },
        list: async (repo) => {
            const page = await repo.list(TENANT, { page: 1, limit: 50, search: "ada" });
            expect(page.total).toBe(2);
            return { returned: page.items };
        },
        listNewest: async (repo) => {
            const items = await repo.listNewest(TENANT, undefined, 50);
            expect(items).toHaveLength(2);
            return { returned: items };
        },
        deleteById: async (repo, ids) => {
            for (const id of ids.neighbours) expect(await repo.deleteById(TENANT, id)).toBe(false);
            return {};
        },
        deleteMany: async (repo) => {
            expect(await repo.deleteMany(TENANT)).toBe(2);
            return {};
        },
    },
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const SUITES: Array<[string, () => IsolationSuite<any>]> = [
    ["leaderboard_scores", () => leaderboardSuite],
    ["form_submissions", () => formSuite],
];

describe("capability repositories keep each tenant's records to itself", () => {
    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        process.env.MONGODB_URI = mongod.getUri();
        ({ MongoFormSubmissionRepository: FormRepository } = await import("../MongoFormSubmissionRepository"));
        ({ MongoLeaderboardRepository: LeaderboardRepository } = await import("../MongoLeaderboardRepository"));
        const { getDb } = await import("../../db/mongo");
        db = await getDb();
    });

    afterAll(async () => {
        const { closeDb } = await import("../../db/mongo");
        await closeDb();
        await mongod?.stop();
    });

    describe.each(SUITES)("%s", (_name, suite) => {
        it("has an isolation case for every method of the repository", () => {
            const s = suite();
            expect(Object.keys(s.cases).sort()).toEqual(publicMethods(s.repository(), s.internal));
        });

        it("isolates every method", async () => {
            const s = suite();
            for (const method of Object.keys(s.cases)) {
                await assertCaseIsolated(db, s, method);
            }
        });
    });
});
