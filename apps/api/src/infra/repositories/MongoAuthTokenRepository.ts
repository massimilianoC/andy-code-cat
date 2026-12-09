import { randomUUID } from "crypto";
import type { Collection, Filter } from "mongodb";
import type { AuthTokenPurpose } from "@andy-code-cat/contracts";
import { getDb } from "../db/mongo";
import type { AuthToken, AuthTokenRepository, NewAuthToken } from "../../domain/auth/AuthToken";

const COLLECTION = "auth_tokens";

type AuthTokenDocument = Omit<AuthToken, "id"> & { _id: string };

function toEntity(doc: AuthTokenDocument): AuthToken {
    const { _id, ...rest } = doc;
    return { id: _id, ...rest };
}

/**
 * `auth_tokens` (SERVICE_PLANS_AND_PAYMENTS.md §2.1): hashed single-use tokens, removed by a TTL
 * index once expired, used or not.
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
            col.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0, name: "auth_tokens_ttl" }),
        ]);
    }

    /** Boot step (ensureDatabaseIndexes). */
    async ensureIndexes(): Promise<void> {
        await this.col();
    }

    async replace(token: NewAuthToken, now: Date): Promise<AuthToken> {
        const col = await this.col();
        await col.deleteMany({ userId: token.userId, purpose: token.purpose, usedAt: { $exists: false } } as Filter<AuthTokenDocument>);
        const doc: AuthTokenDocument = {
            _id: randomUUID(),
            userId: token.userId,
            purpose: token.purpose,
            tokenHash: token.tokenHash,
            expiresAt: token.expiresAt,
            attempts: 0,
            createdAt: now,
        };
        await col.insertOne(doc);
        return toEntity(doc);
    }

    async consume(tokenHash: string, purpose: AuthTokenPurpose, now: Date): Promise<AuthToken | null> {
        const col = await this.col();
        const doc = await col.findOneAndUpdate(
            { tokenHash, purpose, usedAt: { $exists: false }, expiresAt: { $gt: now } } as Filter<AuthTokenDocument>,
            { $set: { usedAt: now } },
            { returnDocument: "after" },
        );
        return doc ? toEntity(doc) : null;
    }

    async voidUnused(userId: string, purpose: AuthTokenPurpose): Promise<number> {
        const col = await this.col();
        const result = await col.deleteMany({ userId, purpose, usedAt: { $exists: false } } as Filter<AuthTokenDocument>);
        return result.deletedCount;
    }
}
