import { getDb } from "../db/mongo";

/**
 * The background worker's sign of life, in the database the API already reads: the API cannot see
 * the worker's alive file (another container), and without it a run would sit "in coda" for ever,
 * with no error, whenever no worker is running (owner, 2026-12-04).
 */
const COLLECTION = "worker_heartbeats";
const ID = "background-worker";

type HeartbeatDoc = { _id: string; workerId: string; seenAt: Date };

export class MongoWorkerHeartbeat {
    async beat(workerId: string, at: Date = new Date()): Promise<void> {
        const db = await getDb();
        await db.collection<HeartbeatDoc>(COLLECTION).updateOne({ _id: ID }, { $set: { workerId, seenAt: at } }, { upsert: true });
    }

    async lastSeen(): Promise<Date | null> {
        const db = await getDb();
        const doc = await db.collection<HeartbeatDoc>(COLLECTION).findOne({ _id: ID });
        return doc?.seenAt ?? null;
    }
}
