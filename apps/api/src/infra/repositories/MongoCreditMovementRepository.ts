import type { Collection, Document } from "mongodb";
import { getDb } from "../db/mongo";
import { int64Of, toBigIntAmount } from "../db/int64";
import { microCredits, type MicroCredits } from "../../domain/billing/Money";
import type { CreditMovement, CreditMovementKind } from "../../domain/billing/CreditMovement";
import type { CreditMovementRepository } from "../../domain/repositories/CreditMovementRepository";
import { DELETED_USER_ID } from "../../domain/repositories/ICostTransactionRepository";

/**
 * The credit movements. Append-only: inserted, never updated or deleted. The one exception is
 * `anonymizeAccount` (account deletion, rule 12). The static test `ledgerAppendOnly.test.ts` holds it.
 */
const COLLECTION = "credit_movements";

interface CreditMovementDocument {
    /** The movementId: the idempotency key, unique by construction. */
    _id: string;
    accountId: string;
    kind: CreditMovementKind;
    /** int64. */
    amountMicroCredits: bigint;
    expiresAt: Date;
    note?: string;
    createdAt: Date;
    createdByUserId?: string;
    source: CreditMovement["source"];
}

const isDuplicateKey = (error: unknown) => (error as { code?: unknown } | null)?.code === 11000;

function toDoc(movement: CreditMovement): CreditMovementDocument {
    return {
        _id: movement.movementId,
        accountId: movement.accountId,
        kind: movement.kind,
        amountMicroCredits: int64Of(movement.amountMicroCredits),
        expiresAt: movement.expiresAt,
        ...(movement.note ? { note: movement.note } : {}),
        createdAt: movement.createdAt,
        ...(movement.createdByUserId ? { createdByUserId: movement.createdByUserId } : {}),
        source: movement.source,
    };
}

function toEntity(doc: CreditMovementDocument): CreditMovement {
    return {
        movementId: doc._id,
        accountId: doc.accountId,
        kind: doc.kind,
        amountMicroCredits: microCredits(toBigIntAmount(doc.amountMicroCredits)),
        expiresAt: doc.expiresAt,
        ...(doc.note ? { note: doc.note } : {}),
        createdAt: doc.createdAt,
        ...(doc.createdByUserId ? { createdByUserId: doc.createdByUserId } : {}),
        source: doc.source,
    };
}

export class MongoCreditMovementRepository implements CreditMovementRepository {
    /** Created once at boot (ensureDatabaseIndexes), never on a read: the gate sums movements before paid calls. */
    async ensureIndexes(): Promise<void> {
        await (await this.col()).createIndex({ accountId: 1, createdAt: -1 }, { name: "credit_movements_account_created" });
    }

    private async col(): Promise<Collection<CreditMovementDocument>> {
        return (await getDb()).collection<CreditMovementDocument>(COLLECTION);
    }

    async append(movement: CreditMovement): Promise<{ movement: CreditMovement; created: boolean }> {
        const col = await this.col();
        try {
            await col.insertOne(toDoc(movement));
            return { movement, created: true };
        } catch (error) {
            if (!isDuplicateKey(error)) throw error;
            const existing = await col.findOne({ _id: movement.movementId }, { useBigInt64: true });
            if (!existing) throw error;
            return { movement: toEntity(existing), created: false };
        }
    }

    async listByAccount(accountId: string, limit: number): Promise<CreditMovement[]> {
        const col = await this.col();
        const docs = await col.find({ accountId }, { useBigInt64: true }).sort({ createdAt: -1, _id: -1 }).limit(limit).toArray();
        return docs.map(toEntity);
    }

    async sumByAccount(accountId: string): Promise<MicroCredits> {
        const col = await this.col();
        const rows = await col.aggregate<{ total?: unknown }>([
            { $match: { accountId } },
            { $group: { _id: null, total: { $sum: "$amountMicroCredits" } } },
        ], { useBigInt64: true }).toArray();
        return microCredits(toBigIntAmount(rows[0]?.total ?? 0));
    }

    async anonymizeAccount(accountId: string): Promise<number> {
        // append-only exception: rule 12
        const col = await this.col();
        const result = await col.updateMany(
            { accountId } as Document,
            { $set: { accountId: DELETED_USER_ID, anonymizedAt: new Date() }, $unset: { note: "" } } as Document,
        );
        return result.modifiedCount ?? 0;
    }
}
