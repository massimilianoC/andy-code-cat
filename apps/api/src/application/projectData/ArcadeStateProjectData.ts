import { ARCADE_STATE_LIMITS } from "@andy-code-cat/contracts";
import type { ArcadeStateEntry } from "../../domain/entities/ArcadeState";
import type { ArcadeStateRepository } from "../../domain/repositories/ArcadeStateRepository";
import type {
    ProjectDataCapability,
    ProjectDataFilter,
    ProjectDataGroupSummary,
    ProjectDataListQuery,
    ProjectDataRecord,
    ProjectDataScope,
} from "../../domain/projectData/ProjectDataCapability";

function toRecord(entry: ArcadeStateEntry): ProjectDataRecord {
    return {
        id: entry.id,
        groupId: entry.key,
        createdAt: entry.updatedAt,
        data: { player: entry.subjectKey, revision: entry.revision, sizeBytes: entry.sizeBytes, value: JSON.parse(entry.valueJson) as unknown },
    };
}

/**
 * Arcade saves as project data: one group per key, one record per player holding it. The owner
 * browses, exports and deletes them like any other capability; deleting the project purges them.
 */
export class ArcadeStateProjectData implements ProjectDataCapability {
    readonly id = "arcade_saves";
    readonly label = "Arcade saves";
    readonly policy = {
        maxRecordBytes: ARCADE_STATE_LIMITS.maxValueBytes,
        maxRecordsPerSubject: ARCADE_STATE_LIMITS.maxKeysPerPlayer,
        atLimit: "refuse",
    } as const;

    constructor(private readonly repository: ArcadeStateRepository) { }

    async groups(scope: ProjectDataScope): Promise<ProjectDataGroupSummary[]> {
        const keys = await this.repository.keys(scope);
        return keys.map((key) => ({ id: key.key, label: key.key, records: key.entries, lastWriteAt: key.lastWriteAt }));
    }

    async list(scope: ProjectDataScope, query: ProjectDataListQuery): Promise<{ items: ProjectDataRecord[]; total: number }> {
        const { items, total } = await this.repository.listNewest(scope, {
            key: query.groupId,
            subjectContains: query.search || undefined,
            from: query.from,
            to: query.to,
            skip: (query.page - 1) * query.limit,
            limit: query.limit,
        });
        return { items: items.map(toRecord), total };
    }

    async exportRecords(scope: ProjectDataScope, filter: ProjectDataFilter, max: number): Promise<ProjectDataRecord[]> {
        const { items } = await this.repository.listNewest(scope, {
            key: filter.groupId,
            subjectContains: filter.search || undefined,
            from: filter.from,
            to: filter.to,
            skip: 0,
            limit: max,
        });
        return items.map(toRecord);
    }

    deleteRecord(scope: ProjectDataScope, recordId: string): Promise<boolean> {
        return this.repository.deleteInProject(scope, recordId);
    }

    clear(scope: ProjectDataScope, groupId?: string): Promise<number> {
        return this.repository.clear(scope, groupId);
    }
}
