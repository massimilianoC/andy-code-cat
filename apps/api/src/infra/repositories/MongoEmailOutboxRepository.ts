import { randomUUID } from "crypto";
import type { Collection, Filter } from "mongodb";
import { getDb } from "../db/mongo";
import type { EmailDelivery, EmailLogQuery, EmailOutboxItem, EmailType, NewEmailOutboxItem } from "../../domain/email/Email";
import { dateRangeCondition } from "./dateRangeFilter";
import type { EmailOutboxRepository } from "../../domain/repositories/EmailOutboxRepository";
import { hashEmail, maskEmail } from "../../application/email/emailAddress";

const COLLECTION = "email_outbox";
/** The log of sent and failed e-mails is kept 90 days (metadata only once final). */
const LOG_TTL_SECONDS = 90 * 24 * 60 * 60;

type EmailOutboxDocument = Omit<EmailOutboxItem, "id"> & { _id: string };

function toEntity(doc: EmailOutboxDocument): EmailOutboxItem {
    const { _id, ...rest } = doc;
    return { id: _id, ...rest };
}

export class MongoEmailOutboxRepository implements EmailOutboxRepository {
    private indexes: Promise<unknown> | null = null;

    private async col(): Promise<Collection<EmailOutboxDocument>> {
        const db = await getDb();
        const col = db.collection<EmailOutboxDocument>(COLLECTION);
        this.indexes ??= Promise.all([
            col.createIndex({ idempotencyKey: 1 }, { unique: true, name: "email_outbox_idempotency" }),
            col.createIndex({ status: 1, nextAttemptAt: 1 }, { name: "email_outbox_due" }),
            col.createIndex({ type: 1, projectId: 1, createdAt: -1 }, { name: "email_outbox_rate" }),
            col.createIndex({ createdAt: 1 }, { expireAfterSeconds: LOG_TTL_SECONDS, name: "email_outbox_ttl" }),
            col.createIndex({ createdAt: -1, _id: -1 }, { name: "email_outbox_newest" }),
            col.createIndex({ toHash: 1, createdAt: -1 }, { name: "email_outbox_recipient" }),
        ]).catch((error: unknown) => {
            this.indexes = null;
            throw error;
        });
        await this.indexes;
        return col;
    }

    async enqueue(item: NewEmailOutboxItem, now: Date): Promise<boolean> {
        const col = await this.col();
        try {
            await col.insertOne({
                _id: randomUUID(),
                type: item.type,
                idempotencyKey: item.idempotencyKey,
                ownerUserId: item.ownerUserId,
                ...(item.projectId ? { projectId: item.projectId } : {}),
                toMasked: maskEmail(item.message.to),
                toHash: hashEmail(item.message.to),
                message: item.message,
                status: "queued",
                attempts: 0,
                nextAttemptAt: now,
                createdAt: now,
            });
            return true;
        } catch (error) {
            if ((error as { code?: number }).code === 11000) return false;
            throw error;
        }
    }

    async deliveriesByKeys(ownerUserId: string, keys: string[]): Promise<EmailDelivery[]> {
        if (keys.length === 0) return [];
        const col = await this.col();
        const docs = await col.find(
            { ownerUserId, idempotencyKey: { $in: keys.slice(0, 200) } },
            { projection: { idempotencyKey: 1, status: 1, toMasked: 1, sentAt: 1, failedAt: 1 } },
        ).toArray();
        return docs.map((doc) => ({
            idempotencyKey: doc.idempotencyKey,
            status: doc.status,
            toMasked: doc.toMasked,
            ...(doc.sentAt ? { sentAt: doc.sentAt } : {}),
            ...(doc.failedAt ? { failedAt: doc.failedAt } : {}),
        }));
    }

    async countSince(type: EmailType, projectId: string, since: Date): Promise<number> {
        const col = await this.col();
        return col.countDocuments({ type, projectId, createdAt: { $gte: since } } as Filter<EmailOutboxDocument>);
    }

    async claimDue(now: Date, leaseMs: number, limit: number): Promise<EmailOutboxItem[]> {
        const col = await this.col();
        const claimed: EmailOutboxItem[] = [];
        for (let i = 0; i < limit; i += 1) {
            const doc = await col.findOneAndUpdate(
                {
                    $or: [
                        { status: "queued", nextAttemptAt: { $lte: now } },
                        { status: "sending", leaseUntil: { $lte: now } },
                    ],
                } as Filter<EmailOutboxDocument>,
                { $set: { status: "sending", leaseUntil: new Date(now.getTime() + leaseMs) }, $inc: { attempts: 1 } },
                { sort: { nextAttemptAt: 1 }, returnDocument: "after" },
            );
            if (!doc) break;
            claimed.push(toEntity(doc));
        }
        return claimed;
    }

    async markSent(id: string, messageId: string | undefined, now: Date): Promise<void> {
        const col = await this.col();
        await col.updateOne({ _id: id } as Filter<EmailOutboxDocument>, {
            $set: { status: "sent", sentAt: now, ...(messageId ? { messageId } : {}) },
            $unset: { message: "", leaseUntil: "", lastError: "", lastErrorCode: "" },
        });
    }

    async markFailed(id: string, error: { code: string; message: string }, retryAt: Date | null, now: Date = new Date()): Promise<void> {
        const col = await this.col();
        if (retryAt) {
            await col.updateOne({ _id: id } as Filter<EmailOutboxDocument>, {
                $set: { status: "queued", nextAttemptAt: retryAt, lastErrorCode: error.code, lastError: error.message },
                $unset: { leaseUntil: "" },
            });
            return;
        }
        await col.updateOne({ _id: id } as Filter<EmailOutboxDocument>, {
            $set: { status: "failed", failedAt: now, lastErrorCode: error.code, lastError: error.message },
            $unset: { leaseUntil: "" },
        });
    }

    async dropFailedBodies(before: Date): Promise<number> {
        const col = await this.col();
        const result = await col.updateMany(
            { status: "failed", failedAt: { $lt: before }, message: { $exists: true } } as Filter<EmailOutboxDocument>,
            { $unset: { message: "" } },
        );
        return result.modifiedCount;
    }

    async search(query: EmailLogQuery): Promise<EmailOutboxItem[]> {
        const col = await this.col();
        const created = dateRangeCondition(query);
        const filter = {
            ...(query.status ? { status: query.status } : {}),
            ...(query.type ? { type: query.type } : {}),
            ...(query.projectId ? { projectId: query.projectId } : {}),
            ...(query.toHash ? { toHash: query.toHash } : {}),
            ...(query.messageId ? { messageId: query.messageId } : {}),
            ...(created ? { createdAt: created } : {}),
            ...(query.before ? { $or: [{ createdAt: { $lt: query.before.createdAt } }, { createdAt: query.before.createdAt, _id: { $lt: query.before.id } }] } : {}),
        } as Filter<EmailOutboxDocument>;
        const docs = await col.find(filter, { projection: { message: 0 } }).sort({ createdAt: -1, _id: -1 }).limit(query.limit).toArray();
        return docs.map(toEntity);
    }

    async requeueFailed(id: string, now: Date): Promise<boolean> {
        const col = await this.col();
        const result = await col.updateOne(
            { _id: id, status: "failed", message: { $exists: true } } as Filter<EmailOutboxDocument>,
            { $set: { status: "queued", attempts: 0, nextAttemptAt: now }, $unset: { failedAt: "", leaseUntil: "" } },
        );
        return result.modifiedCount === 1;
    }
}
