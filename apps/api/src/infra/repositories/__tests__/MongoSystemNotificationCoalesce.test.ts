import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import type { MongoSystemNotificationRepository as Repository } from "../MongoSystemNotificationRepository";

process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = "test-access-secret-min-32-chars-!!xyz";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-min-32-chars-!!xy";
process.env.EXPORT_JWT_SECRET = "test-export-secret-min-32-chars-!!xyz";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/placeholder";

let mongod: MongoMemoryServer;
let RepositoryClass: typeof Repository;

const key = { userId: "u-1", projectId: "p-1", sourceEventType: "form_submission_received" as const, key: "contatti" };
const input = {
    userId: "u-1", projectId: "p-1", audience: "user" as const, domain: "data" as const, severity: "info" as const,
    title: "", message: "", sourceEventType: "form_submission_received" as const, metadata: { workspacePath: "/workspace/p-1" },
};
const text = (count: number) => ({ title: `${count} invii`, message: "m" });

describe("MongoSystemNotificationRepository.coalesce", () => {
    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        process.env.MONGODB_URI = mongod.getUri();
        ({ MongoSystemNotificationRepository: RepositoryClass } = await import("../MongoSystemNotificationRepository"));
    });

    afterAll(async () => {
        const { closeDb } = await import("../../db/mongo");
        await closeDb();
        await mongod?.stop();
    });

    it("counts events on one unread notification, starts a new one once it is read", async () => {
        const repo = new RepositoryClass();
        const since = new Date(Date.now() - 60_000);
        const first = await repo.coalesce(key, since, input, text);
        const second = await repo.coalesce(key, since, input, text);
        expect(second.id).toBe(first.id);
        expect(second.title).toBe("2 invii");
        expect(second.metadata).toMatchObject({ count: 2, coalesceKey: "contatti", workspacePath: "/workspace/p-1" });

        // Another form and another owner never join it.
        const other = await repo.coalesce({ ...key, key: "prenota" }, since, input, text);
        expect(other.id).not.toBe(first.id);
        const otherOwner = await repo.coalesce({ ...key, userId: "u-2" }, since, { ...input, userId: "u-2" }, text);
        expect(otherOwner.id).not.toBe(first.id);

        await repo.markRead(first.id, "u-1");
        const afterRead = await repo.coalesce(key, since, input, text);
        expect(afterRead.id).not.toBe(first.id);
        expect(afterRead.title).toBe("1 invii");

        const listed = await repo.listForUser("u-1");
        expect(listed.find((n) => n.id === first.id)?.title).toBe("2 invii");
    });

    it("starts a new notification when the last one is older than the window", async () => {
        const repo = new RepositoryClass();
        const k = { ...key, key: "vecchio" };
        const first = await repo.coalesce(k, new Date(Date.now() - 60_000), input, text);
        const later = await repo.coalesce(k, new Date(Date.now() + 1_000), input, text);
        expect(later.id).not.toBe(first.id);
    });
});
