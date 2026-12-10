import type { Collection } from "mongodb";
import { getDb } from "../db/mongo";
import type { RateCardVersion } from "../../domain/billing/RateCard";
import type { RateCardRepository } from "../../domain/repositories/RateCardRepository";

/**
 * The rate card's versions. Append-only: inserted once, never updated or deleted. The static test
 * `ledgerAppendOnly.test.ts` holds it.
 */
const COLLECTION = "rate_card_versions";

type RateCardDocument = RateCardVersion & { _id: string };

const isDuplicateKey = (error: unknown) => (error as { code?: unknown } | null)?.code === 11000;

function toEntity(doc: RateCardDocument): RateCardVersion {
    const { _id: _ignored, ...version } = doc;
    void _ignored;
    return version;
}

export class MongoRateCardRepository implements RateCardRepository {
    private async col(): Promise<Collection<RateCardDocument>> {
        const db = await getDb();
        const col = db.collection<RateCardDocument>(COLLECTION);
        await col.createIndex({ version: 1 }, { unique: true, name: "rate_card_versions_version" }).catch(() => { /* non-fatal */ });
        return col;
    }

    async active(now: Date): Promise<RateCardVersion | null> {
        const doc = await (await this.col()).find({ effectiveFrom: { $lte: now } }).sort({ version: -1 }).limit(1).next();
        return doc ? toEntity(doc) : null;
    }

    async latest(): Promise<RateCardVersion | null> {
        const doc = await (await this.col()).find({}).sort({ version: -1 }).limit(1).next();
        return doc ? toEntity(doc) : null;
    }

    async insert(version: RateCardVersion): Promise<boolean> {
        try {
            // `_id` is the version too, so a concurrent writer of the same number loses on either key.
            await (await this.col()).insertOne({ _id: `v${version.version}`, ...version });
            return true;
        } catch (error) {
            if (isDuplicateKey(error)) return false;
            throw error;
        }
    }
}
