import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MongoClient, type Db } from "mongodb";
import { MongoMemoryServer } from "mongodb-memory-server";
import { backfillLedgerFields, planRow } from "../backfill-cost-ledger-fields";

describe("planRow", () => {
    it("marks a row with no provider cost as an estimate", () => {
        expect(planRow({ _id: 1, userId: "u", providerCostUsd: 0 })).toEqual({ costBasis: "estimate", actorUserId: "u" });
    });

    it("marks a measured SiliconFlow row as a price-table figure, any other as the provider's", () => {
        expect(planRow({ _id: 1, userId: "u", actorUserId: "u", providerCostUsd: 0.01, meta: { provider: "siliconflow" } }))
            .toEqual({ costBasis: "price-table" });
        expect(planRow({ _id: 1, userId: "u", actorUserId: "u", providerCostUsd: 0.01, meta: { provider: "openrouter" } }))
            .toEqual({ costBasis: "provider" });
    });

    it("leaves a row that already has both fields alone", () => {
        expect(planRow({ _id: 1, userId: "u", actorUserId: "editor", costBasis: "provider", providerCostUsd: 0 })).toBeNull();
    });
});

describe("backfillLedgerFields", () => {
    let mongod: MongoMemoryServer;
    let client: MongoClient;
    let db: Db;

    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        client = new MongoClient(mongod.getUri());
        await client.connect();
        db = client.db("backfill-test");
        await db.collection("cost_transactions").insertMany([
            { _id: "a" as never, userId: "u-1", providerCostUsd: 0.02, totalEur: 0.0208, meta: { provider: "openrouter" }, status: "settled" },
            { _id: "b" as never, userId: "u-1", providerCostUsd: 0, totalEur: 0.0116, meta: { provider: "lmstudio" }, status: "settled" },
            { _id: "c" as never, userId: "u-1", providerCostUsd: 0.001, totalEur: 0.001, meta: { provider: "siliconflow" }, status: "settled" },
            { _id: "d" as never, userId: "u-2", actorUserId: "u-2", costBasis: "provider", providerCostUsd: 1, totalEur: 1, status: "settled" },
        ]);
    });

    afterAll(async () => {
        await client.close();
        await mongod.stop();
    });

    it("a dry run reports and writes nothing", async () => {
        const before = await db.collection("cost_transactions").find({}).sort({ _id: 1 }).toArray();
        const report = await backfillLedgerFields(db, { apply: false });
        expect(report).toMatchObject({ scanned: 3, toUpdate: 3, written: 0, actorFilled: 3, byBasis: { provider: 1, "price-table": 1, estimate: 1 } });
        const after = await db.collection("cost_transactions").find({}).sort({ _id: 1 }).toArray();
        expect(after).toEqual(before);
    });

    it("--apply adds the fields and never touches an amount", async () => {
        const totalsBefore = (await db.collection("cost_transactions").find({}).sort({ _id: 1 }).toArray()).map((row) => row.totalEur);
        const report = await backfillLedgerFields(db, { apply: true, batchSize: 2 });
        expect(report.written).toBe(3);

        const rows = await db.collection("cost_transactions").find({}).sort({ _id: 1 }).toArray();
        expect(rows.map((row) => row.totalEur)).toEqual(totalsBefore);
        expect(rows.map((row) => [row._id, row.costBasis, row.actorUserId])).toEqual([
            ["a", "provider", "u-1"],
            ["b", "estimate", "u-1"],
            ["c", "price-table", "u-1"],
            ["d", "provider", "u-2"],
        ]);
        expect(await db.collection("cost_transactions").countDocuments()).toBe(4);
    });

    it("is idempotent: a second run finds nothing to do", async () => {
        const report = await backfillLedgerFields(db, { apply: true });
        expect(report).toMatchObject({ scanned: 0, toUpdate: 0, written: 0 });
    });
});
