import { randomUUID } from "crypto";
import type { Collection, Document } from "mongodb";
import { getDb } from "../db/mongo";
import type {
    ICostTransactionRepository,
    CostSummary,
    CostTypeBreakdown,
    CostTrendPoint,
    CostScope,
    PageOpts,
    PagedResult,
    ProjectCostRows,
    AdminCostFilter,
    LedgerCostBucket,
    LedgerModelUsage,
    LedgerSourceCosts,
    LedgerUsageSummary,
    LedgerUserActivity,
} from "../../domain/repositories/ICostTransactionRepository";
import { DELETED_USER_ID } from "../../domain/repositories/ICostTransactionRepository";
import { microCredits, type MicroCredits } from "../../domain/billing/Money";
import { int64Of, toBigIntAmount } from "../db/int64";
import {
    MEDIA_GENERATION_RESOURCE_TYPES,
    NON_BILLABLE_COST_BASES,
    type AttemptOutcome,
    type CostTransaction,
    type CostSourceRef,
} from "../../domain/entities/CostTransaction";

/**
 * The cost ledger. Append-only: rows are inserted, never updated or deleted. The one exception is
 * `anonymizeUser` (account deletion, rule 12). The static test `ledgerAppendOnly.test.ts` holds it.
 */
const COLLECTION = "cost_transactions";

/**
 * The rows a customer figure reads: every row except the 0 EUR records of attempts that cost nothing
 * measurable (`costBasis` "unknown" or "none"). A row with no basis (written before 2026-12-08)
 * stays billable, so every figure computed before these rows existed is unchanged.
 */
export const BILLABLE: Document = { costBasis: { $nin: [...NON_BILLABLE_COST_BASES] } };

const isDuplicateKey = (error: unknown) => (error as { code?: unknown } | null)?.code === 11000;

/** An outcome filter; a row written before outcomes existed reads as succeeded, or interrupted with `meta.interrupted`. */
function outcomeMatch(outcome: AttemptOutcome): Document {
    const legacy = { outcome: { $exists: false } };
    if (outcome === "succeeded") return { $or: [{ outcome }, { ...legacy, "meta.interrupted": { $ne: true } }] };
    if (outcome === "interrupted") return { $or: [{ outcome }, { ...legacy, "meta.interrupted": true }] };
    return { outcome };
}

interface CostTransactionDocument extends Omit<CostTransaction, "id"> {
    _id: string;
}

function toEntity(doc: CostTransactionDocument): CostTransaction {
    const { _id, creditsMicro, ...rest } = doc as CostTransactionDocument & { creditsMicro?: unknown };
    // Stored as int64; an entity carries it as a safe integer (one row is far below 2^53 micro-credits).
    return { id: _id, ...rest, ...(creditsMicro !== undefined && creditsMicro !== null ? { creditsMicro: Number(toBigIntAmount(creditsMicro)) } : {}) };
}

function toDoc(tx: Omit<CostTransaction, "id" | "createdAt"> & { createdAt?: Date }): Omit<CostTransactionDocument, "_id"> {
    return {
        txId: tx.txId,
        userId: tx.userId,
        // The actor defaults to the account that pays: every call made today is the owner's own.
        actorUserId: tx.actorUserId ?? tx.userId,
        ...(tx.kioskId ? { kioskId: tx.kioskId } : {}),
        ...(tx.kioskGuest ? { kioskGuest: true as const } : {}),
        ...(tx.guestIpKey ? { guestIpKey: tx.guestIpKey } : {}),
        projectId: tx.projectId,
        resourceType: tx.resourceType,
        resourceSubtype: tx.resourceSubtype,
        providerCostUsd: tx.providerCostUsd,
        providerCostEur: tx.providerCostEur,
        infraCostEur: tx.infraCostEur,
        platformMarkupEur: tx.platformMarkupEur,
        totalEur: tx.totalEur,
        ...(tx.costBasis ? { costBasis: tx.costBasis } : {}),
        ...(tx.attemptId ? { attemptId: tx.attemptId } : {}),
        ...(tx.outcome ? { outcome: tx.outcome } : {}),
        ...(tx.actionId ? { actionId: tx.actionId } : {}),
        ...(tx.providerRequestId ? { providerRequestId: tx.providerRequestId } : {}),
        ...(tx.rateCardVersion !== undefined ? { rateCardVersion: tx.rateCardVersion } : {}),
        // int64 in the collection, so the balance sums integers.
        ...(tx.creditsMicro !== undefined ? { creditsMicro: int64Of(tx.creditsMicro) as unknown as number } : {}),
        ...(tx.charge !== undefined ? { charge: tx.charge } : {}),
        ratesSnapshot: tx.ratesSnapshot,
        units: tx.units,
        sourceRef: tx.sourceRef,
        meta: tx.meta,
        status: tx.status,
        voidedByTxId: tx.voidedByTxId,
        createdAt: tx.createdAt ?? new Date(),
    };
}

