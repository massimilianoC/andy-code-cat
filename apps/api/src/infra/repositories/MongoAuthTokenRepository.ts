import { randomUUID } from "crypto";
import type { Collection, Filter } from "mongodb";
import type { AuthTokenPurpose } from "@andy-code-cat/contracts";
import { getDb } from "../db/mongo";
import type { AuthToken, AuthTokenRepository, NewAuthToken } from "../../domain/auth/AuthToken";

const COLLECTION = "auth_tokens";

/**
 * `slot` (`<userId>:<purpose>`) is present on the account's one unused token of a purpose and
 * removed when the token is used; a unique partial index on it makes "one unused token per account
 * and purpose" a database fact. `issueId` changes on every issue (the token's id for callers).
 */
type AuthTokenDocument = Omit<AuthToken, "id"> & { _id: string; issueId: string; slot?: string };

function toEntity(doc: AuthTokenDocument): AuthToken {
    const { _id, issueId, slot: _slot, ...rest } = doc;
    return { id: issueId ?? _id, ...rest };
}

function slotOf(userId: string, purpose: AuthTokenPurpose): string {
    return `${userId}:${purpose}`;
}

/**
 * `auth_tokens` (SERVICE_PLANS_AND_PAYMENTS.md §2.1): hashed single-use tokens, removed by a TTL
 * index once expired, used or not. Issuing is one upsert on the account's slot, so two concurrent
 * issues leave exactly one usable token (the later write), never two.
 */
export class MongoAuthTokenRepository implements AuthTokenRepository {
    private indexes: Promise<unknown> | null = null;

    private async col(): Promise<Collection<AuthTokenDocument>> {
        const db = await getDb();
        const col = db.collection<AuthTokenDocument>(COLLECTION);
        this.indexes ??= this.createIndexes(col).catch((error: unknown) => {
            this.indexes = null;
            throw error;
        });
        await this.indexes;
        return col;
    }

    private createIndexes(col: Collection<AuthTokenDocument>): Promise<unknown> {
        return Promise.all([
            col.createIndex({ tokenHash: 1 }, { unique: true, name: "auth_tokens_hash" }),
            col.createIndex({ userId: 1, purpose: 1 }, { name: "auth_tokens_user_purpose" }),
            col.createIndex({ slot: 1 }, { unique: true, partialFilterExpression: { slot: { $exists: true } }, name: "auth_tokens_unused_slot" }),
            col.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0, name: "auth_tokens_ttl" }),
        ]);
    }

    /** Boot step (ensureDatabaseIndexes). */
    async ensureIndexes(): Promise<void> {
        await this.col();
    }

    async replace(token: NewAuthToken, now: Date): Promise<AuthToken> {
        const col = await this.col();
        const slot = slotOf(token.userId, token.purpose);
        const fields = {
            issueId: randomUUID(),
            userId: token.userId,
            purpose: token.purpose,
            tokenHash: token.tokenHash,
            emailHash: token.emailHash,
            expiresAt: token.expiresAt,
            attempts: 0,
            createdAt: now,
        };
        const upsert = () => col.findOneAndUpdate(
            { slot } as Filter<AuthTokenDocument>,
            { $set: fields, $setOnInsert: { _id: randomUUID() } },
            { upsert: true, returnDocument: "after" },
        );
        let doc: AuthTokenDocument | null;
        try {
            doc = await upsert();
        } catch (error) {
            // Two first issues racing on an empty slot: one inserts, the other's insert hits the
            // unique index; retried, it updates the winner's row in place.
            if ((error as { code?: number }).code !== 11000) throw error;
            doc = await upsert();
        }
        if (!doc) throw new Error("auth token not stored");
        return toEntity(doc);
    }

    async consume(tokenHash: string, purpose: AuthTokenPurpose, now: Date): Promise<AuthToken | null> {
        const col = await this.col();
        const doc = await col.findOneAndUpdate(
            { tokenHash, purpose, usedAt: { $exists: false }, expiresAt: { $gt: now } } as Filter<AuthTokenDocument>,
            { $set: { usedAt: now }, $unset: { slot: "" } },
            { returnDocument: "after" },
        );
        return doc ? toEntity(doc) : null;
    }

    async voidUnused(userId: string, purpose?: AuthTokenPurpose): Promise<number> {
        const col = await this.col();
        const result = await col.deleteMany({ userId, ...(purpose ? { purpose } : {}), usedAt: { $exists: false } } as Filter<AuthTokenDocument>);
        return result.deletedCount;
    }
}
