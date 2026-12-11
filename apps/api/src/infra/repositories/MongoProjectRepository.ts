import { ObjectId, type Collection, type Filter } from "mongodb";
import type { Project, ProjectFormSettings, ProjectNotificationSettings, ProjectSeo, ProjectSiteMeta, ProjectTemplateResolution } from "../../domain/entities/Project";
import type { ProjectRepository, AdminProjectFilters, AdminProjectListResult, ProjectIdentity, ProjectKind } from "../../domain/repositories/ProjectRepository";
import { getDb } from "../db/mongo";
import { ARTIFACT_OR_KIOSK_PROJECT, ARTIFACT_PROJECT, KIOSK_PROJECT, PROJECTS_COLLECTION } from "./projectKinds";

interface ProjectDocument {
    _id: ObjectId;
    ownerUserId: ObjectId;
    name: string;
    presetId?: string;
    templateResolution?: ProjectTemplateResolution;
    outputLanguage?: string;
    serviceConfig?: Project["serviceConfig"];
    coverAssetId?: string;
    accessibility?: Project["accessibility"];
    siteMeta?: ProjectSiteMeta;
    seo?: ProjectSeo;
    dataExportResponsibility?: { noticeVersion: string; acceptedAt: Date; userId: ObjectId };
    createdAt: Date;
    deletedAt?: Date;
    parentProjectId?: string;
    /** Absent on every project this repository lists (projectKinds.ts); "kiosk" for an identity read. */
    kind?: "kiosk" | "account";
}

/**
 * Every read and write of the owner and the public sees only projects that were not deleted, and only
 * projects with an artifact: kiosks are read and written by the kiosk repository (projectKinds.ts).
 */
const LIVE = { ...ARTIFACT_PROJECT, deletedAt: { $exists: false } } as const;

function mapDocument(doc: ProjectDocument): Project {
    return {
        id: doc._id.toHexString(),
        ownerUserId: doc.ownerUserId.toHexString(),
        name: doc.name,
        presetId: doc.presetId,
        templateResolution: doc.templateResolution,
        outputLanguage: doc.outputLanguage,
        serviceConfig: doc.serviceConfig,
        ...(doc.coverAssetId ? { coverAssetId: doc.coverAssetId } : {}),
        ...(doc.accessibility ? { accessibility: doc.accessibility } : {}),
        ...(doc.siteMeta ? { siteMeta: doc.siteMeta } : {}),
        ...(doc.seo ? { seo: doc.seo } : {}),
        ...(doc.dataExportResponsibility ? {
            dataExportResponsibility: { ...doc.dataExportResponsibility, userId: doc.dataExportResponsibility.userId.toHexString() },
        } : {}),
        createdAt: doc.createdAt,
        ...(doc.deletedAt ? { deletedAt: doc.deletedAt } : {}),
        ...(doc.parentProjectId ? { parentProjectId: doc.parentProjectId } : {}),
    };
}

export class MongoProjectRepository implements ProjectRepository {
    private async collection(): Promise<Collection<ProjectDocument>> {
        const db = await getDb();
        return db.collection<ProjectDocument>(PROJECTS_COLLECTION);
    }

    async create(ownerUserId: string, name: string, presetId?: string): Promise<Project> {
        const collection = await this.collection();
        const now = new Date();
        const ownerObjectId = new ObjectId(ownerUserId);

        const doc: Omit<ProjectDocument, '_id'> & { _id: ObjectId } = {
            _id: new ObjectId(),
            ownerUserId: ownerObjectId,
            name,
            createdAt: now,
        };
        if (presetId !== undefined) (doc as ProjectDocument).presetId = presetId;

        const result = await collection.insertOne(doc as ProjectDocument);
        const created = await collection.findOne({ _id: result.insertedId });
        if (!created) {
            throw new Error("Cannot load created project");
        }

        return mapDocument(created);
    }

    async listForUser(userId: string, options: { includeDeleted?: boolean } = {}): Promise<Project[]> {
        const collection = await this.collection();
        const ownerObjectId = new ObjectId(userId);
        const docs = await collection.find({ ownerUserId: ownerObjectId, ...(options.includeDeleted ? ARTIFACT_PROJECT : LIVE) }).sort({ createdAt: -1 }).toArray();
        return docs.map(mapDocument);
    }

    async findByIdForUser(projectId: string, userId: string, options: { includeDeleted?: boolean } = {}): Promise<Project | null> {
        const collection = await this.collection();
        const doc = await collection.findOne({
            _id: new ObjectId(projectId),
            ownerUserId: new ObjectId(userId),
            ...(options.includeDeleted ? ARTIFACT_PROJECT : LIVE),
        });
        return doc ? mapDocument(doc) : null;
    }