/** The `$match` of a scope, settled billable rows only. */
function scopeMatch(scope: CostScope): Document {
    const match: Document = { status: "settled", ...BILLABLE };
    if (scope.userId) match.userId = scope.userId;
    if (scope.projectId) match.projectId = scope.projectId;
    if (scope.promptExecutionLogId) match["sourceRef.promptExecutionLogId"] = scope.promptExecutionLogId;
    if (scope.kioskId) match.kioskId = scope.kioskId;
    if (scope.kioskGuest) match.kioskGuest = true;
    if (scope.guestIpKey) match.guestIpKey = scope.guestIpKey;
    if (scope.since) match.createdAt = { $gte: scope.since };
    return match;
}

const isMedia = { $in: ["$resourceType", [...MEDIA_GENERATION_RESOURCE_TYPES]] };
const isEstimate = { $eq: ["$costBasis", "estimate"] };
const tokensOf = { $ifNull: ["$units.totalTokens", 0] };

/** Sum, count and tokens of a group of rows. */
const costBucket = {
    totalEur: { $sum: "$totalEur" },
    totalTokens: { $sum: tokensOf },
    txCount: { $sum: 1 },
};

function toBucket(row: { totalEur?: number; totalTokens?: number; txCount?: number } | undefined): LedgerCostBucket {
    return { totalEur: row?.totalEur ?? 0, totalTokens: row?.totalTokens ?? 0, txCount: row?.txCount ?? 0 };
}

async function collection(): Promise<Collection<CostTransactionDocument>> {
    const db = await getDb();
    return db.collection<CostTransactionDocument>(COLLECTION);
}

/** A project's rows; a kiosk's also those that carry its id (ProjectCostRows). */
function projectRowsMatch(projectId: string, rows?: ProjectCostRows): Document {
    return rows?.withKioskRows ? { $or: [{ projectId }, { kioskId: projectId }] } : { projectId };
}

async function buildSumPipeline(match: Document): Promise<CostSummary> {
    const col = await collection();
    const rows = await col.aggregate<Omit<CostSummary, "estimatedEur"> & { estimatedEur?: number }>([
        { $match: { ...match, status: "settled", ...BILLABLE } },
        {
            $group: {
                _id: null,
                totalEur: { $sum: "$totalEur" },
                providerCostEur: { $sum: "$providerCostEur" },
                infraCostEur: { $sum: "$infraCostEur" },
                platformMarkupEur: { $sum: "$platformMarkupEur" },
                estimatedEur: { $sum: { $cond: [isEstimate, "$totalEur", 0] } },
                txCount: { $sum: 1 },
            },
        },
    ]).toArray();

    const row = rows[0];
    return {
        totalEur: row?.totalEur ?? 0,
        providerCostEur: row?.providerCostEur ?? 0,
        infraCostEur: row?.infraCostEur ?? 0,
        platformMarkupEur: row?.platformMarkupEur ?? 0,
        estimatedEur: row?.estimatedEur ?? 0,
        txCount: row?.txCount ?? 0,
    };
}

