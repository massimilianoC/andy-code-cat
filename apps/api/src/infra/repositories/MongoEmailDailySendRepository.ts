import type { Collection, Filter } from "mongodb";
import { getDb } from "../db/mongo";
import type { EmailDailySendRepository, EmailDailySends } from "../../domain/repositories/EmailDailySendRepository";
import type { EmailPriority } from "../../domain/email/emailPriority";

const COLLECTION = "email_daily_sends";
/** A day's counter is kept 400 days, then removed by Mongo. */
const TTL_SECONDS = 400 * 24 * 60 * 60;

/** One document per Europe/Rome day; `_id` is the day (YYYY-MM-DD). */
interface EmailDailySendDocument {
    _id: string;
    total: number;
    critical: number;
    transactional: number;
    bulk: number;
    criticalHeld: number;
    criticalHeldAt?: Date;
    createdAt: Date;
    updatedAt: Date;
}

/** The durable counter of the daily e-mail cap (PROJECT_HUB_SPEC.md §6.1). */
export class MongoEmailDailySendRepository implements EmailDailySendRepository {
    private indexes: Promise<unknown> | null = null;

    private async col(): Promise<Collection<EmailDailySendDocument>> {
        const db = await getDb();
        const col = db.collection<EmailDailySendDocument>(COLLECTION);
        this.indexes ??= col.createIndex({ createdAt: 1 }, { expireAfterSeconds: TTL_SECONDS, name: "email_daily_sends_ttl" })
            .catch((error: unknown) => {
                this.indexes = null;
                throw error;
            });
        await this.indexes;
        return col;
    }

    /** Creates the day's document with zero counters; two processes racing to create it is fine. */
    private async ensureDay(col: Collection<EmailDailySendDocument>, day: string, now: Date): Promise<void> {
        try {
            await col.updateOne(
                { _id: day },
                { $setOnInsert: { total: 0, critical: 0, transactional: 0, bulk: 0, criticalHeld: 0, createdAt: now, updatedAt: now } },
                { upsert: true },
            );
        } catch (error) {
            if ((error as { code?: number }).code !== 11000) throw error;
        }
    }

    async reserve(day: string, priority: EmailPriority, limit: number, now: Date): Promise<boolean> {
        const col = await this.col();
        await this.ensureDay(col, day, now);
        // One conditional increment: the check and the count are the same write, so every sender
        // (worker, api, a second replica) shares the cap without overshooting it.
        const result = await col.updateOne(
            { _id: day, total: { $lt: limit } } as Filter<EmailDailySendDocument>,
            { $inc: { total: 1, [priority]: 1 }, $set: { updatedAt: now } },
        );
        return result.modifiedCount === 1;
    }

    async get(day: string): Promise<EmailDailySends> {
        const col = await this.col();
        const doc = await col.findOne({ _id: day });
        return {
            day,
            total: doc?.total ?? 0,
            byPriority: { critical: doc?.critical ?? 0, transactional: doc?.transactional ?? 0, bulk: doc?.bulk ?? 0 },
            criticalHeld: doc?.criticalHeld ?? 0,
            ...(doc?.criticalHeldAt ? { criticalHeldAt: doc.criticalHeldAt } : {}),
        };
    }

    async noteCriticalHeld(day: string, count: number, now: Date): Promise<void> {
        const col = await this.col();
        await this.ensureDay(col, day, now);
        await col.updateOne({ _id: day }, { $max: { criticalHeld: count }, $set: { criticalHeldAt: now, updatedAt: now } });
    }
}
