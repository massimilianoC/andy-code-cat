import { randomUUID } from "crypto";
import type { Collection, Filter } from "mongodb";
import { getDb } from "../db/mongo";
import type { EmailDelivery, EmailLogQuery, EmailOutboxItem, EmailType, NewEmailOutboxItem } from "../../domain/email/Email";
import { dateRangeCondition } from "./dateRangeFilter";
import type { EmailOutboxRepository } from "../../domain/repositories/EmailOutboxRepository";
import { hashEmail, maskEmail } from "../../application/email/emailAddress";
import { EMAIL_TYPES } from "@andy-code-cat/contracts";
import { emailPriorityOfRank, emailPriorityRankOf, type EmailPriority } from "../../domain/email/emailPriority";

const COLLECTION = "email_outbox";
/** The log of sent and failed e-mails is kept 90 days (metadata only once final). */
const LOG_TTL_SECONDS = 90 * 24 * 60 * 60;

/** `priorityRank`: sort key of the daily cap (EMAIL_PRIORITY_RANK of the item's kind), 0 first. */
type EmailOutboxDocument = Omit<EmailOutboxItem, "id"> & { _id: string; priorityRank?: number };

function toEntity(doc: EmailOutboxDocument): EmailOutboxItem {
    const { _id, priorityRank: _rank, ...rest } = doc;
    return { id: _id, ...rest };
}

/**
 * Items queued before the daily cap existed have no `priorityRank`; they get the rank of their kind
 * once, when a process first opens the collection (a handful of documents at most).
 */
async function backfillPriorityRanks(col: Collection<EmailOutboxDocument>): Promise<void> {
    for (const type of EMAIL_TYPES) {
        const result = await col.updateMany(
            { type, priorityRank: { $exists: false } } as Filter<EmailOutboxDocument>,
            { $set: { priorityRank: emailPriorityRankOf(type) } },
        );
        if (result.modifiedCount > 0) console.log("[email] priority rank set on earlier items", { type, items: result.modifiedCount });
    }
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
            col.createIndex({ status: 1, priorityRank: 1, createdAt: 1 }, { name: "email_outbox_priority" }),
            col.createIndex({ ownerUserId: 1, type: 1, createdAt: -1 }, { name: "email_outbox_owner_type" }),
            col.createIndex({ status: 1, secretExpiresAt: 1 }, { name: "email_outbox_secret_expiry", partialFilterExpression: { secretExpiresAt: { $exists: true } } }),
            backfillPriorityRanks(col),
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
                priorityRank: emailPriorityRankOf(item.type),
                ownerUserId: item.ownerUserId,
                ...(item.projectId ? { projectId: item.projectId } : {}),
                toMasked: maskEmail(item.message.to),
                toHash: hashEmail(item.message.to),
                message: item.message,
                status: "queued",
                attempts: 0,
                nextAttemptAt: now,
                createdAt: now,
                ...(item.secretExpiresAt ? { secretExpiresAt: item.secretExpiresAt } : {}),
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

    async claimDue(now: Date, leaseMs: number, limit: number, maxRank: number): Promise<EmailOutboxItem[]> {
        const col = await this.col();
        const claimed: EmailOutboxItem[] = [];
        for (let i = 0; i < limit; i += 1) {
            const doc = await col.findOneAndUpdate(
                {
                    $or: [
                        { status: "queued", nextAttemptAt: { $lte: now } },
                        { status: "sending", leaseUntil: { $lte: now } },
                    ],
                    priorityRank: { $lte: maxRank },
                } as Filter<EmailOutboxDocument>,
                { $set: { status: "sending", leaseUntil: new Date(now.getTime() + leaseMs) }, $inc: { attempts: 1 } },
                // Highest priority first, then oldest: a critical e-mail never waits behind a lower one.
                { sort: { priorityRank: 1, createdAt: 1 }, returnDocument: "after" },
            );
            if (!doc) break;
            claimed.push(toEntity(doc));
        }
        return claimed;
    }

    async releaseClaim(id: string): Promise<void> {
        const col = await this.col();
        await col.updateOne(
            { _id: id, status: "sending" } as Filter<EmailOutboxDocument>,
            { $set: { status: "queued" }, $inc: { attempts: -1 }, $unset: { leaseUntil: "" } },
        );
    }

    async countDue(now: Date, rank: number): Promise<number> {
        const col = await this.col();
        return col.countDocuments({ status: "queued", nextAttemptAt: { $lte: now }, priorityRank: rank } as Filter<EmailOutboxDocument>);
    }

    async waitingByPriority(): Promise<Record<EmailPriority, number>> {
        const col = await this.col();
        const rows = await col.aggregate<{ _id: number | null; count: number }>([
            { $match: { status: { $in: ["queued", "sending"] } } },
            { $group: { _id: "$priorityRank", count: { $sum: 1 } } },
        ]).toArray();
        const waiting: Record<EmailPriority, number> = { critical: 0, transactional: 0, bulk: 0 };
        for (const row of rows) {
            const priority = typeof row._id === "number" ? emailPriorityOfRank(row._id) : undefined;
            if (priority) waiting[priority] += row.count;
        }
        return waiting;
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
        // A mail carrying a token or code keeps no body once given up: no manual retry, the user asks
        // for a new one (SERVICE_PLANS_AND_PAYMENTS.md §2.1).
        await col.updateOne(
            { _id: id, secretExpiresAt: { $exists: true } } as Filter<EmailOutboxDocument>,
            { $unset: { message: "" } },
        );
    }

    async countForOwnerSince(type: EmailType, ownerUserId: string, since: Date): Promise<number> {
        const col = await this.col();
        return col.countDocuments({ ownerUserId, type, createdAt: { $gte: since } } as Filter<EmailOutboxDocument>);
    }

    async markExpired(id: string, now: Date): Promise<void> {
        const col = await this.col();
        await col.updateOne({ _id: id } as Filter<EmailOutboxDocument>, {
            $set: { status: "expired", expiredAt: now },
            $unset: { message: "", leaseUntil: "" },
        });
    }

    async expireSecrets(now: Date): Promise<number> {
        const col = await this.col();
        const result = await col.updateMany(
            { status: "queued", secretExpiresAt: { $lte: now } } as Filter<EmailOutboxDocument>,
            { $set: { status: "expired", expiredAt: now }, $unset: { message: "", leaseUntil: "" } },
        );
        return result.modifiedCount;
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
