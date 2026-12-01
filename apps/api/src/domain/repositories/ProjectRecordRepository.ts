import type { RecordStatus } from "@andy-code-cat/contracts";
import type { ProjectRecord, ProjectRecordWrite, ProjectRecordsScope, RecordCollectionScope } from "../entities/ProjectRecord";

export type ProjectRecordWriteOutcome =
    | { outcome: "written"; record: ProjectRecord }
    /** A unique field's value is held by another record; `field` names it. */
    | { outcome: "duplicate"; field: string }
    | { outcome: "stale" }
    | { outcome: "missing" };

export interface ProjectRecordListQuery {
    collectionId?: string;
    status?: RecordStatus;
    /** Plain text, matched case-insensitively. Never a query. */
    search?: string;
    /** Inclusive range on createdAt. */
    from?: Date;
    to?: Date;
    skip: number;
    limit: number;
}

export interface ProjectRecordRepository {
    create(scope: RecordCollectionScope, write: ProjectRecordWrite, createdBy: ProjectRecord["createdBy"]): Promise<ProjectRecordWriteOutcome>;
    get(scope: RecordCollectionScope, recordId: string): Promise<ProjectRecord | null>;
    /** The record with this id in any collection of the project (data panel, which knows only the id). */
    findInProject(scope: ProjectRecordsScope, recordId: string): Promise<ProjectRecord | null>;
    /** Replaces the record only if it still has `expectedRevision`; a write increments it. */
    update(scope: RecordCollectionScope, recordId: string, write: ProjectRecordWrite, expectedRevision: number): Promise<ProjectRecordWriteOutcome>;
    delete(scope: RecordCollectionScope, recordId: string): Promise<boolean>;
    /** Newest first. */
    list(scope: ProjectRecordsScope, query: ProjectRecordListQuery): Promise<{ items: ProjectRecord[]; total: number }>;
    /** Records and latest write per collection. */
    countsByCollection(scope: ProjectRecordsScope): Promise<Array<{ collectionId: string; records: number; lastWriteAt: Date }>>;
    usage(scope: ProjectRecordsScope): Promise<{ records: number; bytes: number }>;
    /** Of `recordIds`, those that exist in the collection. */
    existing(scope: RecordCollectionScope, recordIds: string[]): Promise<string[]>;
    /** Whether a record other than `exceptRecordId` points to `ref` (`<collectionId>/<recordId>`). */
    isReferenced(scope: ProjectRecordsScope, ref: string, exceptRecordId?: string): Promise<boolean>;
    /** Whether a record of another collection points to any record of `collectionId`. */
    isCollectionReferenced(scope: ProjectRecordsScope, collectionId: string): Promise<boolean>;
    /** One collection, or every collection of the project. Returns records removed. */
    clear(scope: ProjectRecordsScope, collectionId?: string): Promise<number>;
}
