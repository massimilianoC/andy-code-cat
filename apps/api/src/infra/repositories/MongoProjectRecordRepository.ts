import { dateRangeCondition } from "./dateRangeFilter";
import { randomUUID } from "crypto";
import { MongoServerError, type Collection, type Filter } from "mongodb";
import type { RecordStatus, RecordValue } from "@andy-code-cat/contracts";
import { getDb } from "../db/mongo";
import { SCOPE_PROPERTIES, withCollectionValidator } from "../db/collectionValidator";
import type { ProjectRecord, ProjectRecordWrite, ProjectRecordsScope, RecordCollectionScope, RecordIndexEntry } from "../../domain/entities/ProjectRecord";
import type { ProjectRecordListQuery, ProjectRecordRepository, ProjectRecordWriteOutcome, PublishedRecordQuery } from "../../domain/repositories/ProjectRecordRepository";

/**
 * `project_records` (PROJECT_DATA_STORE.md §4.2): one shared collection, scoped documents. The
 * instance id is the record collection's id.
 */
const COLLECTION = "project_records";

interface ProjectRecordDocument {
    _id: string;
    key: string;
    ownerUserId: string;
    projectId: string;
    instanceId: string;
    schemaVersion: number;
    status: RecordStatus | null;
    data: Record<string, RecordValue>;
    idx: RecordIndexEntry[];
    /** Absent when the collection has no unique field (the unique index is partial on it). */
    uniq?: string[];
    refs: string[];
    searchText: string;
    revision: number;
    sizeBytes: number;
    createdBy: ProjectRecord["createdBy"];
    createdAt: Date;
    updatedAt: Date;
    publishedAt?: Date;
}

function toEntity(doc: ProjectRecordDocument): ProjectRecord {
    return {
        id: doc._id,
        key: doc.key,
        ownerUserId: doc.ownerUserId,
        projectId: doc.projectId,
        collectionId: doc.instanceId,
        schemaVersion: doc.schemaVersion,
        status: doc.status,
        data: doc.data,
        revision: doc.revision,
        sizeBytes: doc.sizeBytes,
        createdBy: doc.createdBy,
        createdAt: doc.createdAt,
        updatedAt: doc.updatedAt,
        ...(doc.publishedAt ? { publishedAt: doc.publishedAt } : {}),
    };
}

function projectFilter(scope: ProjectRecordsScope): Filter<ProjectRecordDocument> {
    return { ownerUserId: scope.ownerUserId, projectId: scope.projectId };
}

function collectionFilter(scope: RecordCollectionScope): Filter<ProjectRecordDocument> {
    return { ownerUserId: scope.ownerUserId, projectId: scope.projectId, instanceId: scope.collectionId };
}

