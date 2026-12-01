import { PROJECT_RECORDS_LIMITS } from "@andy-code-cat/contracts";
import { recordRef, type ProjectRecord } from "../../domain/entities/ProjectRecord";
import type { ProjectRecordRepository } from "../../domain/repositories/ProjectRecordRepository";
import type { RecordCollectionRepository } from "../../domain/repositories/RecordCollectionRepository";
import type {
    ProjectDataCapability,
    ProjectDataFilter,
    ProjectDataGroupSummary,
    ProjectDataListQuery,
    ProjectDataRecord,
    ProjectDataScope,
} from "../../domain/projectData/ProjectDataCapability";
import { projectRecordsError } from "../projectRecords/ManageProjectRecords";

function toRecord(record: ProjectRecord): ProjectDataRecord {
    return {
        id: record.id,
        groupId: record.collectionId,
        createdAt: record.createdAt,
        data: {
            status: record.status,
            schemaVersion: record.schemaVersion,
            revision: record.revision,
            updatedAt: record.updatedAt.toISOString(),
            ...(record.publishedAt ? { publishedAt: record.publishedAt.toISOString() } : {}),
            fields: record.data,
        },
    };
}

/**
 * Project records as project data (PROJECT_DATA_STORE.md phase D3a): one group per collection.
 * The panel lists, exports and deletes them like any other capability — with the same reference
 * rules as the records editor — and deleting the project purges records and definitions.
 */
export class RecordsProjectData implements ProjectDataCapability {
    readonly id = "records";
    readonly label = "Records";
    readonly policy = {
        maxRecordsPerProject: PROJECT_RECORDS_LIMITS.recordsPerProject,
        maxBytesPerProject: PROJECT_RECORDS_LIMITS.bytesPerProject,
        maxRecordBytes: PROJECT_RECORDS_LIMITS.recordBytes,
        atLimit: "refuse",
    } as const;

    constructor(
        private readonly collections: RecordCollectionRepository,
        private readonly records: ProjectRecordRepository,
    ) { }

    async groups(scope: ProjectDataScope): Promise<ProjectDataGroupSummary[]> {
        const [collections, counts] = await Promise.all([this.collections.list(scope), this.records.countsByCollection(scope)]);
        return collections.map((collection) => {
            const count = counts.find((entry) => entry.collectionId === collection.id);
            return {
                id: collection.id,
                label: collection.definition.label,
                records: count?.records ?? 0,
                ...(count ? { lastWriteAt: count.lastWriteAt } : {}),
            };
        });
    }

    async list(scope: ProjectDataScope, query: ProjectDataListQuery): Promise<{ items: ProjectDataRecord[]; total: number }> {
        const { items, total } = await this.records.list(scope, {
            collectionId: query.groupId,
            search: query.search,
            from: query.from,
            to: query.to,
            skip: (query.page - 1) * query.limit,
            limit: query.limit,
        });
        return { items: items.map(toRecord), total };
    }

    async exportRecords(scope: ProjectDataScope, filter: ProjectDataFilter, max: number): Promise<ProjectDataRecord[]> {
        const { items } = await this.records.list(scope, {
            collectionId: filter.groupId,
            search: filter.search,
            from: filter.from,
            to: filter.to,
            skip: 0,
            limit: max,
        });
        return items.map(toRecord);
    }

    async exportDefinitions(scope: ProjectDataScope): Promise<Array<Record<string, unknown> & { _id: string }>> {
        const collections = await this.collections.list(scope);
        return collections.map((collection) => ({
            _id: collection.id,
            schemaVersion: collection.schemaVersion,
            definition: collection.definition,
        }));
    }

    async deleteRecord(scope: ProjectDataScope, recordId: string): Promise<boolean> {
        const record = await this.records.findInProject(scope, recordId);
        if (!record) return false;
        if (await this.records.isReferenced(scope, recordRef(record.collectionId, record.id), record.id)) {
            throw projectRecordsError("PROJECT_RECORD_REFERENCED", "Another record points to this one: change that record first.");
        }
        return this.records.delete({ ...scope, collectionId: record.collectionId }, record.id);
    }

    /** One collection's records — refused while another collection points into it — or all of them. Definitions stay. */
    async clear(scope: ProjectDataScope, groupId?: string): Promise<number> {
        if (groupId !== undefined && await this.records.isCollectionReferenced(scope, groupId)) {
            throw projectRecordsError("PROJECT_RECORDS_COLLECTION_REFERENCED", "Records of another collection point to this one: change them first.");
        }
        return this.records.clear(scope, groupId);
    }

    async purgeProject(scope: ProjectDataScope): Promise<number> {
        const removed = await this.records.clear(scope);
        await this.collections.deleteAll(scope);
        return removed;
    }
}