async function buildBreakdownPipeline(match: Document): Promise<CostTypeBreakdown[]> {
    const col = await collection();
    const rows = await col.aggregate<{
        _id: string;
        totalEur: number;
        providerCostEur: number;
        infraCostEur: number;
        platformMarkupEur: number;
        txCount: number;
    }>([
        { $match: { ...match, status: "settled", ...BILLABLE } },
        {
            $group: {
                _id: "$resourceType",
                totalEur: { $sum: "$totalEur" },
                providerCostEur: { $sum: "$providerCostEur" },
                infraCostEur: { $sum: "$infraCostEur" },
                platformMarkupEur: { $sum: "$platformMarkupEur" },
                txCount: { $sum: 1 },
            },
        },
        { $sort: { totalEur: -1 } },
    ]).toArray();

    return rows.map((r) => ({
        resourceType: r._id,
        totalEur: r.totalEur ?? 0,
        providerCostEur: r.providerCostEur ?? 0,
        infraCostEur: r.infraCostEur ?? 0,
        platformMarkupEur: r.platformMarkupEur ?? 0,
        txCount: r.txCount ?? 0,
    }));
}

async function buildTrendPipeline(match: Document, days: number): Promise<CostTrendPoint[]> {
    const col = await collection();
    const fromDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

    const rows = await col.aggregate<{ _id: string; totalEur: number; txCount: number }>([
        { $match: { ...match, status: "settled", ...BILLABLE, createdAt: { $gte: fromDate } } },
        {
            $group: {
                _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
                totalEur: { $sum: "$totalEur" },
                txCount: { $sum: 1 },
            },
        },
        { $sort: { _id: 1 } },
    ]).toArray();

    return rows.map((r) => ({ date: r._id, totalEur: r.totalEur ?? 0, txCount: r.txCount ?? 0 }));
}

export class MongoCostTransactionRepository implements ICostTransactionRepository {
    /**
     * The ledger's indexes, created once at boot (ensureDatabaseIndexes), never on a read: the spend
     * gate sums this collection before every paid call of a prepaid account.
     */
    async ensureIndexes(): Promise<void> {
        const col = await collection();
        await Promise.all([
            col.createIndex({ userId: 1, createdAt: -1 }),
            col.createIndex({ projectId: 1, createdAt: -1 }),
            col.createIndex({ userId: 1, projectId: 1, createdAt: -1 }),
            col.createIndex({ resourceType: 1, createdAt: -1 }),
            col.createIndex({ createdAt: -1 }),
            col.createIndex({ status: 1 }),
            col.createIndex({ txId: 1 }, { unique: true }),
            col.createIndex({ kioskId: 1, createdAt: -1 }, { sparse: true }),
            // The per-IP guest spending cap (C2 §10.8): a guest network's rows since the start of the day.
            col.createIndex({ guestIpKey: 1, createdAt: -1 }, { name: "cost_transactions_guest_ip", partialFilterExpression: { guestIpKey: { $type: "string" } } }),
            col.createIndex({ "sourceRef.conversationId": 1 }, { sparse: true }),
            col.createIndex({ "sourceRef.promptExecutionLogId": 1 }, { sparse: true }),
            col.createIndex({ "sourceRef.assetId": 1 }, { sparse: true }),
            // One row per provider attempt (the row's `_id` is the attempt id as well).
            col.createIndex({ attemptId: 1 }, { unique: true, partialFilterExpression: { attemptId: { $type: "string" } } }),
            // The charged rows of an account: the debit side of its balance (C1).
            col.createIndex({ userId: 1 }, { name: "cost_transactions_charged_by_user", partialFilterExpression: { charge: true } }),
        ]);
    }

    private async col(): Promise<Collection<CostTransactionDocument>> {
        return collection();
    }

    async create(tx: Omit<CostTransaction, "id" | "createdAt"> & { createdAt?: Date }): Promise<CostTransaction> {
        const col = await this.col();
        // An attempt's row is stored under its attempt id: a second write of it is a duplicate key.
        const id = tx.attemptId ?? randomUUID();
        const doc: CostTransactionDocument = { _id: id, ...toDoc(tx) };
        try {
            await col.insertOne(doc as unknown as Parameters<typeof col.insertOne>[0]);
        } catch (error) {
            if (tx.attemptId && isDuplicateKey(error)) {
                // Already written (a retry of the same attempt): that row is the answer.
                const existing = await col.findOne({ attemptId: tx.attemptId } as unknown as Parameters<typeof col.findOne>[0]);
                if (existing) return toEntity(existing);
            }
            throw error;
        }
        return toEntity(doc);
    }

