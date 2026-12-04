import { randomUUID } from "crypto";
import type { Collection, Filter } from "mongodb";
import { getDb } from "../db/mongo";
import type { PreviewSnapshot } from "../../domain/entities/PreviewSnapshot";
import type { PreviewSnapshotRepository } from "../../domain/repositories/PreviewSnapshotRepository";

const COLLECTION = "preview_snapshots";
/** One document per project: the last version number given (`seq`). */
const COUNTERS = "project_version_counters";

interface VersionCounterDocument {
    _id: string;
    seq: number;
}

interface PreviewSnapshotDocument {
    _id: string;
    projectId: string;
    conversationId: string;
    sourceMessageId?: string;
    parentSnapshotId?: string;
    versionNumber?: number;
    isActive: boolean;
    artifacts: PreviewSnapshot["artifacts"];
    serviceManifest?: PreviewSnapshot["serviceManifest"];
    focusContext?: PreviewSnapshot["focusContext"];
    metadata?: PreviewSnapshot["metadata"];
    thumbnailPath?: string;
    createdAt: Date;
    activatedAt?: Date;
}

function toEntity(doc: PreviewSnapshotDocument): PreviewSnapshot {
    const { _id, ...rest } = doc;
    return { id: _id, ...rest };
}

export class MongoPreviewSnapshotRepository implements PreviewSnapshotRepository {
    private async col(): Promise<Collection<PreviewSnapshotDocument>> {
        const db = await getDb();
        return db.collection<PreviewSnapshotDocument>(COLLECTION);
    }

    private async counters(): Promise<Collection<VersionCounterDocument>> {
        const db = await getDb();
        return db.collection<VersionCounterDocument>(COUNTERS);
    }

    /** The next number of the project, atomically: two saves at once never share one. */
    private async takeNumber(projectId: string): Promise<number> {
        const counters = await this.counters();
        const next = await counters.findOneAndUpdate(
            { _id: projectId },
            { $inc: { seq: 1 } },
            { upsert: true, returnDocument: "after" },
        );
        return next?.seq ?? 1;
    }

    /**
     * Versions saved before numbers existed get one, in the order they were created, before the
     * project's next version takes its own: so numbers follow creation and never repeat. A version
     * numbered by a concurrent call is skipped (its number is then a gap, never a duplicate).
     */
    private async numberUnnumbered(projectId: string): Promise<boolean> {
        const col = await this.col();
        const missing = await col
            .find({ projectId, versionNumber: { $exists: false } } as Filter<PreviewSnapshotDocument>, { projection: { _id: 1 } })
            .sort({ createdAt: 1 })
            .toArray();
        if (missing.length === 0) return false;
        const highest = await col
            .find({ projectId, versionNumber: { $exists: true } } as Filter<PreviewSnapshotDocument>, { projection: { versionNumber: 1 } })
            .sort({ versionNumber: -1 })
            .limit(1)
            .toArray();
        const counters = await this.counters();
        await counters.updateOne({ _id: projectId }, { $max: { seq: highest[0]?.versionNumber ?? 0 } }, { upsert: true });
        for (const doc of missing) {
            const number = await this.takeNumber(projectId);
            await col.updateOne(
                { _id: doc._id, versionNumber: { $exists: false } } as Filter<PreviewSnapshotDocument>,
                { $set: { versionNumber: number } },
            );
        }
        return true;
    }

    async create(input: {
        projectId: string;
        conversationId: string;
        sourceMessageId?: string;
        parentSnapshotId?: string;
        artifacts: PreviewSnapshot["artifacts"];
        serviceManifest?: PreviewSnapshot["serviceManifest"];
        focusContext?: PreviewSnapshot["focusContext"];
        metadata?: PreviewSnapshot["metadata"];
        activate: boolean;
    }): Promise<PreviewSnapshot> {
        const col = await this.col();

        if (input.activate) {
            await col.updateMany(
                { projectId: input.projectId } as Filter<PreviewSnapshotDocument>,
                { $set: { isActive: false } }
            );
        }

        await this.numberUnnumbered(input.projectId);
        const versionNumber = await this.takeNumber(input.projectId);
        const now = new Date();
        const doc: PreviewSnapshotDocument = {
            _id: randomUUID(),
            projectId: input.projectId,
            conversationId: input.conversationId,
            sourceMessageId: input.sourceMessageId,
            parentSnapshotId: input.parentSnapshotId,
            versionNumber,
            isActive: input.activate,
            artifacts: input.artifacts,
            serviceManifest: input.serviceManifest,
            focusContext: input.focusContext,
            metadata: input.metadata,
            createdAt: now,
            activatedAt: input.activate ? now : undefined,
        };

        await col.insertOne(doc);
        return toEntity(doc);
    }

    async listByConversation(projectId: string, conversationId: string): Promise<PreviewSnapshot[]> {
        const col = await this.col();
        await this.numberUnnumbered(projectId);
        const docs = await col
            .find({ projectId, conversationId } as Filter<PreviewSnapshotDocument>)
            .sort({ createdAt: -1 })
            .toArray();

        return docs.map(toEntity);
    }

