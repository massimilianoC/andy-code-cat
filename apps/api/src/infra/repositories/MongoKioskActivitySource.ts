import type { Document } from "mongodb";
import type { BackgroundRunStatus } from "../../domain/entities/BackgroundRun";
import type { KioskActivitySource, KioskRunSummary } from "../../domain/repositories/KioskActivitySource";
import { getDb } from "../db/mongo";

/** The collections the counts read (MongoBackgroundRunRepository, MongoLeaderboardRepository). */
const RUNS = "background_runs";
const SCORES = "leaderboard_scores";

/** Counts for the Kiosk Hub's Analytics: projections and a group, nothing a guest wrote is returned. */
export class MongoKioskActivitySource implements KioskActivitySource {
    async runs(ownerUserId: string, kioskId: string, limit: number): Promise<KioskRunSummary[]> {
        const db = await getDb();
        const docs = await db.collection(RUNS)
            .find({ userId: ownerUserId, "origin.kioskId": kioskId }, { projection: { projectId: 1, status: 1, "origin.guest": 1, createdAt: 1 } })
            .sort({ createdAt: -1 })
            .limit(limit)
            .toArray();
        return docs.map((doc: Document) => ({
            projectId: String(doc.projectId),
            status: doc.status as BackgroundRunStatus,
            guest: doc.origin?.guest === true,
            createdAt: doc.createdAt as Date,
        }));
    }

    async scoresByItem(ownerUserId: string, kioskId: string): Promise<Array<{ projectId: string; entries: number }>> {
        const db = await getDb();
        const rows = await db.collection(SCORES).aggregate<{ _id: string; entries: number }>([
            { $match: { ownerUserId, "source.kioskId": kioskId } },
            { $group: { _id: "$projectId", entries: { $sum: 1 } } },
            { $sort: { entries: -1 } },
        ]).toArray();
        return rows.map((row) => ({ projectId: row._id, entries: row.entries }));
    }
}
