import { randomUUID } from "crypto";
import { MongoServerError, type Collection } from "mongodb";
import type { RecordCollectionDefinition } from "@andy-code-cat/contracts";
import { getDb } from "../db/mongo";
import { SCOPE_PROPERTIES, withCollectionValidator } from "../db/collectionValidator";
import type { ProjectRecordsScope, RecordCollection } from "../../domain/entities/ProjectRecord";
import type { CreateRecordCollectionsOutcome, RecordCollectionRepository } from "../../domain/repositories/RecordCollectionRepository";

/**
 * `project_capabilities` (PROJECT_DATA_STORE.md §4.1): one document per declared instance of a
 * project. Record collections are kind "records"; the instance id is the collection id.
 */
const COLLECTION = "project_capabilities";
const KIND = "records" as const;

interface RecordCollectionDocument {
    _id: string;
    ownerUserId: string;
    projectId: string;
    instanceId: string;
    kind: typeof KIND;
    definition: RecordCollectionDefinition;
    schemaVersion: number;
    createdAt: Date;
    updatedAt: Date;
}

function toEntity(doc: RecordCollectionDocument): RecordCollection {
    return {
        id: doc.instanceId,
        ownerUserId: doc.ownerUserId,
        projectId: doc.projectId,
        definition: doc.definition,
        schemaVersion: doc.schemaVersion,
        createdAt: doc.createdAt,
        updatedAt: doc.updatedAt,
    };
}

function projectFilter(scope: ProjectRecordsScope) {
    return { ownerUserId: scope.ownerUserId, projectId: scope.projectId, kind: KIND };
}

const isDuplicateKey = (error: unknown) => error instanceof MongoServerError && error.code === 11000;

export class MongoRecordCollectionRepository implements RecordCollectionRepository {
    private async col(): Promise<Collection<RecordCollectionDocument>> {
        const db = await getDb();
        return db.collection<RecordCollectionDocument>(COLLECTION);
    }

    /** Called once by the boot index step (infra/db/ensureDatabaseIndexes.ts). */
    async ensureIndexes(): Promise<void> {
        const db = await getDb();
        const col = await this.col();
        await withCollectionValidator(db, COLLECTION, {
            bsonType: "object",
            required: ["ownerUserId", "projectId", "instanceId", "kind", "schemaVersion"],
            properties: { ...SCOPE_PROPERTIES, kind: { enum: ["records", "state"] }, schemaVersion: { bsonType: ["int", "long"], minimum: 1 } },
        }, () => col.createIndex({ ownerUserId: 1, projectId: 1, instanceId: 1 }, { name: "project_capabilities_instance", unique: true }));
    }

    async list(scope: ProjectRecordsScope): Promise<RecordCollection[]> {
        const col = await this.col();
        const docs = await col.find(projectFilter(scope)).sort({ createdAt: 1, instanceId: 1 }).toArray();
        return docs.map(toEntity);
    }

    async get(scope: ProjectRecordsScope, collectionId: string): Promise<RecordCollection | null> {
        const col = await this.col();
        const doc = await col.findOne({ ...projectFilter(scope), instanceId: collectionId });
        return doc ? toEntity(doc) : null;
    }

    async createMany(scope: ProjectRecordsScope, definitions: RecordCollectionDefinition[], maxCollections: number): Promise<CreateRecordCollectionsOutcome> {
        const col = await this.col();
        // Every capability instance of the project counts towards the limit.
        const existing = await col.find({ ownerUserId: scope.ownerUserId, projectId: scope.projectId }, { projection: { instanceId: 1 } }).toArray();
        const taken = definitions.find((definition) => existing.some((doc) => doc.instanceId === definition.id));
        if (taken) return { outcome: "exists", collectionId: taken.id };
        if (existing.length + definitions.length > maxCollections) return { outcome: "limit" };

        const now = new Date();
        const docs: RecordCollectionDocument[] = definitions.map((definition, index) => ({
            _id: randomUUID(),
            ownerUserId: scope.ownerUserId,
            projectId: scope.projectId,
            instanceId: definition.id,
            kind: KIND,
            definition,
            schemaVersion: 1,
            // Distinct timestamps keep the blueprint's order when listed.
            createdAt: new Date(now.getTime() + index),
            updatedAt: now,
        }));
        try {
            await col.insertMany(docs, { ordered: true });
        } catch (error) {
            if (!isDuplicateKey(error)) throw error;
            // A concurrent create took one of the ids: undo what this call inserted, all or nothing.
            await col.deleteMany({ _id: { $in: docs.map((doc) => doc._id) }, ownerUserId: scope.ownerUserId, projectId: scope.projectId });
            const conflict = (error as MongoServerError).keyValue?.instanceId;
            return { outcome: "exists", collectionId: typeof conflict === "string" ? conflict : definitions[0]!.id };
        }
        return { outcome: "created", collections: docs.map(toEntity) };
    }

    async update(
        scope: ProjectRecordsScope,
        collectionId: string,
        write: { definition: RecordCollectionDefinition; schemaVersion: number; expectedSchemaVersion: number },
    ): Promise<RecordCollection | null> {
        const col = await this.col();
        const updated = await col.findOneAndUpdate(
            { ...projectFilter(scope), instanceId: collectionId, schemaVersion: write.expectedSchemaVersion },
            { $set: { definition: write.definition, schemaVersion: write.schemaVersion, updatedAt: new Date() } },
            { returnDocument: "after" },
        );
        return updated ? toEntity(updated) : null;
    }

    async delete(scope: ProjectRecordsScope, collectionId: string): Promise<boolean> {
        const col = await this.col();
        return (await col.deleteOne({ ...projectFilter(scope), instanceId: collectionId })).deletedCount === 1;
    }

    async deleteAll(scope: ProjectRecordsScope): Promise<number> {
        const col = await this.col();
        return (await col.deleteMany(projectFilter(scope))).deletedCount;
    }
}