    async findById(id: string): Promise<CostTransaction | null> {
        const col = await this.col();
        const doc = await col.findOne({ _id: id } as unknown as Parameters<typeof col.findOne>[0]);
        return doc ? toEntity(doc) : null;
    }

    async findBySourceRef(ref: Partial<CostSourceRef>): Promise<CostTransaction[]> {
        const col = await this.col();
        const query: Document = { ...BILLABLE };
        for (const [k, v] of Object.entries(ref)) {
            if (v !== undefined) query[`sourceRef.${k}`] = v;
        }
        const docs = await col.find(query as unknown as Parameters<typeof col.find>[0]).sort({ createdAt: -1 }).limit(50).toArray();
        return docs.map(toEntity);
    }

    async sumByProject(projectId: string, rows?: ProjectCostRows): Promise<CostSummary> {
        return buildSumPipeline(projectRowsMatch(projectId, rows));
    }

    async sumByUser(userId: string, fromDate?: Date): Promise<CostSummary> {
        const match: Document = { userId };
        if (fromDate) match.createdAt = { $gte: fromDate };
        return buildSumPipeline(match);
    }

    async sumCost(scope: CostScope): Promise<number> {
        const col = await collection();
        const rows = await col.aggregate<{ totalEur: number }>([
            { $match: scopeMatch(scope) },
            { $group: { _id: null, totalEur: { $sum: "$totalEur" } } },
        ]).toArray();
        return rows[0]?.totalEur ?? 0;
    }

    async breakdownByTypeForProject(projectId: string, rows?: ProjectCostRows): Promise<CostTypeBreakdown[]> {
        return buildBreakdownPipeline(projectRowsMatch(projectId, rows));
    }

    async breakdownByTypeForUser(userId: string, fromDate?: Date): Promise<CostTypeBreakdown[]> {
        const match: Document = { userId };
        if (fromDate) match.createdAt = { $gte: fromDate };
        return buildBreakdownPipeline(match);
    }

    async breakdownByTypePlatform(fromDate?: Date, toDate?: Date): Promise<CostTypeBreakdown[]> {
        const match: Document = {};
        if (fromDate || toDate) {
            match.createdAt = {};
            if (fromDate) match.createdAt.$gte = fromDate;
            if (toDate) match.createdAt.$lte = toDate;
        }
        return buildBreakdownPipeline(match);
    }

    async trendByProject(projectId: string, days: number, rows?: ProjectCostRows): Promise<CostTrendPoint[]> {
        return buildTrendPipeline(projectRowsMatch(projectId, rows), days);
    }

    async trendByUser(userId: string, days: number): Promise<CostTrendPoint[]> {
        return buildTrendPipeline({ userId }, days);
    }

    async trendPlatform(days: number): Promise<CostTrendPoint[]> {
        return buildTrendPipeline({}, days);
    }