    async listByProject(projectId: string): Promise<PreviewSnapshot[]> {
        const col = await this.col();
        await this.numberUnnumbered(projectId);
        const docs = await col
            .find({ projectId } as Filter<PreviewSnapshotDocument>)
            .sort({ createdAt: -1 })
            .toArray();
        return docs.map(toEntity);
    }

    async findById(projectId: string, snapshotId: string): Promise<PreviewSnapshot | null> {
        const col = await this.col();
        const doc = await col.findOne({ _id: snapshotId, projectId } as Filter<PreviewSnapshotDocument>);
        return doc ? toEntity(doc) : null;
    }

    async getActive(projectId: string, conversationId: string): Promise<PreviewSnapshot | null> {
        const col = await this.col();
        const doc = await col.findOne({ projectId, conversationId, isActive: true } as Filter<PreviewSnapshotDocument>);
        return doc ? toEntity(doc) : null;
    }

    async getActiveForProject(projectId: string): Promise<PreviewSnapshot | null> {
        const col = await this.col();
        const doc = await col.findOne({ projectId, isActive: true } as Filter<PreviewSnapshotDocument>);
        return doc ? toEntity(doc) : null;
    }

    async activate(projectId: string, conversationId: string, snapshotId: string): Promise<PreviewSnapshot | null> {
        const col = await this.col();

        const target = await col.findOne({ _id: snapshotId, projectId, conversationId } as Filter<PreviewSnapshotDocument>);
        if (!target) return null;

        await col.updateMany(
            { projectId } as Filter<PreviewSnapshotDocument>,
            { $set: { isActive: false } }
        );

        const now = new Date();
        await col.updateOne(
            { _id: snapshotId, projectId, conversationId } as Filter<PreviewSnapshotDocument>,
            { $set: { isActive: true, activatedAt: now } }
        );

        const updated = await col.findOne({ _id: snapshotId, projectId, conversationId } as Filter<PreviewSnapshotDocument>);
        return updated ? toEntity(updated) : null;
    }

    async activateForProject(projectId: string, snapshotId: string): Promise<PreviewSnapshot | null> {
        const col = await this.col();

        const target = await col.findOne({ _id: snapshotId, projectId } as Filter<PreviewSnapshotDocument>);
        if (!target) return null;

        await col.updateMany(
            { projectId } as Filter<PreviewSnapshotDocument>,
            { $set: { isActive: false } }
        );

        const now = new Date();
        await col.updateOne(
            { _id: snapshotId, projectId } as Filter<PreviewSnapshotDocument>,
            { $set: { isActive: true, activatedAt: now } }
        );

        const updated = await col.findOne({ _id: snapshotId, projectId } as Filter<PreviewSnapshotDocument>);
        return updated ? toEntity(updated) : null;
    }

    async deleteById(projectId: string, snapshotId: string): Promise<boolean> {
        const col = await this.col();
        const result = await col.deleteOne({ _id: snapshotId, projectId } as Filter<PreviewSnapshotDocument>);
        return result.deletedCount === 1;
    }

    async relinkChildren(projectId: string, fromParentId: string, toParentId?: string): Promise<number> {
        const col = await this.col();
        const filter = { projectId, parentSnapshotId: fromParentId } as Filter<PreviewSnapshotDocument>;
        // toParentId undefined means fromParentId was itself a root: its children become roots
        // too, rather than being pinned to a made-up ancestor. $unset (not $set: undefined) so
        // the field is actually absent, matching how roots are stored elsewhere.
        const update: Parameters<typeof col.updateMany>[1] = toParentId
            ? { $set: { parentSnapshotId: toParentId } }
            : { $unset: { parentSnapshotId: "" as const } };
        const result = await col.updateMany(filter, update);
        return result.modifiedCount;
    }

    async updateThumbnailPath(projectId: string, snapshotId: string, storedPath: string): Promise<void> {
        const col = await this.col();
        await col.updateOne(
            { _id: snapshotId, projectId } as Filter<PreviewSnapshotDocument>,
            { $set: { thumbnailPath: storedPath } }
        );
    }

    async getActiveForProjects(projectIds: string[]): Promise<Map<string, PreviewSnapshot>> {
        if (projectIds.length === 0) return new Map();
        const col = await this.col();
        const docs = await col
            .find({ projectId: { $in: projectIds }, isActive: true } as Filter<PreviewSnapshotDocument>)
            .project({ _id: 1, projectId: 1, isActive: 1, thumbnailPath: 1, createdAt: 1, activatedAt: 1, conversationId: 1, sourceMessageId: 1, parentSnapshotId: 1, "metadata.artifactProfile": 1 })
            .toArray();
        const map = new Map<string, PreviewSnapshot>();
        for (const doc of docs) {
            // Cast — the projection keeps all required fields; artifacts omitted intentionally for perf
            map.set(doc.projectId, toEntity(doc as unknown as PreviewSnapshotDocument));
        }
        return map;
    }

    async deleteByProject(projectId: string): Promise<number> {
        const col = await this.col();
        const result = await col.deleteMany({ projectId } as Filter<PreviewSnapshotDocument>);
        await (await this.counters()).deleteOne({ _id: projectId });
        return result.deletedCount;
    }
}
