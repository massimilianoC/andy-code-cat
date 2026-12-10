import { promises as fs } from "fs";
import os from "os";
import path from "path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import type { AttemptMarker } from "../../../domain/billing/ports/UsageOutbox";
import type { UsageAttemptRow, UsageSink } from "../../../domain/billing/ports/UsageSink";
import type { MongoUsageOutbox as OutboxClass } from "../MongoUsageOutbox";
import type { ReconcileCostAttempts as ReconcilerClass } from "../../../application/billing/ReconcileCostAttempts";
import type { CostTransactionService as ServiceClass } from "../../../application/cost/CostTransactionService";
import type { MongoCostTransactionRepository as RepoClass } from "../../repositories/MongoCostTransactionRepository";

process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = "test-access-secret-min-32-chars-!!xyz";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-min-32-chars-!!xy";
process.env.EXPORT_JWT_SECRET = "test-export-secret-min-32-chars-!!xyz";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/placeholder";

let mongod: MongoMemoryServer;
let MongoUsageOutbox: typeof OutboxClass;
let ReconcileCostAttempts: typeof ReconcilerClass;
let service: ServiceClass;
let repo: RepoClass;
let closeDb: () => Promise<void>;
let getDb: () => Promise<import("mongodb").Db>;
let spoolDir: string;