    async findById(projectId: string): Promise<Project | null> {
        const collection = await this.collection();
        const doc = await collection.findOne({ _id: new ObjectId(projectId), ...LIVE });
        return doc ? mapDocument(doc) : null;
    }

    async setParent(projectId: string, userId: string, parentProjectId: string | null): Promise<boolean> {
        const collection = await this.collection();
        const result = await collection.updateOne(
            { _id: new ObjectId(projectId), ownerUserId: new ObjectId(userId), ...LIVE },
            parentProjectId ? { $set: { parentProjectId } } : { $unset: { parentProjectId: "" } },
        );
        return result.matchedCount === 1;
    }

    async isGuide(projectId: string, userId: string): Promise<boolean> {
        const collection = await this.collection();
        return (await collection.countDocuments({ ownerUserId: new ObjectId(userId), parentProjectId: projectId, ...LIVE }, { limit: 1 })) > 0;
    }

    async softDeleteById(projectId: string, userId: string, at: Date = new Date()): Promise<boolean> {
        const collection = await this.collection();
        const result = await collection.updateOne(
            { _id: new ObjectId(projectId), ownerUserId: new ObjectId(userId), ...LIVE },
            { $set: { deletedAt: at } },
        );
        return result.matchedCount === 1;
    }

    async deleteById(projectId: string, userId: string): Promise<boolean> {
        const collection = await this.collection();
        const result = await collection.deleteOne({
            _id: new ObjectId(projectId),
            ownerUserId: new ObjectId(userId),
            ...ARTIFACT_PROJECT,
        });
        return result.deletedCount > 0;
    }

    async rename(projectId: string, userId: string, name: string): Promise<Project | null> {
        return this.update(projectId, userId, { name });
    }

    async update(projectId: string, userId: string, input: { name?: string; presetId?: string; templateResolution?: ProjectTemplateResolution; outputLanguage?: string }): Promise<Project | null> {
        const collection = await this.collection();
        const setFields: Partial<ProjectDocument> = {};
        if (input.name !== undefined) {
            setFields.name = input.name;
        }
        if (input.presetId !== undefined) {
            setFields.presetId = input.presetId;
        }
        if (input.templateResolution !== undefined) {
            setFields.templateResolution = input.templateResolution;
        }
        if (input.outputLanguage !== undefined) {
            setFields.outputLanguage = input.outputLanguage;
        }
        if (Object.keys(setFields).length === 0) {
            return this.findByIdForUser(projectId, userId);
        }
        const result = await collection.findOneAndUpdate(
            { _id: new ObjectId(projectId), ownerUserId: new ObjectId(userId), ...LIVE },
            { $set: setFields },
            { returnDocument: "after" }
        );
        return result ? mapDocument(result) : null;
    }

    async updateFormSettings(projectId: string, userId: string, settings: ProjectFormSettings): Promise<Project | null> {
        const collection = await this.collection();
        const result = await collection.findOneAndUpdate(
            { _id: new ObjectId(projectId), ownerUserId: new ObjectId(userId), ...LIVE },
            { $set: { "serviceConfig.forms": settings } },
            { returnDocument: "after" },
        );
        return result ? mapDocument(result) : null;
    }

    async updateNotificationSettings(projectId: string, userId: string, settings: ProjectNotificationSettings): Promise<Project | null> {
        const collection = await this.collection();
        const result = await collection.findOneAndUpdate(
            { _id: new ObjectId(projectId), ownerUserId: new ObjectId(userId), ...LIVE },
            { $set: { "serviceConfig.notifications": settings } },
            { returnDocument: "after" },
        );
        return result ? mapDocument(result) : null;
    }

    async findIdentityForUser(projectId: string, userId: string): Promise<ProjectIdentity | null> {
        if (!ObjectId.isValid(projectId) || !ObjectId.isValid(userId)) return null;
        const collection = await this.collection();
        // An artifact project or a kiosk, not deleted: the identity those projects have
        // (projectKinds.ts). Never the account project, which would otherwise read as an artifact.
        const doc = await collection.findOne(
            { _id: new ObjectId(projectId), ownerUserId: new ObjectId(userId), deletedAt: { $exists: false }, ...(ARTIFACT_OR_KIOSK_PROJECT as Filter<ProjectDocument>) },
            { projection: { name: 1, kind: 1, parentProjectId: 1, coverAssetId: 1 } },
        );
        if (!doc) return null;
        return {
            id: doc._id.toHexString(),
            name: doc.name,
            kind: doc.kind === "kiosk" ? "kiosk" : "artifact",
            ...(doc.parentProjectId ? { parentProjectId: doc.parentProjectId } : {}),
            ...(doc.coverAssetId ? { coverAssetId: doc.coverAssetId } : {}),
        };
    }

