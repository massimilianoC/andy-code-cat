import { dateRangeCondition } from "./dateRangeFilter";
import { randomUUID } from "crypto";
import { MongoServerError, type Collection } from "mongodb";
import { getDb } from "../db/mongo";
import type { ArcadeStateEntry, ArcadeStateProjectScope, ArcadeStateScope } from "../../domain/entities/ArcadeState";
import type { ArcadeStateRepository, ArcadeStateWriteOutcome } from "../../domain/repositories/ArcadeStateRepository";

/**
 * `project_state` (PROJECT_DATA_STORE.md §4.1): one shared collection, scoped documents. Arcade
 * saves are the instance "arcade"; later `state` instances share the collection with their own id.
 */
const COLLECTION = "project_state";
const INSTANCE_ID = "arcade";

type ArcadeStateDocument = Omit<ArcadeStateEntry, "id"> & { _id: string; instanceId: string };

function toEntity(doc: ArcadeStateDocument): ArcadeStateEntry {
    const { _id, instanceId: _instance, ...rest } = doc;
    return { id: _id, ...rest };
}

function subjectFilter(scope: ArcadeStateScope) {
    return { ownerUserId: scope.ownerUserId, projectId: scope.projectId, instanceId: INSTANCE_ID, subjectKey: scope.subjectKey };
}

function projectFilter(scope: ArcadeStateProjectScope) {
    return { ownerUserId: scope.ownerUserId, projectId: scope.projectId, instanceId: INSTANCE_ID };
}

const isDuplicateKey = (error: unknown) => error instanceof MongoServerError && error.code === 11000;

export class MongoArcadeStateRepository implements ArcadeStateRepository {
    private async col(): Promise<Collection<ArcadeStateDocument>> {
        const db = await getDb();
        return db.collection<ArcadeStateDocument>(COLLECTION);
    }

    /** Called once by the boot index step (infra/db/ensureDatabaseIndexes.ts). */
    async ensureIndexes(): Promise<void> {
        const col = await this.col();
        await Promise.all([
            col.createIndex({ ownerUserId: 1, projectId: 1, instanceId: 1, subjectKey: 1, key: 1 }, { name: "project_state_subject_key", unique: true }),
            col.createIndex({ ownerUserId: 1, projectId: 1, instanceId: 1, updatedAt: -1 }, { name: "project_state_project_newest" }),
        ]);
    }

    async listKeys(scope: ArcadeStateScope): Promise<ArcadeStateEntry[]> {
        const col = await this.col();
        const docs = await col.find(subjectFilter(scope), { projection: { valueJson: 0 } }).sort({ key: 1 }).toArray();
        return docs.map((doc) => toEntity({ ...doc, valueJson: "" }));
    }

    async get(scope: ArcadeStateScope, key: string): Promise<ArcadeStateEntry | null> {
        const col = await this.col();
        const doc = await col.findOne({ ...subjectFilter(scope), key });
        return doc ? toEntity(doc) : null;
    }

    async put(scope: ArcadeStateScope, key: string, write: { valueJson: string; sizeBytes: number; revision: number; maxKeys: number }): Promise<ArcadeStateWriteOutcome> {
        const col = await this.col();
        const now = new Date();
        if (write.revision === 0) {
            if (await col.countDocuments(subjectFilter(scope)) >= write.maxKeys) return { outcome: "key_limit" };
            const doc: ArcadeStateDocument = {
                _id: randomUUID(),
                ...subjectFilter(scope),
                key,
                valueJson: write.valueJson,
                revision: 1,
                sizeBytes: write.sizeBytes,
                updatedAt: now,
            };
            try {
                await col.insertOne(doc);
            } catch (error) {
                if (isDuplicateKey(error)) return { outcome: "stale" };
                throw error;
            }
            return { outcome: "written", entry: toEntity(doc) };
        }
        const updated = await col.findOneAndUpdate(
            { ...subjectFilter(scope), key, revision: write.revision },
            { $set: { valueJson: write.valueJson, sizeBytes: write.sizeBytes, updatedAt: now }, $inc: { revision: 1 } },
            { returnDocument: "after" },
        );
        return updated ? { outcome: "written", entry: toEntity(updated) } : { outcome: "stale" };
    }

    async remove(scope: ArcadeStateScope, key: string, revision: number): Promise<"removed" | "stale" | "missing"> {
        const col = await this.col();
        const result = await col.deleteOne({ ...subjectFilter(scope), key, revision });
        if (result.deletedCount === 1) return "removed";
        return (await col.countDocuments({ ...subjectFilter(scope), key }, { limit: 1 })) > 0 ? "stale" : "missing";
    }

    async keys(scope: ArcadeStateProjectScope): Promise<Array<{ key: string; entries: number; lastWriteAt: Date }>> {
        const col = await this.col();
        const rows = await col.aggregate<{ _id: string; entries: number; lastWriteAt: Date }>([
            { $match: projectFilter(scope) },
            { $group: { _id: "$key", entries: { $sum: 1 }, lastWriteAt: { $max: "$updatedAt" } } },
            { $sort: { _id: 1 } },
        ]).toArray();
        return rows.map((row) => ({ key: row._id, entries: row.entries, lastWriteAt: row.lastWriteAt }));
    }

    async listNewest(scope: ArcadeStateProjectScope, query: { key?: string; subjectContains?: string; from?: Date; to?: Date; skip: number; limit: number }): Promise<{ items: ArcadeStateEntry[]; total: number }> {
        const col = await this.col();
        const updated = dateRangeCondition(query);
        const subject = query.subjectContains?.trim();
        const filter = {
            ...projectFilter(scope),
            ...(query.key !== undefined ? { key: query.key } : {}),
            // Plain text: every regex metacharacter is escaped.
            ...(subject ? { subjectKey: { $regex: subject.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } } : {}),
            ...(updated ? { updatedAt: updated } : {}),
        };
        const [docs, total] = await Promise.all([
            col.find(filter).sort({ updatedAt: -1, _id: 1 }).skip(query.skip).limit(query.limit).toArray(),
            col.countDocuments(filter),
        ]);
        return { items: docs.map(toEntity), total };
    }

    async deleteInProject(scope: ArcadeStateProjectScope, id: string): Promise<boolean> {
        const col = await this.col();
        return (await col.deleteOne({ ...projectFilter(scope), _id: id })).deletedCount === 1;
    }

    async clear(scope: ArcadeStateProjectScope, key?: string): Promise<number> {
        const col = await this.col();
        return (await col.deleteMany({ ...projectFilter(scope), ...(key !== undefined ? { key } : {}) })).deletedCount;
    }

    /** Arcade saves of every project of the owner, by project (library card data badge). */
    async countByProjectForOwner(ownerUserId: string): Promise<Record<string, number>> {
        const col = await this.col();
        const rows = await col.aggregate<{ _id: string; count: number }>([
            { $match: { ownerUserId, instanceId: INSTANCE_ID } },
            { $group: { _id: "$projectId", count: { $sum: 1 } } },
        ]).toArray();
        return Object.fromEntries(rows.map((row) => [row._id, row.count]));
    }
}