    async usageSummary(scope: CostScope, topModels = 10): Promise<LedgerUsageSummary> {
        const col = await collection();
        type ModelRow = {
            _id: { kind?: string; provider?: string; model?: string };
            calls?: number;
            totalEur?: number;
            totalTokens?: number;
            costPercentiles?: Array<number | null>;
            tokenMedian?: number | null;
        };
        const rows = await col.aggregate<{
            totals: Array<{ totalEur?: number; textEur?: number; mediaEur?: number; estimatedEur?: number; totalTokens?: number; textCalls?: number; mediaCalls?: number }>;
            models: ModelRow[];
        }>([
            { $match: scopeMatch(scope) },
            {
                $facet: {
                    totals: [{
                        $group: {
                            _id: null,
                            totalEur: { $sum: "$totalEur" },
                            textEur: { $sum: { $cond: [isMedia, 0, "$totalEur"] } },
                            mediaEur: { $sum: { $cond: [isMedia, "$totalEur", 0] } },
                            estimatedEur: { $sum: { $cond: [isEstimate, "$totalEur", 0] } },
                            totalTokens: { $sum: tokensOf },
                            textCalls: { $sum: { $cond: [isMedia, 0, 1] } },
                            mediaCalls: { $sum: { $cond: [isMedia, 1, 0] } },
                        },
                    }],
                    models: [
                        {
                            $group: {
                                _id: {
                                    kind: { $cond: [isMedia, "media", "text"] },
                                    provider: { $ifNull: ["$meta.provider", "unknown"] },
                                    model: { $ifNull: ["$meta.model", { $ifNull: ["$resourceSubtype", "unknown"] }] },
                                },
                                calls: { $sum: 1 },
                                totalEur: { $sum: "$totalEur" },
                                totalTokens: { $sum: tokensOf },
                                // MongoDB 7+: typical and large calls, not only the mean.
                                costPercentiles: { $percentile: { input: "$totalEur", p: [0.5, 0.9], method: "approximate" } },
                                tokenMedian: { $median: { input: "$units.totalTokens", method: "approximate" } },
                            },
                        },
                        { $sort: { totalEur: -1, calls: -1 } },
                        // `$limit` must be positive; a caller that wants totals only asks for 0.
                        { $limit: Math.max(1, topModels) },
                    ],
                },
            },
        ]).toArray();

        const totals = rows[0]?.totals?.[0];
        const models: LedgerModelUsage[] = (rows[0]?.models ?? []).slice(0, topModels).map((row) => ({
            kind: row._id.kind === "media" ? "media" : "text",
            provider: row._id.provider ?? "unknown",
            model: row._id.model ?? "unknown",
            calls: row.calls ?? 0,
            totalEur: row.totalEur ?? 0,
            totalTokens: row.totalTokens ?? 0,
            ...(typeof row.costPercentiles?.[0] === "number" ? { medianEur: row.costPercentiles[0] } : {}),
            ...(typeof row.costPercentiles?.[1] === "number" ? { p90Eur: row.costPercentiles[1] } : {}),
            ...(typeof row.tokenMedian === "number" ? { medianTokens: row.tokenMedian } : {}),
        }));
        return {
            totalEur: totals?.totalEur ?? 0,
            textEur: totals?.textEur ?? 0,
            mediaEur: totals?.mediaEur ?? 0,
            estimatedEur: totals?.estimatedEur ?? 0,
            totalTokens: totals?.totalTokens ?? 0,
            textCalls: totals?.textCalls ?? 0,
            mediaCalls: totals?.mediaCalls ?? 0,
            topModels: models,
        };
    }

