import type { Collection } from "mongodb";
import { getDb } from "../db/mongo";
import { SPEND_MODES, type SpendMode } from "../../domain/billing/SpendMode";
import type { SpendModeRepository } from "../../domain/repositories/SpendModeRepository";

/** One document per account that has a mode other than the default (`_id` = account id). */
const COLLECTION = "account_spend_modes";

interface SpendModeDocument {
    _id: string;
    mode: SpendMode;
    updatedAt: Date;
    updatedByUserId: string;
}

async function collection(): Promise<Collection<SpendModeDocument>> {
    const db = await getDb();
    return db.collection<SpendModeDocument>(COLLECTION);
}

export class MongoSpendModeRepository implements SpendModeRepository {
    async get(accountId: string): Promise<SpendMode | null> {
        const doc = await (await collection()).findOne({ _id: accountId });
        if (!doc) return null;
        // A value this code does not know is refused, not read as unlimited.
        if (!(SPEND_MODES as readonly string[]).includes(doc.mode)) {
            throw new Error(`Unknown spend mode "${String(doc.mode)}" stored for account ${accountId}`);
        }
        return doc.mode;
    }

    async set(accountId: string, mode: SpendMode, updatedByUserId: string): Promise<void> {
        await (await collection()).updateOne(
            { _id: accountId },
            { $set: { mode, updatedAt: new Date(), updatedByUserId } },
            { upsert: true },
        );
    }

    async deleteByAccount(accountId: string): Promise<void> {
        await (await collection()).deleteOne({ _id: accountId });
    }
}