const NOW = new Date("2026-12-10T12:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000);

function marker(attemptId: string, openedAt: Date): AttemptMarker {
    return {
        attemptId,
        openedAt,
        deadlineAt: new Date(openedAt.getTime() + 3_600_000),
        ctx: {
            userId: "u-1", projectId: "p-1", actorUserId: "u-2", kioskId: "k-1", actionId: "act-1",
            resourceType: "llm.chat", provider: "openrouter", model: "m-1", sourceRef: { promptExecutionLogId: "log-1" },
        },
    };
}

function pricedRow(attemptId: string, occurredAt: Date): UsageAttemptRow {
    const input = {
        userId: "u-1", projectId: "p-1", resourceType: "llm.chat" as const, resourceSubtype: "m-1",
        providerCostUsd: 0.01, providerCostSource: "provider" as const, units: { totalTokens: 100 },
        meta: { provider: "openrouter", model: "m-1" }, attemptId, outcome: "succeeded" as const, actionId: "act-1", occurredAt,
    };
    return { ...service.price(input), input };
}

const ledgerSink: UsageSink = { write: async (row) => { await service.recordAttempt(row); } };

describe("MongoUsageOutbox and ReconcileCostAttempts", () => {
    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        process.env.MONGODB_URI = mongod.getUri();
        ({ MongoUsageOutbox } = await import("../MongoUsageOutbox"));
        ({ ReconcileCostAttempts } = await import("../../../application/billing/ReconcileCostAttempts"));
        const { CostTransactionService } = await import("../../../application/cost/CostTransactionService");
        const { MongoCostTransactionRepository } = await import("../../repositories/MongoCostTransactionRepository");
        ({ closeDb, getDb } = await import("../../db/mongo"));
        service = CostTransactionService.instance;
        repo = new MongoCostTransactionRepository();
    });

    afterAll(async () => {
        await closeDb();
        await mongod.stop();
    });

    beforeEach(async () => {
        const db = await getDb();
        await db.collection("cost_attempt_markers").deleteMany({});
        await db.collection("cost_transactions").deleteMany({});
        spoolDir = await fs.mkdtemp(path.join(os.tmpdir(), "andy-outbox-test-"));
    });

    function reconciler(outbox: OutboxClass) {
        return new ReconcileCostAttempts({
            markers: outbox, ledger: repo, sink: ledgerSink, price: (input) => service.price(input), now: () => NOW,
        });
    }

    it("opens, lists stale and settles markers, with an index on openedAt", async () => {
        const outbox = new MongoUsageOutbox(spoolDir);
        await outbox.open(marker("old", hoursAgo(3)));
        await outbox.open(marker("old", hoursAgo(3))); // opening twice keeps one marker
        await outbox.open(marker("fresh", hoursAgo(0.1)));

        const stale = await outbox.listStale(hoursAgo(1));
        expect(stale.map((m) => m.attemptId)).toEqual(["old"]);
        expect(stale[0]!.openedAt).toBeInstanceOf(Date);
        expect(stale[0]!.ctx).toMatchObject({ userId: "u-1", kioskId: "k-1", model: "m-1" });

        await outbox.settle("old");
        expect(await outbox.listStale(hoursAgo(1))).toEqual([]);
        const indexes = await (await getDb()).collection("cost_attempt_markers").indexes();
        expect(indexes.some((i) => i.key.openedAt === 1)).toBe(true);
    });

    it("a stale marker without a row gets exactly one interrupted/unknown row at 0 EUR, and re-runs change nothing", async () => {
        const outbox = new MongoUsageOutbox(spoolDir);
        await outbox.open(marker("orphan", hoursAgo(2)));
        await outbox.open(marker("young", hoursAgo(0.5)));

        expect(await reconciler(outbox).run()).toEqual({ interrupted: 1, alreadyRecorded: 0, failed: 0 });
        const row = await repo.findById("orphan");
        expect(row).toMatchObject({
            attemptId: "orphan", outcome: "interrupted", costBasis: "unknown", totalEur: 0, providerCostEur: 0,
            userId: "u-1", projectId: "p-1", kioskId: "k-1", actionId: "act-1", resourceType: "llm.chat",
        });
        expect(await repo.findById("young")).toBeNull();
        expect((await outbox.listStale(NOW)).map((m) => m.attemptId)).toEqual(["young"]);

        expect(await reconciler(outbox).run()).toEqual({ interrupted: 0, alreadyRecorded: 0, failed: 0 });
        expect(await (await getDb()).collection("cost_transactions").countDocuments({ attemptId: "orphan" })).toBe(1);
    });

    it("a stale marker whose row exists is only deleted", async () => {
        const outbox = new MongoUsageOutbox(spoolDir);
        await ledgerSink.write(pricedRow("done", hoursAgo(2)));
        await outbox.open(marker("done", hoursAgo(2)));

        expect(await reconciler(outbox).run()).toEqual({ interrupted: 0, alreadyRecorded: 1, failed: 0 });
        expect(await outbox.listStale(NOW)).toEqual([]);
        const row = await repo.findById("done");
        expect(row).toMatchObject({ outcome: "succeeded" });
        expect(row!.totalEur).toBeGreaterThan(0);
    });

    it("spool replay writes the row once, restores occurredAt as a Date, and a duplicate is a no-op", async () => {
        const outbox = new MongoUsageOutbox(spoolDir);
        const occurredAt = new Date("2026-12-09T08:30:00Z");
        await outbox.spool(pricedRow("spooled", occurredAt));
        expect((await fs.readFile(outbox.spoolFile, "utf8")).trim().split("\n")).toHaveLength(1);

        // The first write did land (late) before the replay.
        await ledgerSink.write(pricedRow("spooled", occurredAt));
        expect(await outbox.drain(ledgerSink)).toBe(1);
        expect(await (await getDb()).collection("cost_transactions").countDocuments({ attemptId: "spooled" })).toBe(1);
        await expect(fs.access(outbox.spoolFile)).rejects.toThrow(); // truncated after the replay
        expect(await outbox.drain(ledgerSink)).toBe(0);
    });

    it("keeps a row whose replay fails and replays a dead process's file with its Date restored", async () => {
        const failing: UsageSink = { write: async () => { throw new Error("ledger down"); } };
        const outbox = new MongoUsageOutbox(spoolDir);
        await outbox.spool(pricedRow("later", hoursAgo(5)));
        expect(await outbox.drain(failing)).toBe(0);
        expect((await fs.readFile(outbox.spoolFile, "utf8")).trim().split("\n")).toHaveLength(1);
        expect(await outbox.drain(ledgerSink)).toBe(1);

        const occurredAt = new Date("2026-12-08T07:00:00Z");
        await fs.writeFile(path.join(spoolDir, "spool-2147483646-deadbeef.jsonl"), `${JSON.stringify(pricedRow("from-dead", occurredAt))}\n`);
        const seen: UsageAttemptRow[] = [];
        const capture: UsageSink = { write: async (row) => { seen.push(row); await ledgerSink.write(row); } };
        expect(await outbox.drain(capture)).toBe(1);
        expect(seen[0]!.input.occurredAt).toBeInstanceOf(Date);
        expect(seen[0]!.input.occurredAt!.toISOString()).toBe(occurredAt.toISOString());
        expect((await repo.findById("from-dead"))!.createdAt.toISOString()).toBe(occurredAt.toISOString());
    });
});
