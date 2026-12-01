import { randomUUID } from "crypto";
import type { Collection, Filter } from "mongodb";
import { getDb } from "../db/mongo";
import type { ProjectDataScope } from "../../domain/projectData/ProjectDataCapability";
import type {
    ExportLogCursor,
    NewProjectDataExportEntry,
    ProjectDataExportEntry,
    ProjectDataExportLogRepository,
} from "../../domain/projectData/ProjectDataExportLog";

const COLLECTION = "project_data_exports";
/** The register is kept for 400 days, then expires. */
const RETENTION_SECONDS = 400 * 24 * 60 * 60;

type ExportDocument = Omit<ProjectDataExportEntry, "id"> & { _id: string };

function toEntity(doc: ExportDocument): ProjectDataExportEntry {
    const { _id, ...rest } = doc;
    return { id: _id, ...rest };
}

function olderThan(cursor: ExportLogCursor | undefined): Filter<ExportDocument> {
    if (!cursor) return {};
    return { $or: [{ at: { $lt: cursor.at } }, { at: cursor.at, _id: { $lt: cursor.id } }] } as Filter<ExportDocument>;
}

/** Append-only register of project data exports (collection `project_data_exports`). */
export class MongoProjectDataExportLogRepository implements ProjectDataExportLogRepository {
    private indexes: Promise<unknown> | null = null;

    private async col(): Promise<Collection<ExportDocument>> {
        const db = await getDb();
        const col = db.collection<ExportDocument>(COLLECTION);
        this.indexes ??= Promise.all([
            col.createIndex({ ownerUserId: 1, projectId: 1, at: -1, _id: -1 }, { name: "project_data_exports_scope" }),
            col.createIndex({ at: -1, _id: -1 }, { name: "project_data_exports_newest" }),
            col.createIndex({ at: 1 }, { expireAfterSeconds: RETENTION_SECONDS, name: "project_data_exports_ttl" }),
        ]).catch((error: unknown) => {
            this.indexes = null;
            throw error;
        });
        await this.indexes;
        return col;
    }

    async record(entry: NewProjectDataExportEntry): Promise<ProjectDataExportEntry> {
        const col = await this.col();
        const doc: ExportDocument = { _id: randomUUID(), ...entry };
        await col.insertOne(doc);
        return toEntity(doc);
    }

    async listForProject(scope: ProjectDataScope, page: { limit: number; before?: ExportLogCursor }): Promise<ProjectDataExportEntry[]> {
        const col = await this.col();
        const filter = { ownerUserId: scope.ownerUserId, projectId: scope.projectId, ...olderThan(page.before) } as Filter<ExportDocument>;
        const docs = await col.find(filter).sort({ at: -1, _id: -1 }).limit(page.limit).toArray();
        return docs.map(toEntity);
    }

    async listAll(page: { limit: number; before?: ExportLogCursor; projectId?: string }): Promise<ProjectDataExportEntry[]> {
        const col = await this.col();
        const filter = { ...(page.projectId ? { projectId: page.projectId } : {}), ...olderThan(page.before) } as Filter<ExportDocument>;
        const docs = await col.find(filter).sort({ at: -1, _id: -1 }).limit(page.limit).toArray();
        return docs.map(toEntity);
    }
}
