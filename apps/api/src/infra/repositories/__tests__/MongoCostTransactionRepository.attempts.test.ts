import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import type { CostTransaction } from "../../../domain/entities/CostTransaction";
import type { ICostTransactionRepository } from "../../../domain/repositories/ICostTransactionRepository";

process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = "test-access-secret-min-32-chars-!!xyz";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-min-32-chars-!!xy";
process.env.EXPORT_JWT_SECRET = "test-export-secret-min-32-chars-!!xyz";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/placeholder";

/**
 * C0 ledger completeness: every provider attempt gets a row, and the attempts that cost nothing
 * measurable are written at 0 EUR with `costBasis` "none" or "unknown". Those rows must leave every
 * customer figure exactly as it was: sums, counts, medians, activity, statements.
 */

type Row = Omit<CostTransaction, "id" | "createdAt"> & { createdAt?: Date };

const RATES = { usdToEurRate: 0.9, platformMarkupPct: 0.1, infraCostPct: 0.05, fixedFeeEur: 0, textEurPer1kTokens: 0.005, imageEurPerAsset: 0.1, videoEurPerAsset: 0.2 };
let seq = 0;

function row(over: Partial<Row> & { totalEur: number }): Row {
    seq += 1;
    return {
        txId: `TX-20261201-${String(seq).padStart(8, "0")}`,
        userId: "u-1",
        projectId: "p-1",
        resourceType: "llm.chat",
        resourceSubtype: "m-1",
        providerCostUsd: over.totalEur,
        providerCostEur: over.totalEur,
        infraCostEur: 0,
        platformMarkupEur: 0,
        ratesSnapshot: RATES,
        units: { totalTokens: 1_000 },
        sourceRef: {},
        meta: { provider: "openrouter", model: "m-1" },
        status: "settled",
        ...over,
    };
}

/** A 0 EUR attempt row as the gateway writes it: same account, project, model and sources as the billed ones. */
function attempt(attemptId: string, basis: "none" | "unknown", over: Partial<Row> = {}): Row {
    return row({
        totalEur: 0, providerCostUsd: 0, providerCostEur: 0, costBasis: basis, attemptId,
        outcome: basis === "none" ? "failed" : "interrupted", actionId: "act-1", units: {}, ...over,
    });
}

let mongod: MongoMemoryServer;
let repo: ICostTransactionRepository;

const DEC = new Date("2026-12-05T10:00:00Z");
const NOV = new Date("2026-11-20T10:00:00Z");
const windowStart = new Date("2026-11-01T00:00:00Z");

/** Rows in a stable order: the lists sort by `createdAt` only and groups come unordered. */
const byTxId = (rows: CostTransaction[]) => [...rows].sort((a, b) => a.txId.localeCompare(b.txId));

async function snapshot() {
    const activity = await repo.activityByUser("u-1", windowStart);
    const listProject = await repo.listByProject("p-1", { page: 1, limit: 50 });
    const listUser = await repo.listByUser("u-1", { page: 1, limit: 50 });
    return {
        sumCost: await repo.sumCost({ userId: "u-1" }),
        sumCostKiosk: await repo.sumCost({ kioskId: "k-1", kioskGuest: true }),
        sumCostLog: await repo.sumCost({ promptExecutionLogId: "log-1" }),
        sumByUser: await repo.sumByUser("u-1"),
        sumByProject: await repo.sumByProject("p-1"),
        sumByKioskProject: await repo.sumByProject("k-1", { withKioskRows: true }),
        breakdownProject: await repo.breakdownByTypeForProject("p-1"),
        breakdownUser: await repo.breakdownByTypeForUser("u-1"),
        breakdownPlatform: await repo.breakdownByTypePlatform(),
        trendProject: await repo.trendByProject("p-1", 30),
        trendUser: await repo.trendByUser("u-1", 30),
        trendPlatform: await repo.trendPlatform(30),
        usage: await repo.usageSummary({ userId: "u-1" }),
        usagePlatform: await repo.usageSummary({}),
        activity: { ...activity, byProject: [...activity.byProject].sort((a, b) => a.projectId.localeCompare(b.projectId)) },
        sources: await repo.costsForSources({ promptExecutionLogIds: ["log-1"], assetIds: ["asset-1"] }),
        statement: await repo.listForStatement({ from: windowStart, to: new Date("2027-01-01T00:00:00Z"), userId: "u-1" }),
        statementPlatform: await repo.listForStatement({ from: windowStart, to: new Date("2027-01-01T00:00:00Z") }),
        listProject: { ...listProject, items: byTxId(listProject.items) },
        listUser: { ...listUser, items: byTxId(listUser.items) },
        bySourceRef: byTxId(await repo.findBySourceRef({ promptExecutionLogId: "log-1" })),
        projects: await repo.summarizeProjectsByUser("u-1"),
        topUser: await repo.topProjectsByUser("u-1"),
        topPlatform: await repo.topProjectsPlatform(),
    };
}

