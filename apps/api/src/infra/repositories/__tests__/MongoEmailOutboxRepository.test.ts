import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import type { MongoEmailOutboxRepository as Repository } from "../MongoEmailOutboxRepository";

process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = "test-access-secret-min-32-chars-!!xyz";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-min-32-chars-!!xy";
process.env.EXPORT_JWT_SECRET = "test-export-secret-min-32-chars-!!xyz";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/placeholder";

let mongod: MongoMemoryServer;
let RepositoryClass: typeof Repository;
const now = new Date("2026-12-01T10:00:00.000Z");
const item = (key: string) => ({
    type: "form_owner_notice" as const, idempotencyKey: key, ownerUserId: "o", projectId: "p",
    message: { to: "Owner@Example.com", subject: "s", text: "t" },
});

describe("MongoEmailOutboxRepository", () => {
    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        process.env.MONGODB_URI = mongod.getUri();
        ({ MongoEmailOutboxRepository: RepositoryClass } = await import("../MongoEmailOutboxRepository"));
    });

    afterAll(async () => {
        const { closeDb } = await import("../../db/mongo");
        await closeDb();
        await mongod?.stop();
    });

    it("queues once per idempotency key, leases due items, drops the body once sent", async () => {
        const repo = new RepositoryClass();
        expect(await repo.enqueue(item("a"), now)).toBe(true);
        expect(await repo.enqueue(item("a"), now)).toBe(false);
        expect(await repo.countSince("form_owner_notice", "p", new Date(now.getTime() - 1000))).toBe(1);

        const [claimed] = await repo.claimDue(now, 60_000, 5, 2);
        expect(claimed).toMatchObject({ status: "sending", attempts: 1, toMasked: "Ow***@Example.com" });
        // Leased: a second claim before the lease ends gets nothing.
        expect(await repo.claimDue(now, 60_000, 5, 2)).toEqual([]);

        await repo.markSent(claimed!.id, "<id@x>", now);
        const { getDb } = await import("../../db/mongo");
        const stored = await (await getDb()).collection("email_outbox").findOne({ _id: claimed!.id as never });
        expect(stored).toMatchObject({ status: "sent", messageId: "<id@x>" });
        expect(stored).not.toHaveProperty("message");
    });

    it("re-queues a temporary failure and keeps a final failure as a record without body", async () => {
        const repo = new RepositoryClass();
        await repo.enqueue(item("b"), now);
        const [first] = await repo.claimDue(now, 60_000, 5, 2);
        await repo.markFailed(first!.id, { code: "421", message: "later" }, new Date(now.getTime() + 60_000));
        expect(await repo.claimDue(now, 60_000, 5, 2)).toEqual([]);
        const [again] = await repo.claimDue(new Date(now.getTime() + 61_000), 60_000, 5, 2);
        expect(again).toMatchObject({ id: first!.id, attempts: 2, lastErrorCode: "421" });
        await repo.markFailed(again!.id, { code: "550", message: "no" }, null, now);
        const { getDb } = await import("../../db/mongo");
        const col = (await getDb()).collection("email_outbox");
        expect(await col.findOne({ _id: again!.id as never })).toMatchObject({ status: "failed", lastErrorCode: "550", message: { subject: "s" } });

        // The superadmin log never carries bodies and finds the item by its recipient's hash.
        const [listed] = await repo.search({ status: "failed", toHash: again!.toHash, limit: 10 });
        expect(listed).toMatchObject({ id: again!.id });
        expect(listed).not.toHaveProperty("message");

        // A manual retry puts it back in the queue while the body is kept…
        expect(await repo.requeueFailed(again!.id, now)).toBe(true);
        expect(await col.findOne({ _id: again!.id as never })).toMatchObject({ status: "queued", attempts: 0 });
        const [reclaimed] = await repo.claimDue(now, 60_000, 5, 2);
        await repo.markFailed(reclaimed!.id, { code: "550", message: "no" }, null, now);

        // …and after 14 days the body is dropped: no retry possible any more.
        expect(await repo.dropFailedBodies(new Date(now.getTime() + 1))).toBe(1);
        expect(await col.findOne({ _id: again!.id as never })).not.toHaveProperty("message");
        expect(await repo.requeueFailed(again!.id, now)).toBe(false);
    });

    it("claims by priority under the daily cap, gives a refused claim back, ranks items queued before the cap", async () => {
        const { getDb } = await import("../../db/mongo");
        const col = (await getDb()).collection("email_outbox");
        await col.deleteMany({});
        // Queued by a release without the cap: no priorityRank yet.
        await col.insertOne({
            _id: "old-notice" as never, type: "form_owner_notice", idempotencyKey: "old", ownerUserId: "o", toMasked: "x", toHash: "h",
            message: { to: "a@b.it", subject: "s", text: "t" }, status: "queued", attempts: 0, nextAttemptAt: now, createdAt: new Date(now.getTime() - 60_000),
        });
        const repo = new RepositoryClass();
        await repo.enqueue({ ...item("statement"), type: "cost_statement_closed" }, now);
        expect(await col.findOne({ _id: "old-notice" as never })).toMatchObject({ priorityRank: 1 });
        expect(await repo.waitingByPriority()).toEqual({ critical: 0, transactional: 1, bulk: 1 });
        expect(await repo.countDue(now, 1)).toBe(1);

        // Only critical may go: nothing of these is claimed.
        expect(await repo.claimDue(now, 60_000, 5, 0)).toEqual([]);
        // Transactional and bulk: the transactional one first, though the bulk one is not newer.
        const claimed = await repo.claimDue(now, 60_000, 5, 2);
        expect(claimed.map((entry) => entry.type)).toEqual(["form_owner_notice", "cost_statement_closed"]);
        expect(claimed[0]).not.toHaveProperty("priorityRank");
        await repo.releaseClaim(claimed[1]!.id);
        expect(await col.findOne({ _id: claimed[1]!.id as never })).toMatchObject({ status: "queued", attempts: 0 });
        expect(await col.findOne({ _id: claimed[1]!.id as never })).not.toHaveProperty("leaseUntil");
        expect(await repo.waitingByPriority()).toEqual({ critical: 0, transactional: 1, bulk: 1 });
    });
});
