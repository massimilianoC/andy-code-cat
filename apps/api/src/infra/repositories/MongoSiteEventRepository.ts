import type { AnyBulkWriteOperation, Collection } from "mongodb";
import { getDb } from "../db/mongo";
import type { SiteEventDay, SiteEventIncrement, SiteEventRepository } from "../../domain/analytics/SiteEvents";

const COLLECTION = "site_events_daily";
const RETENTION_SECONDS = 400 * 24 * 60 * 60;

interface SiteEventDocument {
    _id: string;
    ownerUserId: string;
    projectId: string;
    publishId: string;
    day: string;
    date: Date;
    pages?: Record<string, number>;
    forms?: { stored?: number; failed?: number };
    refused?: Record<string, number>;
    errors?: Record<string, { message: string; file: string; line: number; count: number }>;
}

/** Mongo field names cannot hold "." or start with "$": keys are stored encoded. */
function encodeKey(key: string): string {
    return encodeURIComponent(key).replace(/\./g, "%2E").replace(/^\$/, "%24");
}

function decodeKey(key: string): string {
    try {
        return decodeURIComponent(key);
    } catch {
        return key;
    }
}

function decodeMap<T>(map: Record<string, T> | undefined): Record<string, T> {
    return Object.fromEntries(Object.entries(map ?? {}).map(([key, value]) => [decodeKey(key), value]));
}

/** Daily runtime statistics of published sites (collection `site_events_daily`): totals only. */
export class MongoSiteEventRepository implements SiteEventRepository {
    private indexes: Promise<unknown> | null = null;

    private async col(): Promise<Collection<SiteEventDocument>> {
        const db = await getDb();
        const col = db.collection<SiteEventDocument>(COLLECTION);
        this.indexes ??= Promise.all([
            col.createIndex({ ownerUserId: 1, projectId: 1, day: 1 }, { name: "site_events_scope_day" }),
            col.createIndex({ date: 1 }, { expireAfterSeconds: RETENTION_SECONDS, name: "site_events_ttl" }),
        ]).catch((error: unknown) => {
            this.indexes = null;
            throw error;
        });
        await this.indexes;
        return col;
    }

    async apply(increments: SiteEventIncrement[]): Promise<void> {
        if (increments.length === 0) return;
        const col = await this.col();
        const operations = increments.map((entry) => {
            const inc: Record<string, number> = {
                "forms.stored": entry.forms.stored,
                "forms.failed": entry.forms.failed,
            };
            for (const [page, count] of Object.entries(entry.pages)) inc[`pages.${encodeKey(page)}`] = count;
            for (const [code, count] of Object.entries(entry.refused)) inc[`refused.${encodeKey(code)}`] = count;
            const setOnInsert: Record<string, unknown> = {
                ownerUserId: entry.ownerUserId,
                projectId: entry.projectId,
                publishId: entry.publishId,
                day: entry.day,
                date: new Date(`${entry.day}T00:00:00.000Z`),
            };
            const set: Record<string, unknown> = {};
            for (const [id, error] of Object.entries(entry.errors)) {
                inc[`errors.${id}.count`] = error.count;
                set[`errors.${id}.message`] = error.message;
                set[`errors.${id}.file`] = error.file;
                set[`errors.${id}.line`] = error.line;
            }
            return {
                updateOne: {
                    // The owner is part of the key: a document never mixes two tenants' totals.
                    filter: { _id: `${entry.ownerUserId}|${entry.projectId}|${entry.publishId}|${entry.day}` },
                    update: { $inc: inc, $setOnInsert: setOnInsert, ...(Object.keys(set).length ? { $set: set } : {}) },
                    upsert: true,
                },
            } as AnyBulkWriteOperation<SiteEventDocument>;
        });
        await col.bulkWrite(operations, { ordered: false });
    }

    async listForProject(scope: { ownerUserId: string; projectId: string }, fromDay: string, toDay: string): Promise<SiteEventDay[]> {
        const col = await this.col();
        const docs = await col
            .find({ ownerUserId: scope.ownerUserId, projectId: scope.projectId, day: { $gte: fromDay, $lte: toDay } })
            .sort({ day: 1 })
            .limit(2_000)
            .toArray();
        return docs.map((doc) => ({
            projectId: doc.projectId,
            publishId: doc.publishId,
            day: doc.day,
            pages: decodeMap(doc.pages),
            forms: { stored: doc.forms?.stored ?? 0, failed: doc.forms?.failed ?? 0 },
            refused: decodeMap(doc.refused),
            errors: doc.errors ?? {},
        }));
    }
}