describe("cost ledger: attempt rows", () => {
    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        process.env.MONGODB_URI = mongod.getUri();
        const { MongoCostTransactionRepository } = await import("../MongoCostTransactionRepository");
        repo = new MongoCostTransactionRepository();
    });

    afterAll(async () => {
        const { closeDb } = await import("../../db/mongo");
        await closeDb();
        await mongod?.stop();
    });

    it("writes one row per attempt: the same attempt twice returns the row already stored", async () => {
        const first = await repo.create(attempt("att-dup", "none", { userId: "u-dup", projectId: "p-dup" }));
        const second = await repo.create(attempt("att-dup", "none", { userId: "u-dup", projectId: "p-dup", txId: "TX-20261201-OTHER000" }));

        expect(first.id).toBe("att-dup");
        // The stored row, not the second write: its txId is the first's.
        expect(second).toEqual(await repo.findById("att-dup"));
        expect(second.txId).toBe(first.txId);
        const { getDb } = await import("../../db/mongo");
        const col = (await getDb()).collection("cost_transactions");
        expect(await col.countDocuments({ attemptId: "att-dup" })).toBe(1);
        // The indexes are created at boot (ensureDatabaseIndexes), not by the reads and writes above.
        await (repo as unknown as { ensureIndexes(): Promise<void> }).ensureIndexes();
        const indexes = await col.indexes();
        expect(indexes.find((index) => index.key.attemptId === 1)).toMatchObject({
            unique: true, partialFilterExpression: { attemptId: { $type: "string" } },
        });
        // Rows without an attempt keep their own random id and never collide.
        const a = await repo.create(row({ totalEur: 0.01, userId: "u-dup", projectId: "p-dup" }));
        const b = await repo.create(row({ totalEur: 0.01, userId: "u-dup", projectId: "p-dup" }));
        expect(a.id).not.toBe(b.id);
        expect(a).not.toHaveProperty("attemptId");
    });

    it("leaves sums, counts, medians, activity and statements unchanged when none/unknown rows join", async () => {
        // Today's ledger: legacy rows (no basis), provider and estimate rows, a voided row, a kiosk
        // guest's row, an interrupted generation, media with an asset.
        const billed: Row[] = [
            row({ totalEur: 0.01, createdAt: NOV, costBasis: undefined, sourceRef: { promptExecutionLogId: "log-1" } }),
            row({ totalEur: 0.02, createdAt: NOV, costBasis: "provider" }),
            row({ totalEur: 0.03, createdAt: DEC, costBasis: "provider", units: { totalTokens: 3_000 } }),
            row({ totalEur: 0.05, createdAt: DEC, costBasis: "estimate", sourceRef: { promptExecutionLogId: "log-1" } }),
            row({ totalEur: 0.07, createdAt: DEC, costBasis: "price-table", projectId: "p-2", meta: { provider: "siliconflow", model: "m-2" } }),
            row({ totalEur: 0.04, createdAt: DEC, costBasis: "provider", meta: { provider: "openrouter", model: "m-1", interrupted: true } }),
            row({ totalEur: 0.09, createdAt: DEC, costBasis: "provider", status: "voided" }),
            row({ totalEur: 0.06, createdAt: DEC, costBasis: "provider", kioskId: "k-1", kioskGuest: true }),
            row({
                totalEur: 0.11, createdAt: DEC, costBasis: "price-table", resourceType: "image.gen", resourceSubtype: "flux",
                units: { imageCount: 1 }, sourceRef: { assetId: "asset-1" }, meta: { provider: "siliconflow", model: "flux" },
            }),
            row({ totalEur: 0.5, createdAt: DEC, costBasis: "provider", userId: "u-2", projectId: "p-9" }),
        ];
        for (const tx of billed) await repo.create(tx);
        const before = await snapshot();
        expect(before.usage.topModels[0]?.medianEur).toBeGreaterThan(0);
        expect(before.statement).toHaveLength(9); // u-1's rows written in the statement range, voided included

        // The attempts C0 records from now on: same account, project, model, sources and kiosk.
        const attempts: Row[] = [
            attempt("att-1", "none", { createdAt: DEC }),
            attempt("att-2", "unknown", { createdAt: DEC }),
            attempt("att-3", "none", { createdAt: NOV, sourceRef: { promptExecutionLogId: "log-1" } }),
            attempt("att-4", "unknown", { createdAt: DEC, kioskId: "k-1", kioskGuest: true }),
            attempt("att-5", "none", { createdAt: DEC, resourceType: "image.gen", resourceSubtype: "flux", sourceRef: { assetId: "asset-1" }, meta: { provider: "siliconflow", model: "flux" } }),
            attempt("att-6", "unknown", { createdAt: DEC, projectId: "p-2", meta: { provider: "siliconflow", model: "m-2" } }),
            attempt("att-7", "none", { createdAt: DEC, userId: "u-2", projectId: "p-9" }),
            attempt("att-8", "none", { createdAt: DEC, outcome: "rejected" }),
            // A failure that reported tokens: still never counted.
            attempt("att-9", "unknown", { createdAt: DEC, units: { totalTokens: 9_999 } }),
        ];
        for (const tx of attempts) await repo.create(tx);

        expect(await snapshot()).toEqual(before);
    });

    it("lets the superadmin list see every row and filter by outcome and basis", async () => {
        const all = await repo.listAll({ userId: "u-1" }, { page: 1, limit: 100 });
        expect(all.items.some((tx) => tx.costBasis === "none")).toBe(true);
        expect(all.items.some((tx) => tx.costBasis === "unknown")).toBe(true);

        const none = await repo.listAll({ costBasis: "none" }, { page: 1, limit: 100 });
        expect(none.items.length).toBeGreaterThan(0);
        expect(none.items.every((tx) => tx.costBasis === "none")).toBe(true);

        const failed = await repo.listAll({ outcome: "failed" }, { page: 1, limit: 100 });
        expect(failed.items.map((tx) => tx.attemptId).sort()).toEqual(["att-1", "att-3", "att-5", "att-7", "att-dup"]);

        // Rows written before outcomes existed: succeeded, or interrupted when `meta.interrupted`.
        const interrupted = await repo.listAll({ outcome: "interrupted", userId: "u-1" }, { page: 1, limit: 100 });
        expect(interrupted.items.map((tx) => tx.attemptId ?? `legacy:${tx.totalEur}`).sort()).toEqual(
            ["att-2", "att-4", "att-6", "att-9", "legacy:0.04"],
        );
        const succeeded = await repo.listAll({ outcome: "succeeded", userId: "u-1" }, { page: 1, limit: 100 });
        expect(succeeded.items).toHaveLength(8); // every billed u-1 row except the interrupted one
        expect(succeeded.items.every((tx) => tx.outcome === undefined && !tx.meta.interrupted)).toBe(true);

        const rejected = await repo.listAll({ outcome: "rejected" }, { page: 1, limit: 100 });
        expect(rejected.items.map((tx) => tx.attemptId)).toEqual(["att-8"]);
    });
});
