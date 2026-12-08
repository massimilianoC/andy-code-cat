/**
 * backfill-cost-ledger-fields.ts
 *
 * Gives ledger rows written before COST_TRANSACTION_LEDGER_SPEC.md §0 (one source of truth) the two
 * fields every new row carries:
 *
 *   costBasis    — how the row was priced: "provider" (the provider's own figure), "price-table"
 *                  (the per-model table, SiliconFlow), "estimate" (the flat rate: nothing priced it)
 *   actorUserId  — who started the call; every row written so far was the paying user's own
 *
 * Optional. Old rows stay valid without it: every reader treats a row with no `costBasis` as
 * measured, so the only figure that changes after a run is the "estimated" share of a total.
 * No amount is ever touched — `totalEur`, `providerCostEur` and the rest stay exactly as written.
 * Nothing is deleted.
 *
 * Dry run by default: it reports what it would change and writes nothing. `--apply` writes.
 *
 * Run from the monorepo root, against a database you mean to change:
 *   npx tsx apps/api/src/scripts/backfill-cost-ledger-fields.ts            # dry run
 *   npx tsx apps/api/src/scripts/backfill-cost-ledger-fields.ts --apply    # writes
 */

import path from "path";
import { config as loadEnv } from "dotenv";
import { MongoClient, type Db } from "mongodb";

type CostBasis = "provider" | "price-table" | "estimate";

/** The fields of a ledger row the backfill reads. */
export interface LegacyLedgerRow {
    _id: unknown;
    userId?: string;
    actorUserId?: string;
    providerCostUsd?: number;
    costBasis?: CostBasis;
    meta?: { provider?: unknown };
}

/** What one row needs, or `null` when it already has both fields. */
export function planRow(row: LegacyLedgerRow): { costBasis?: CostBasis; actorUserId?: string } | null {
    const update: { costBasis?: CostBasis; actorUserId?: string } = {};
    if (!row.costBasis) {
        const measured = typeof row.providerCostUsd === "number" && row.providerCostUsd > 0;
        // Before the ledger carried a basis, SiliconFlow rows were priced from its per-model table
        // (it reports no charge); every other measured row came from the provider's own figure.
        update.costBasis = !measured ? "estimate" : row.meta?.provider === "siliconflow" ? "price-table" : "provider";
    }
    if (!row.actorUserId && row.userId) update.actorUserId = row.userId;
    return Object.keys(update).length > 0 ? update : null;
}

export interface BackfillReport {
    scanned: number;
    toUpdate: number;
    byBasis: Record<CostBasis, number>;
    actorFilled: number;
    written: number;
}

/** Scans the ledger; with `apply`, writes the planned fields (and only those). */
export async function backfillLedgerFields(db: Db, options: { apply: boolean; batchSize?: number }): Promise<BackfillReport> {
    const col = db.collection<LegacyLedgerRow>("cost_transactions");
    const report: BackfillReport = { scanned: 0, toUpdate: 0, byBasis: { provider: 0, "price-table": 0, estimate: 0 }, actorFilled: 0, written: 0 };
    const batchSize = options.batchSize ?? 500;
    let batch: Array<{ updateOne: { filter: { _id: unknown }; update: { $set: Record<string, unknown> } } }> = [];

    const flush = async () => {
        if (batch.length === 0) return;
        if (options.apply) {
            const result = await col.bulkWrite(batch as never, { ordered: false });
            report.written += result.modifiedCount;
        }
        batch = [];
    };

    const cursor = col.find(
        { $or: [{ costBasis: { $exists: false } }, { actorUserId: { $exists: false } }] },
        { projection: { userId: 1, actorUserId: 1, providerCostUsd: 1, costBasis: 1, "meta.provider": 1 } },
    );
    for await (const row of cursor) {
        report.scanned += 1;
        const update = planRow(row);
        if (!update) continue;
        report.toUpdate += 1;
        if (update.costBasis) report.byBasis[update.costBasis] += 1;
        if (update.actorUserId) report.actorFilled += 1;
        // Set only when still absent: a row written meanwhile with its own basis is never overwritten.
        const filter: Record<string, unknown> = { _id: row._id };
        if (update.costBasis) filter.costBasis = { $exists: false };
        batch.push({ updateOne: { filter: filter as { _id: unknown }, update: { $set: update } } });
        if (batch.length >= batchSize) await flush();
    }
    await flush();
    return report;
}

async function main(): Promise<void> {
    loadEnv({ path: path.resolve(__dirname, "../../../.env") });
    loadEnv({ path: path.resolve(__dirname, "../../../../.env.docker") });
    const uri = process.env.MONGODB_URI;
    const dbName = process.env.MONGODB_DB_NAME ?? "andy-code-cat";
    if (!uri) {
        console.error("MONGODB_URI is not set. Make sure .env or .env.docker is present.");
        process.exit(1);
    }
    const apply = process.argv.includes("--apply");
    const client = new MongoClient(uri);
    await client.connect();
    try {
        const report = await backfillLedgerFields(client.db(dbName), { apply });
        console.log(apply ? "[backfill-cost-ledger-fields] applied" : "[backfill-cost-ledger-fields] DRY RUN — nothing written (pass --apply to write)");
        console.log(JSON.stringify(report, null, 2));
    } finally {
        await client.close();
    }
}

if (require.main === module) {
    main().catch((error: unknown) => {
        console.error("[backfill-cost-ledger-fields] failed:", error);
        process.exit(1);
    });
}