    async setCover(projectId: string, userId: string, assetId: string | null, kind: ProjectKind = "artifact"): Promise<Project | null> {
        const collection = await this.collection();
        const ofKind = kind === "kiosk" ? { ...KIOSK_PROJECT, deletedAt: { $exists: false } } : LIVE;
        const result = await collection.findOneAndUpdate(
            { _id: new ObjectId(projectId), ownerUserId: new ObjectId(userId), ...ofKind },
            assetId ? { $set: { coverAssetId: assetId } } : { $unset: { coverAssetId: "" } },
            { returnDocument: "after" },
        );
        return result ? mapDocument(result) : null;
    }

    async setAccessibility(projectId: string, userId: string, settings: { layer?: boolean; companion?: boolean; byDefault?: boolean }): Promise<Project | null> {
        const collection = await this.collection();
        const set: Record<string, boolean> = {};
        if (settings.layer !== undefined) set["accessibility.layer"] = settings.layer;
        if (settings.companion !== undefined) set["accessibility.companion"] = settings.companion;
        if (settings.byDefault !== undefined) set["accessibility.byDefault"] = settings.byDefault;
        const filter = { _id: new ObjectId(projectId), ownerUserId: new ObjectId(userId), ...LIVE };
        if (Object.keys(set).length === 0) {
            const doc = await collection.findOne(filter);
            return doc ? mapDocument(doc) : null;
        }
        const result = await collection.findOneAndUpdate(filter, { $set: set }, { returnDocument: "after" });
        return result ? mapDocument(result) : null;
    }

    async setSiteMetaIfAbsent(projectId: string, userId: string, meta: ProjectSiteMeta): Promise<boolean> {
        const collection = await this.collection();
        const result = await collection.updateOne(
            { _id: new ObjectId(projectId), ownerUserId: new ObjectId(userId), siteMeta: { $exists: false }, ...LIVE },
            { $set: { siteMeta: meta } },
        );
        return result.modifiedCount === 1;
    }

    async setSiteMeta(projectId: string, userId: string, meta: ProjectSiteMeta): Promise<Project | null> {
        const collection = await this.collection();
        const result = await collection.findOneAndUpdate(
            { _id: new ObjectId(projectId), ownerUserId: new ObjectId(userId), ...LIVE },
            { $set: { siteMeta: meta } },
            { returnDocument: "after" },
        );
        return result ? mapDocument(result) : null;
    }

    async setSeo(projectId: string, userId: string, seo: ProjectSeo): Promise<Project | null> {
        const collection = await this.collection();
        const result = await collection.findOneAndUpdate(
            { _id: new ObjectId(projectId), ownerUserId: new ObjectId(userId), ...LIVE },
            { $set: { seo } },
            { returnDocument: "after" },
        );
        return result ? mapDocument(result) : null;
    }

    async recordDataExportResponsibility(projectId: string, userId: string, acceptance: { noticeVersion: string; acceptedAt: Date }): Promise<boolean> {
        const collection = await this.collection();
        const owner = new ObjectId(userId);
        const result = await collection.updateOne(
            { _id: new ObjectId(projectId), ownerUserId: owner, ...LIVE },
            { $set: { dataExportResponsibility: { ...acceptance, userId: owner } } },
        );
        return result.matchedCount === 1;
    }

    async listAllPaginated(page: number, limit: number, filters?: AdminProjectFilters): Promise<AdminProjectListResult> {
        const collection = await this.collection();
        const query: Filter<ProjectDocument> = { ...ARTIFACT_PROJECT };
        if (filters?.ownerId) {
            query.ownerUserId = new ObjectId(filters.ownerId);
        }
        if (filters?.search) {
            // Literal substring: the text is escaped, never a pattern the caller controls.
            query.name = { $regex: filters.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };
        }
        if (filters?.presetId) {
            query.presetId = filters.presetId;
        }
        const skip = (page - 1) * limit;
        const [docs, total] = await Promise.all([
            collection.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
            collection.countDocuments(query),
        ]);
        return { projects: docs.map(mapDocument), total };
    }

    async countAll(): Promise<number> {
        const collection = await this.collection();
        return collection.countDocuments(LIVE);
    }

    async adminDeleteById(projectId: string): Promise<boolean> {
        const collection = await this.collection();
        const result = await collection.deleteOne({ _id: new ObjectId(projectId), ...ARTIFACT_PROJECT });
        return result.deletedCount > 0;
    }
}
