/**
 * The prepaid holds in MongoDB (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §10): `credit_accounts` (one
 * cache document per account) and `credit_actions` (one document per paid action of a prepaid
 * account). Both collections are mutable by design: they are caches of the ledger, corrected by
 * the reconciler, never a source of money. Amounts are int64.
 *
 * The hold is ONE `findOneAndUpdate` with a pipeline update (Grrag's load-tested shape): the filter
 * says the account has more than the margin free, the update adds `min(free, step)` to `reserved`.
 * No read before it and no version filter: a version filter gave false refusals under load.
 */
import type { Collection, Document } from "mongodb";
import { getDb } from "../db/mongo";
import { toBigIntAmount } from "../db/int64";
import type {
    CreditAccountState,
    CreditAccountStore,
    CreditActionRecord,
    CreditActionStatus,
    CreditActionStore,
} from "../../domain/billing/ports/CreditHoldStore";

const ACCOUNTS = "credit_accounts";
const ACTIONS = "credit_actions";

interface CreditAccountDocument {
    _id: string;
    balanceMicro: bigint;
    reservedMicro: bigint;
    /** What the last hold granted (written by the hold's pipeline, read from its returned document). */
    lastGrantMicro?: bigint;
    createdAt: Date;
    updatedAt: Date;
}

interface CreditActionDocument {
    _id: string;
    accountId: string;
    feature: string;
    holdMicro: bigint;
    releasedMicro: bigint;
    chargedMicro: bigint;
    status: CreditActionStatus;
    leaseUntil: Date;
    openedAt: Date;
    closedAt?: Date;
    ref?: Record<string, string>;
}

/** A reserve below zero (a cache write lost) counts as zero: it never makes credit appear (review should-fix 2). */
const RESERVED = { $max: ["$reservedMicro", 0] };
const FREE = { $subtract: ["$balanceMicro", RESERVED] };

function toAccount(doc: CreditAccountDocument): CreditAccountState {
    return {
        accountId: doc._id,
        balanceMicro: toBigIntAmount(doc.balanceMicro),
        reservedMicro: toBigIntAmount(doc.reservedMicro),
        updatedAt: doc.updatedAt,
    };
}

function toAction(doc: CreditActionDocument): CreditActionRecord {
    return {
        actionId: doc._id,
        accountId: doc.accountId,
        feature: doc.feature,
        holdMicro: toBigIntAmount(doc.holdMicro),
        releasedMicro: toBigIntAmount(doc.releasedMicro),
        chargedMicro: toBigIntAmount(doc.chargedMicro),
        status: doc.status,
        leaseUntil: doc.leaseUntil,
        openedAt: doc.openedAt,
        ...(doc.closedAt ? { closedAt: doc.closedAt } : {}),
        ...(doc.ref ? { ref: doc.ref } : {}),
    };
}

const isDuplicateKey = (error: unknown) => (error as { code?: unknown } | null)?.code === 11000;

export class MongoCreditAccountStore implements CreditAccountStore {
    private async col(): Promise<Collection<CreditAccountDocument>> {
        return (await getDb()).collection<CreditAccountDocument>(ACCOUNTS);
    }

    async find(accountId: string): Promise<CreditAccountState | null> {
        const doc = await (await this.col()).findOne({ _id: accountId }, { useBigInt64: true });
        return doc ? toAccount(doc) : null;
    }

    async createIfAbsent(accountId: string, balanceMicro: bigint, now: Date): Promise<CreditAccountState> {
        const col = await this.col();
        try {
            await col.updateOne(
                { _id: accountId },
                { $setOnInsert: { balanceMicro, reservedMicro: 0n, createdAt: now, updatedAt: now } },
                { upsert: true },
            );
        } catch (error) {
            // Two first uses at once: the other upsert created it.
            if (!isDuplicateKey(error)) throw error;
        }
        const doc = await col.findOne({ _id: accountId }, { useBigInt64: true });
        if (!doc) throw new Error(`credit account ${accountId} not created`);
        return toAccount(doc);
    }

    async reserve(accountId: string, stepMicro: bigint, marginMicro: bigint, now: Date): Promise<bigint | null> {
        const col = await this.col();
        const doc = await col.findOneAndUpdate(
            { _id: accountId, $expr: { $gt: [FREE, marginMicro] } } as Document,
            [
                { $set: { lastGrantMicro: { $min: [FREE, stepMicro] } } },
                { $set: { reservedMicro: { $add: [RESERVED, "$lastGrantMicro"] }, updatedAt: now } },
            ],
            { returnDocument: "after", useBigInt64: true, projection: { lastGrantMicro: 1 } },
        );
        if (doc) return toBigIntAmount(doc.lastGrantMicro);
        // Refused: the account has no more than the margin free, or no cache document yet. Read only
        // now, after the write was refused, to tell the two apart.
        const exists = await col.countDocuments({ _id: accountId }, { limit: 1 });
        return exists > 0 ? 0n : null;
    }

    async release(accountId: string, amountMicro: bigint, now: Date): Promise<void> {
        if (amountMicro === 0n) return;
        await (await this.col()).updateOne({ _id: accountId }, { $inc: { reservedMicro: -amountMicro }, $set: { updatedAt: now } });
    }

    async applyCharge(accountId: string, chargeMicro: bigint, releaseMicro: bigint, now: Date): Promise<void> {
        if (chargeMicro === 0n && releaseMicro === 0n) return;
        await (await this.col()).updateOne(
            { _id: accountId },
            { $inc: { balanceMicro: -chargeMicro, reservedMicro: -releaseMicro }, $set: { updatedAt: now } },
        );
    }