    async activityByUser(userId: string, windowStart: Date): Promise<LedgerUserActivity> {
        const col = await collection();
        type Row = { _id: unknown; totalEur?: number; totalTokens?: number; txCount?: number; mediaEur?: number; lastAt?: Date };
        const rows = await col.aggregate<{ byProject: Row[]; byMonth: Row[]; byDay: Row[]; window: Row[] }>([
            { $match: scopeMatch({ userId }) },
            {
                $facet: {
                    byProject: [{
                        $group: {
                            _id: "$projectId",
                            ...costBucket,
                            mediaEur: { $sum: { $cond: [isMedia, "$totalEur", 0] } },
                            lastAt: { $max: "$createdAt" },
                        },
                    }],
                    byMonth: [
                        { $group: { _id: { $dateToString: { format: "%Y-%m", date: "$createdAt", timezone: "UTC" } }, ...costBucket } },
                        { $sort: { _id: 1 } },
                    ],
                    byDay: [
                        { $match: { createdAt: { $gte: windowStart } } },
                        { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: "UTC" } }, ...costBucket } },
                        { $sort: { _id: 1 } },
                    ],
                    window: [{ $match: { createdAt: { $gte: windowStart } } }, { $group: { _id: null, ...costBucket } }],
                },
            },
        ]).toArray();
        const result = rows[0];
        return {
            byProject: (result?.byProject ?? []).map((row) => ({
                projectId: String(row._id),
                ...toBucket(row),
                mediaEur: row.mediaEur ?? 0,
                lastAt: row.lastAt,
            })),
            byMonth: (result?.byMonth ?? []).map((row) => ({ month: String(row._id), ...toBucket(row) })),
            byDay: (result?.byDay ?? []).map((row) => ({ day: String(row._id), ...toBucket(row) })),
            window: toBucket(result?.window?.[0]),
        };
    }

    async costsForSources(ids: { promptExecutionLogIds: readonly string[]; assetIds: readonly string[] }): Promise<LedgerSourceCosts> {
        const result: LedgerSourceCosts = { byPromptExecutionLogId: {}, byAssetId: {} };
        if (ids.promptExecutionLogIds.length === 0 && ids.assetIds.length === 0) return result;
        const col = await collection();
        const rows = await col.aggregate<{ _id: { log?: string; asset?: string; media?: boolean }; totalEur: number }>([
            {
                $match: {
                    status: "settled",
                    ...BILLABLE,
                    $or: [
                        { "sourceRef.promptExecutionLogId": { $in: [...ids.promptExecutionLogIds] } },
                        { "sourceRef.assetId": { $in: [...ids.assetIds] } },
                    ],
                },
            },
            { $group: { _id: { log: "$sourceRef.promptExecutionLogId", asset: "$sourceRef.assetId", media: isMedia }, totalEur: { $sum: "$totalEur" } } },
        ]).toArray();
        const logIds = new Set(ids.promptExecutionLogIds);
        const assetIds = new Set(ids.assetIds);
        for (const row of rows) {
            if (row._id.log && logIds.has(row._id.log)) {
                result.byPromptExecutionLogId[row._id.log] = (result.byPromptExecutionLogId[row._id.log] ?? 0) + row.totalEur;
            }
            // A generated asset costs its generation; an upload's enrichment rows are not its price.
            if (row._id.media && row._id.asset && assetIds.has(row._id.asset)) {
                result.byAssetId[row._id.asset] = (result.byAssetId[row._id.asset] ?? 0) + row.totalEur;
            }
        }
        return result;
    }

    async listForStatement(range: { from: Date; to: Date; userId?: string }): Promise<CostTransaction[]> {
        const col = await collection();
        const query: Document = { createdAt: { $gte: range.from, $lt: range.to }, ...BILLABLE };
        if (range.userId) query.userId = range.userId;
        const docs = await col
            .find(query as unknown as Parameters<typeof col.find>[0], { projection: { sourceRef: 0 } })
            .sort({ createdAt: 1, txId: 1 })
            .toArray();
        return docs.map((doc) => toEntity({ ...doc, sourceRef: {} } as CostTransactionDocument));
    }

    async listByProject(projectId: string, opts: PageOpts, rows?: ProjectCostRows): Promise<PagedResult<CostTransaction>> {
        const col = await this.col();
        const skip = (opts.page - 1) * opts.limit;
        const query = { ...projectRowsMatch(projectId, rows), ...BILLABLE } as unknown as Parameters<typeof col.find>[0];
        const [docs, total] = await Promise.all([
            col.find(query).sort({ createdAt: -1 }).skip(skip).limit(opts.limit).toArray(),
            col.countDocuments(query),
        ]);
        return { items: docs.map(toEntity), total, page: opts.page, limit: opts.limit };
    }

    async listByUser(userId: string, opts: PageOpts): Promise<PagedResult<CostTransaction>> {
        const col = await this.col();
        const skip = (opts.page - 1) * opts.limit;
        const query = { userId, ...BILLABLE } as unknown as Parameters<typeof col.find>[0];
        const [docs, total] = await Promise.all([
            col.find(query).sort({ createdAt: -1 }).skip(skip).limit(opts.limit).toArray(),
            col.countDocuments(query),
        ]);
        return { items: docs.map(toEntity), total, page: opts.page, limit: opts.limit };
    }

    /** Superadmin: every row, billable or not, filterable by outcome and basis. */
    async listAll(filter: AdminCostFilter, opts: PageOpts): Promise<PagedResult<CostTransaction>> {
        const col = await this.col();
        const skip = (opts.page - 1) * opts.limit;
        const query: Document = {};
        if (filter.userId) query.userId = filter.userId;
        if (filter.projectId) query.projectId = filter.projectId;
        if (filter.resourceType) query.resourceType = filter.resourceType;
        if (filter.status) query.status = filter.status;
        if (filter.costBasis) query.costBasis = filter.costBasis;
        if (filter.outcome) Object.assign(query, outcomeMatch(filter.outcome));
        if (filter.fromDate || filter.toDate) {
            query.createdAt = {};
            if (filter.fromDate) query.createdAt.$gte = filter.fromDate;
            if (filter.toDate) query.createdAt.$lte = filter.toDate;
        }
        const q = query as unknown as Parameters<typeof col.find>[0];
        const [docs, total] = await Promise.all([
            col.find(q).sort({ createdAt: -1 }).skip(skip).limit(opts.limit).toArray(),
            col.countDocuments(q),
        ]);
        return { items: docs.map(toEntity), total, page: opts.page, limit: opts.limit };
    }

    async summarizeProjectsByUser(userId: string, resourceTypes?: readonly string[]): Promise<Record<string, number>> {
        const col = await collection();
        const rows = await col.aggregate<{ _id: string; totalEur: number }>([
            { $match: { userId, status: "settled", ...BILLABLE, ...(resourceTypes ? { resourceType: { $in: [...resourceTypes] } } : {}) } },
            { $group: { _id: "$projectId", totalEur: { $sum: "$totalEur" } } },
        ]).toArray();

        const result: Record<string, number> = {};
        for (const row of rows) {
            result[row._id] = row.totalEur ?? 0;
        }
        return result;
    }

    async topProjectsByUser(userId: string, limit = 10): Promise<Array<{ projectId: string; totalEur: number }>> {
        const col = await collection();
        const rows = await col.aggregate<{ _id: string; totalEur: number }>([
            { $match: { userId, status: "settled", ...BILLABLE } },
            { $group: { _id: "$projectId", totalEur: { $sum: "$totalEur" } } },
            { $sort: { totalEur: -1 } },
            { $limit: limit },
        ]).toArray();
        return rows.map((r) => ({ projectId: r._id, totalEur: r.totalEur ?? 0 }));
    }

    async topProjectsPlatform(fromDate?: Date, toDate?: Date, limit = 20): Promise<Array<{ projectId: string; totalEur: number }>> {
        const col = await collection();
        const match: Document = { status: "settled", ...BILLABLE };
        if (fromDate || toDate) {
            match.createdAt = {};
            if (fromDate) match.createdAt.$gte = fromDate;
            if (toDate) match.createdAt.$lte = toDate;
        }
        const rows = await col.aggregate<{ _id: string; totalEur: number }>([
            { $match: match },
            { $group: { _id: "$projectId", totalEur: { $sum: "$totalEur" } } },
            { $sort: { totalEur: -1 } },
            { $limit: limit },
        ]).toArray();
        return rows.map((r) => ({ projectId: r._id, totalEur: r.totalEur ?? 0 }));
    }

    async sumChargedCreditsMicro(userId: string): Promise<MicroCredits> {
        const col = await this.col();
        const rows = await col.aggregate<{ total?: unknown }>([
            { $match: { userId, charge: true } },
            { $group: { _id: null, total: { $sum: "$creditsMicro" } } },
        ], { useBigInt64: true }).toArray();
        return microCredits(toBigIntAmount(rows[0]?.total ?? 0));
    }

    async anonymizeUser(userId: string): Promise<number> {
        // append-only exception: rule 12
        const col = await collection();
        const result = await col.updateMany(
            { userId } as unknown as Document,
            { $set: { userId: DELETED_USER_ID, anonymizedAt: new Date() } } as Document,
        );
        // The person also leaves the rows where they were the actor on someone else's project.
        await col.updateMany(
            { actorUserId: userId } as unknown as Document,
            { $set: { actorUserId: DELETED_USER_ID } } as Document,
        );
        return result.modifiedCount ?? 0;
    }
}
