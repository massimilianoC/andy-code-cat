import type { Collection } from "mongodb";
import { getDb } from "../db/mongo";
import type { NotificationThrottleRepository } from "../../domain/repositories/NotificationThrottleRepository";

/** `notification_throttles`: one document per key, held until `until`; expired ones are removed by TTL. */
interface ThrottleDocument {
    _id: string;
    until: Date;
}

const isDuplicateKey = (error: unknown) => (error as { code?: unknown } | null)?.code === 11000;

export class MongoNotificationThrottleRepository implements NotificationThrottleRepository {
    /** Created once at boot (ensureDatabaseIndexes). */
    async ensureIndexes(): Promise<void> {
        await (await this.col()).createIndex({ until: 1 }, { name: "notification_throttles_ttl", expireAfterSeconds: 0 });
    }

    private async col(): Promise<Collection<ThrottleDocument>> {
        return (await getDb()).collection<ThrottleDocument>("notification_throttles");
    }

    async tryAcquire(key: string, until: Date, now: Date): Promise<boolean> {
        try {
            // Matches a free key (its window over) or, with none stored, inserts it; a key still held
            // matches nothing, and the insert the upsert then tries collides on `_id`.
            await (await this.col()).updateOne({ _id: key, until: { $lte: now } }, { $set: { until } }, { upsert: true });
            return true;
        } catch (error) {
            if (isDuplicateKey(error)) return false;
            throw error;
        }
    }
}