function escapeRegex(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The field a duplicate-key error is about, from the `uniq` entry it collided on. */
function duplicateField(error: unknown): string | null {
    if (!(error instanceof MongoServerError) || error.code !== 11000) return null;
    if (typeof (error.keyValue as Record<string, unknown> | undefined)?.key === "string") return "key";
    const value = (error.keyValue as Record<string, unknown> | undefined)?.uniq;
    return typeof value === "string" ? value.split(":")[0]! : "unique";
}

function storedFields(write: ProjectRecordWrite) {
    return {
        schemaVersion: write.schemaVersion,
        status: write.status,
        data: write.data,
        idx: write.idx,
        refs: write.refs,
        searchText: write.searchText,
        sizeBytes: write.sizeBytes,
    };
}

export class MongoProjectRecordRepository implements ProjectRecordRepository {
    private async col(): Promise<Collection<ProjectRecordDocument>> {
        const db = await getDb();
        return db.collection<ProjectRecordDocument>(COLLECTION);
    }

    /** Called once by the boot index step (infra/db/ensureDatabaseIndexes.ts). */
    async ensureIndexes(): Promise<void> {
        const db = await getDb();
        const col = await this.col();
        await withCollectionValidator(db, COLLECTION, {
            bsonType: "object",
            required: ["ownerUserId", "projectId", "instanceId", "key", "data", "revision", "sizeBytes"],
            properties: {
                ...SCOPE_PROPERTIES,
                key: { bsonType: "string", pattern: "^[a-z0-9]+(?:-[a-z0-9]+)*$", maxLength: 48 },
                data: { bsonType: "object" },
                revision: { bsonType: ["int", "long"], minimum: 1 },
            },
        }, () => Promise.all([
            col.createIndex({ ownerUserId: 1, projectId: 1, instanceId: 1, updatedAt: -1 }, { name: "project_records_newest" }),
            col.createIndex({ ownerUserId: 1, projectId: 1, instanceId: 1, "idx.k": 1, "idx.v": 1 }, { name: "project_records_idx" }),
            col.createIndex({ ownerUserId: 1, projectId: 1, instanceId: 1, uniq: 1 }, {
                name: "project_records_unique",
                unique: true,
                partialFilterExpression: { uniq: { $exists: true } },
            }),
            col.createIndex({ ownerUserId: 1, projectId: 1, refs: 1 }, { name: "project_records_refs" }),
            col.createIndex({ ownerUserId: 1, projectId: 1, instanceId: 1, key: 1 }, {
                name: "project_records_key",
                unique: true,
                partialFilterExpression: { key: { $exists: true } },
            }),
        ]));
    }

    async create(scope: RecordCollectionScope, write: ProjectRecordWrite, createdBy: ProjectRecord["createdBy"], key: string): Promise<ProjectRecordWriteOutcome> {
        const col = await this.col();
        const now = new Date();
        const doc: ProjectRecordDocument = {
            _id: randomUUID(),
            key,
            ownerUserId: scope.ownerUserId,
            projectId: scope.projectId,
            instanceId: scope.collectionId,
            ...storedFields(write),
            ...(write.uniq.length > 0 ? { uniq: write.uniq } : {}),
            revision: 1,
            createdBy,
            createdAt: now,
            updatedAt: now,
            ...(write.publishedAt ? { publishedAt: write.publishedAt } : {}),
        };
        try {
            await col.insertOne(doc);
        } catch (error) {
            const field = duplicateField(error);
            if (field) return { outcome: "duplicate", field };
            throw error;
        }
        return { outcome: "written", record: toEntity(doc) };
    }

    async get(scope: RecordCollectionScope, recordId: string): Promise<ProjectRecord | null> {
        const col = await this.col();
        const doc = await col.findOne({ ...collectionFilter(scope), _id: recordId });
        return doc ? toEntity(doc) : null;
    }

    async findInProject(scope: ProjectRecordsScope, recordId: string): Promise<ProjectRecord | null> {
        const col = await this.col();
        const doc = await col.findOne({ ...projectFilter(scope), _id: recordId });
        return doc ? toEntity(doc) : null;
    }

    async update(scope: RecordCollectionScope, recordId: string, write: ProjectRecordWrite, expectedRevision: number): Promise<ProjectRecordWriteOutcome> {
        const col = await this.col();
        const unset: Record<string, ""> = {};
        if (write.uniq.length === 0) unset.uniq = "";
        if (!write.publishedAt) unset.publishedAt = "";
        let updated: ProjectRecordDocument | null;
        try {
            updated = await col.findOneAndUpdate(
                { ...collectionFilter(scope), _id: recordId, revision: expectedRevision },
                {
                    $set: {
                        ...storedFields(write),
                        ...(write.uniq.length > 0 ? { uniq: write.uniq } : {}),
                        ...(write.publishedAt ? { publishedAt: write.publishedAt } : {}),
                        updatedAt: new Date(),
                    },
                    $inc: { revision: 1 },
                    ...(Object.keys(unset).length > 0 ? { $unset: unset } : {}),
                },
                { returnDocument: "after" },
            );
        } catch (error) {
            const field = duplicateField(error);
            if (field) return { outcome: "duplicate", field };
            throw error;
        }
        if (updated) return { outcome: "written", record: toEntity(updated) };
        const exists = await col.countDocuments({ ...collectionFilter(scope), _id: recordId }, { limit: 1 });
        return exists > 0 ? { outcome: "stale" } : { outcome: "missing" };
    }

    async delete(scope: RecordCollectionScope, recordId: string): Promise<boolean> {
        const col = await this.col();
        return (await col.deleteOne({ ...collectionFilter(scope), _id: recordId })).deletedCount === 1;
    }

    async list(scope: ProjectRecordsScope, query: ProjectRecordListQuery): Promise<{ items: ProjectRecord[]; total: number }> {
        const col = await this.col();
        const filter: Filter<ProjectRecordDocument> = {
            ...projectFilter(scope),
            ...(query.collectionId !== undefined ? { instanceId: query.collectionId } : {}),
            ...(query.status !== undefined ? { status: query.status } : {}),
            ...(query.search ? { searchText: { $regex: escapeRegex(query.search.toLowerCase()) } } : {}),
            ...(dateRangeCondition(query) ? { createdAt: dateRangeCondition(query) } : {}),
        };
        const [docs, total] = await Promise.all([
            col.find(filter).sort({ updatedAt: -1, _id: 1 }).skip(query.skip).limit(query.limit).toArray(),
            col.countDocuments(filter),
        ]);
        return { items: docs.map(toEntity), total };
    }

    async countsByCollection(scope: ProjectRecordsScope): Promise<Array<{ collectionId: string; records: number; lastWriteAt: Date }>> {
        const col = await this.col();
        const rows = await col.aggregate<{ _id: string; records: number; lastWriteAt: Date }>([
            { $match: projectFilter(scope) },
            { $group: { _id: "$instanceId", records: { $sum: 1 }, lastWriteAt: { $max: "$updatedAt" } } },
            { $sort: { _id: 1 } },
        ]).toArray();
        return rows.map((row) => ({ collectionId: row._id, records: row.records, lastWriteAt: row.lastWriteAt }));
    }

    async usage(scope: ProjectRecordsScope): Promise<{ records: number; bytes: number }> {
        const col = await this.col();
        const [row] = await col.aggregate<{ records: number; bytes: number }>([
            { $match: projectFilter(scope) },
            { $group: { _id: null, records: { $sum: 1 }, bytes: { $sum: "$sizeBytes" } } },
        ]).toArray();
        return { records: row?.records ?? 0, bytes: row?.bytes ?? 0 };
    }

    async findByKeys(scope: RecordCollectionScope, keys: string[]): Promise<ProjectRecord[]> {
        if (keys.length === 0) return [];
        const col = await this.col();
        const docs = await col.find({ ...collectionFilter(scope), key: { $in: keys } }).toArray();
        return docs.map(toEntity);
    }

    async findByIds(scope: RecordCollectionScope, recordIds: string[]): Promise<ProjectRecord[]> {
        if (recordIds.length === 0) return [];
        const col = await this.col();
        const docs = await col.find({ ...collectionFilter(scope), _id: { $in: recordIds } }).toArray();
        return docs.map(toEntity);
    }

    async queryPublished(scope: RecordCollectionScope, query: PublishedRecordQuery): Promise<{ items: ProjectRecord[]; total: number }> {
        const col = await this.col();
        const match: Filter<ProjectRecordDocument> = {
            ...collectionFilter(scope),
            status: "published",
            ...(query.where.length > 0 ? { $and: query.where.map((entry) => ({ idx: { $elemMatch: { k: entry.k, v: entry.v } } })) } : {}),
        };
        // Missing sort values come first ascending (MongoDB order); creation order breaks ties.
        const pipeline = [
            { $match: match },
            ...(query.sort
                ? [
                    { $addFields: { _sort: { $arrayElemAt: [{ $filter: { input: "$idx", as: "e", cond: { $eq: ["$$e.k", query.sort.k] } } }, 0] } } },
                    { $sort: { "_sort.v": query.sort.direction, createdAt: 1, _id: 1 } as Record<string, 1 | -1> },
                ]
                : [{ $sort: { createdAt: 1, _id: 1 } as Record<string, 1 | -1> }]),
            { $skip: query.skip },
            { $limit: query.limit },
            { $project: { _sort: 0 } },
        ];
        const [docs, total] = await Promise.all([
            col.aggregate<ProjectRecordDocument>(pipeline).toArray(),
            col.countDocuments(match),
        ]);
        return { items: docs.map(toEntity), total };
    }

    async existing(scope: RecordCollectionScope, recordIds: string[]): Promise<string[]> {
        if (recordIds.length === 0) return [];
        const col = await this.col();
        const docs = await col.find({ ...collectionFilter(scope), _id: { $in: recordIds } }, { projection: { _id: 1 } }).toArray();
        return docs.map((doc) => doc._id);
    }

    async isReferenced(scope: ProjectRecordsScope, ref: string, exceptRecordId?: string): Promise<boolean> {
        const col = await this.col();
        const filter: Filter<ProjectRecordDocument> = {
            ...projectFilter(scope),
            refs: ref,
            ...(exceptRecordId !== undefined ? { _id: { $ne: exceptRecordId } } : {}),
        };
        return (await col.countDocuments(filter, { limit: 1 })) > 0;
    }

    async isCollectionReferenced(scope: ProjectRecordsScope, collectionId: string): Promise<boolean> {
        const col = await this.col();
        const filter: Filter<ProjectRecordDocument> = {
            ...projectFilter(scope),
            instanceId: { $ne: collectionId },
            refs: { $regex: `^${escapeRegex(collectionId)}/` },
        };
        return (await col.countDocuments(filter, { limit: 1 })) > 0;
    }

    async clear(scope: ProjectRecordsScope, collectionId?: string): Promise<number> {
        const col = await this.col();
        return (await col.deleteMany({ ...projectFilter(scope), ...(collectionId !== undefined ? { instanceId: collectionId } : {}) })).deletedCount;
    }

    /** Records of every project of the owner, by project (library card data badge). */
    async countByProjectForOwner(ownerUserId: string): Promise<Record<string, number>> {
        const col = await this.col();
        const rows = await col.aggregate<{ _id: string; count: number }>([
            { $match: { ownerUserId } },
            { $group: { _id: "$projectId", count: { $sum: 1 } } },
        ]).toArray();
        return Object.fromEntries(rows.map((row) => [row._id, row.count]));
    }
}
