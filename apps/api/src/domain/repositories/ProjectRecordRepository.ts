import type { RecordStatus } from "@andy-code-cat/contracts";
import type { ProjectRecord, ProjectRecordWrite, ProjectRecordsScope, RecordCollectionScope, RecordIndexEntry } from "../entities/ProjectRecord";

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

/** A read of published records for a site (D3b). Values are already of the stored index type. */
export interface PublishedRecordQuery {
    where: Array<{ k: string; v: RecordIndexEntry["v"] }>;
    sort: { k: string; direction: 1 | -1 } | null;
    skip: number;
    limit: number;
}

export interface ProjectRecordRepository {
    /** `duplicate` with field "key" when the key is taken in the collection. */
    create(scope: RecordCollectionScope, write: ProjectRecordWrite, createdBy: ProjectRecord["createdBy"], key: string): Promise<ProjectRecordWriteOutcome>;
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
    /** Records of the collection with these keys (any status). */
    findByKeys(scope: RecordCollectionScope, keys: string[]): Promise<ProjectRecord[]>;
    /** Records of the collection with these ids (any status). */
    findByIds(scope: RecordCollectionScope, recordIds: string[]): Promise<ProjectRecord[]>;
    /**
     * Published records only, filtered and sorted on index entries; ties and the default order are
     * creation order. `total` counts every match.
     */
    queryPublished(scope: RecordCollectionScope, query: PublishedRecordQuery): Promise<{ items: ProjectRecord[]; total: number }>;
    /** Of `recordIds`, those that exist in the collection. */
    existing(scope: RecordCollectionScope, recordIds: string[]): Promise<string[]>;
    /** Whether a record other than `exceptRecordId` points to `ref` (`<collectionId>/<recordId>`). */
    isReferenced(scope: ProjectRecordsScope, ref: string, exceptRecordId?: string): Promise<boolean>;
    /** Whether a record of another collection points to any record of `collectionId`. */
    isCollectionReferenced(scope: ProjectRecordsScope, collectionId: string): Promise<boolean>;
    /** One collection, or every collection of the project. Returns records removed. */
    clear(scope: ProjectRecordsScope, collectionId?: string): Promise<number>;
}
