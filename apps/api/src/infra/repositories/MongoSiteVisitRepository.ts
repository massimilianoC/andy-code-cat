import type { AnyBulkWriteOperation, Collection } from "mongodb";
import { getDb } from "../db/mongo";
import type { SiteVisitDay, SiteVisitIncrement, SiteVisitRepository } from "../../domain/analytics/SiteVisits";

const COLLECTION = "site_analytics_daily";
/** Daily aggregates are kept 400 days. */
const RETENTION_SECONDS = 400 * 24 * 60 * 60;

interface SiteVisitDocument {
    _id: string;
    ownerUserId: string;
    projectId: string;
    publishId: string;
    day: string;
    /** Start of the UTC day: the TTL clock. */
    date: Date;
    path: string;
    views: number;
    internalViews?: number;
    uniques: number;
    ips?: number;
    returning?: number;
    referrers: Record<string, number>;
    devices: { mobile: number; desktop: number };
}

/** Mongo field names cannot hold "." or start with "$": domains are stored encoded. */
function encodeKey(domain: string): string {
    return encodeURIComponent(domain).replace(/\./g, "%2E").replace(/^\$/, "%24");
}

function decodeKey(key: string): string {
    try {
        return decodeURIComponent(key);
    } catch {
        return key;
    }
}

/** Daily aggregates of site visits (collection `site_analytics_daily`); no visitor data at all. */
export class MongoSiteVisitRepository implements SiteVisitRepository {
    private indexes: Promise<unknown> | null = null;

    private async col(): Promise<Collection<SiteVisitDocument>> {
        const db = await getDb();
        const col = db.collection<SiteVisitDocument>(COLLECTION);
        this.indexes ??= Promise.all([
            col.createIndex({ ownerUserId: 1, projectId: 1, day: 1 }, { name: "site_analytics_scope_day" }),
            col.createIndex({ date: 1 }, { expireAfterSeconds: RETENTION_SECONDS, name: "site_analytics_ttl" }),
        ]).catch((error: unknown) => {
            this.indexes = null;
            throw error;
        });
        await this.indexes;
        return col;
    }

    async apply(increments: SiteVisitIncrement[]): Promise<void> {
        if (increments.length === 0) return;
        const col = await this.col();
        const operations: AnyBulkWriteOperation<SiteVisitDocument>[] = increments.map((entry) => {
            const inc: Record<string, number> = {
                views: entry.views,
                internalViews: entry.internalViews,
                uniques: entry.uniques,
                ips: entry.ips,
                returning: entry.returning,
                "devices.mobile": entry.devices.mobile,
                "devices.desktop": entry.devices.desktop,
            };
            for (const [domain, count] of Object.entries(entry.referrers)) inc[`referrers.${encodeKey(domain)}`] = count;
            return {
                updateOne: {
                    // The owner is part of the key: a document never mixes two tenants' counts.
                    filter: { _id: `${entry.ownerUserId}|${entry.projectId}|${entry.publishId}|${entry.day}|${entry.path}` },
                    update: {
                        $inc: inc,
                        $setOnInsert: {
                            ownerUserId: entry.ownerUserId,
                            projectId: entry.projectId,
                            publishId: entry.publishId,
                            day: entry.day,
                            date: new Date(`${entry.day}T00:00:00.000Z`),
                            path: entry.path,
                        },
                    },
                    upsert: true,
                },
            } as AnyBulkWriteOperation<SiteVisitDocument>;
        });
        await col.bulkWrite(operations, { ordered: false });
    }

    async externalViewsByDayForOwner(ownerUserId: string, fromDay: string, toDay: string): Promise<Array<{ day: string; views: number; internalViews: number }>> {
        const col = await this.col();
        const rows = await col.aggregate<{ _id: string; views: number; internalViews: number }>([
            { $match: { ownerUserId, day: { $gte: fromDay, $lte: toDay } } },
            {
                $group: {
                    _id: "$day",
                    views: { $sum: { $subtract: [{ $ifNull: ["$views", 0] }, { $ifNull: ["$internalViews", 0] }] } },
                    internalViews: { $sum: { $ifNull: ["$internalViews", 0] } },
                },
            },
            { $sort: { _id: 1 } },
        ]).toArray();
        return rows.map((row) => ({ day: row._id, views: Math.max(0, row.views), internalViews: row.internalViews }));
    }

    async listForProject(scope: { ownerUserId: string; projectId: string }, fromDay: string, toDay: string): Promise<SiteVisitDay[]> {
        const col = await this.col();
        const docs = await col
            .find({ ownerUserId: scope.ownerUserId, projectId: scope.projectId, day: { $gte: fromDay, $lte: toDay } })
            .sort({ day: 1 })
            .limit(5_000)
            .toArray();
        return docs.map((doc) => ({
            projectId: doc.projectId,
            publishId: doc.publishId,
            day: doc.day,
            path: doc.path,
            views: doc.views ?? 0,
            internalViews: doc.internalViews ?? 0,
            uniques: doc.uniques ?? 0,
            ips: doc.ips ?? 0,
            returning: doc.returning ?? 0,
            referrers: Object.fromEntries(Object.entries(doc.referrers ?? {}).map(([key, value]) => [decodeKey(key), value])),
            devices: { mobile: doc.devices?.mobile ?? 0, desktop: doc.devices?.desktop ?? 0 },
        }));
    }
}
