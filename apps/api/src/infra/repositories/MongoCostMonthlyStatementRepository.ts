import { randomUUID } from "crypto";
import type { Collection, Document } from "mongodb";
import { getDb } from "../db/mongo";
import type { CostMonthlyStatement, CostMonthlyStatementSummary } from "../../domain/entities/CostMonthlyStatement";
import type { CostMonthlyStatementRepository } from "../../domain/repositories/CostMonthlyStatementRepository";

const COLLECTION = "cost_monthly_statements";

type StatementDocument = Omit<CostMonthlyStatement, "id"> & { _id: string };

function toEntity(doc: StatementDocument): CostMonthlyStatement {
    const { _id, ...rest } = doc;
    return { id: _id, ...rest };
}

function toSummary(doc: Omit<StatementDocument, "canonicalJson">): CostMonthlyStatementSummary {
    const { _id, ...rest } = doc;
    return { id: _id, ...rest };
}

/** Latest version per (account, month) among the matched documents. */
function latestPipeline(match: Document): Document[] {
    return [
        { $match: match },
        { $sort: { accountId: 1, period: 1, version: -1 } },
        { $group: { _id: { accountId: "$accountId", period: "$period" }, doc: { $first: "$$ROOT" } } },
        { $replaceRoot: { newRoot: "$doc" } },
        { $project: { canonicalJson: 0 } },
        { $sort: { period: -1, accountId: 1 } },
    ];
}

/**
 * Closed statements are written once and never updated: no method of this class changes a stored
 * document. The unique index on (accountId, period, version) makes a repeated or concurrent close
 * a no-op instead of a second statement.
 */
export class MongoCostMonthlyStatementRepository implements CostMonthlyStatementRepository {
    private indexes: Promise<unknown> | null = null;

    async ensureIndexes(): Promise<void> {
        await this.col();
    }

    private async col(): Promise<Collection<StatementDocument>> {
        const db = await getDb();
        const col = db.collection<StatementDocument>(COLLECTION);
        this.indexes ??= Promise.all([
            col.createIndex({ accountId: 1, period: 1, version: 1 }, { unique: true, name: "cost_statements_account_period_version" }),
            col.createIndex({ period: 1, accountId: 1 }, { name: "cost_statements_period" }),
        ]).catch((error: unknown) => {
            this.indexes = null;
            throw error;
        });
        await this.indexes;
        return col;
    }

    async insertClosed(statement: Omit<CostMonthlyStatement, "id">): Promise<"inserted" | "exists"> {
        const col = await this.col();
        try {
            await col.insertOne({ _id: randomUUID(), ...statement });
            return "inserted";
        } catch (error) {
            if ((error as { code?: number }).code === 11000) return "exists";
            throw error;
        }
    }

    async findLatest(accountId: string, period: string): Promise<CostMonthlyStatement | null> {
        const col = await this.col();
        const doc = await col.find({ accountId, period }).sort({ version: -1 }).limit(1).next();
        return doc ? toEntity(doc) : null;
    }

    async listLatestForAccount(accountId: string): Promise<CostMonthlyStatementSummary[]> {
        const col = await this.col();
        const docs = await col.aggregate<Omit<StatementDocument, "canonicalJson">>(latestPipeline({ accountId })).toArray();
        return docs.map(toSummary);
    }

    async listLatestForPeriod(period: string): Promise<CostMonthlyStatementSummary[]> {
        const col = await this.col();
        const docs = await col.aggregate<Omit<StatementDocument, "canonicalJson">>(latestPipeline({ period })).toArray();
        return docs.map(toSummary);
    }
}