    async applyMovement(accountId: string, amountMicro: bigint, now: Date): Promise<void> {
        if (amountMicro === 0n) return;
        await (await this.col()).updateOne({ _id: accountId }, { $inc: { balanceMicro: amountMicro }, $set: { updatedAt: now } });
    }

    async correctBalance(accountId: string, expected: bigint, value: bigint, now: Date): Promise<boolean> {
        const result = await (await this.col()).updateOne(
            { _id: accountId, balanceMicro: expected },
            { $set: { balanceMicro: value, updatedAt: now } },
        );
        return result.modifiedCount === 1;
    }

    async correctReserved(accountId: string, expected: bigint, value: bigint, now: Date): Promise<boolean> {
        const result = await (await this.col()).updateOne(
            { _id: accountId, reservedMicro: expected },
            { $set: { reservedMicro: value, updatedAt: now } },
        );
        return result.modifiedCount === 1;
    }

    /** Account deletion: the cache and the account's actions go (the ledger is anonymized elsewhere). */
    async deleteAccount(accountId: string): Promise<void> {
        const db = await getDb();
        await db.collection<CreditAccountDocument>(ACCOUNTS).deleteOne({ _id: accountId });
        await db.collection<CreditActionDocument>(ACTIONS).deleteMany({ accountId });
    }

    async listAccountIds(afterId: string | null, limit: number): Promise<string[]> {
        const docs = await (await this.col())
            .find(afterId ? { _id: { $gt: afterId } } : {}, { projection: { _id: 1 } })
            .sort({ _id: 1 })
            .limit(limit)
            .toArray();
        return docs.map((doc) => doc._id);
    }
}

export class MongoCreditActionStore implements CreditActionStore {
    /** Created once at boot (ensureDatabaseIndexes): the sweeper's and the reconciler's reads. */
    async ensureIndexes(): Promise<void> {
        const col = await this.col();
        await col.createIndex({ status: 1, leaseUntil: 1 }, { name: "credit_actions_open_lease", partialFilterExpression: { status: "open" } });
        await col.createIndex({ accountId: 1, status: 1 }, { name: "credit_actions_account_status" });
        // Ended actions are kept 30 days for the operator, then removed (they are a cache, not money).
        await col.createIndex({ closedAt: 1 }, { name: "credit_actions_closed_ttl", expireAfterSeconds: 30 * 24 * 3600 });
    }

    private async col(): Promise<Collection<CreditActionDocument>> {
        return (await getDb()).collection<CreditActionDocument>(ACTIONS);
    }

    async open(record: CreditActionRecord): Promise<void> {
        await (await this.col()).insertOne({
            _id: record.actionId,
            accountId: record.accountId,
            feature: record.feature,
            holdMicro: record.holdMicro,
            releasedMicro: record.releasedMicro,
            chargedMicro: record.chargedMicro,
            status: record.status,
            leaseUntil: record.leaseUntil,
            openedAt: record.openedAt,
            ...(record.ref ? { ref: record.ref } : {}),
        });
    }

    async addHold(actionId: string, amountMicro: bigint, leaseUntil: Date): Promise<boolean> {
        const result = await (await this.col()).updateOne(
            { _id: actionId, status: "open" },
            { $inc: { holdMicro: amountMicro }, $set: { leaseUntil } },
        );
        return result.matchedCount === 1;
    }

    async recordCharge(actionId: string, chargeMicro: bigint, releaseMicro: bigint): Promise<boolean> {
        const result = await (await this.col()).updateOne(
            { _id: actionId, status: "open" },
            { $inc: { chargedMicro: chargeMicro, releasedMicro: releaseMicro } },
        );
        return result.matchedCount === 1;
    }

    async renew(actionId: string, leaseUntil: Date): Promise<boolean> {
        const result = await (await this.col()).updateOne({ _id: actionId, status: "open" }, { $set: { leaseUntil } });
        return result.matchedCount === 1;
    }

    async end(actionId: string, status: Exclude<CreditActionStatus, "open">, now: Date): Promise<CreditActionRecord | null> {
        const filter: Document = { _id: actionId, status: "open" };
        if (status === "expired") filter.leaseUntil = { $lt: now };
        const before = await (await this.col()).findOneAndUpdate(
            filter,
            [{ $set: { status, closedAt: now, releasedMicro: { $max: ["$holdMicro", "$releasedMicro"] } } }],
            { returnDocument: "before", useBigInt64: true },
        );
        return before ? toAction(before) : null;
    }

    async listExpired(now: Date, limit: number): Promise<string[]> {
        const docs = await (await this.col())
            .find({ status: "open", leaseUntil: { $lt: now } }, { projection: { _id: 1 } })
            .limit(limit)
            .toArray();
        return docs.map((doc) => doc._id);
    }

    async countOpen(accountId: string): Promise<number> {
        return (await this.col()).countDocuments({ accountId, status: "open" });
    }

    async sumOpenHolds(accountId: string): Promise<bigint> {
        const [row] = await (await this.col()).aggregate<{ total: unknown }>([
            { $match: { accountId, status: "open" } },
            { $group: { _id: null, total: { $sum: { $subtract: [{ $toLong: "$holdMicro" }, { $toLong: "$releasedMicro" }] } } } },
        ], { useBigInt64: true }).toArray();
        return row ? toBigIntAmount(row.total as never) : 0n;
    }
}
