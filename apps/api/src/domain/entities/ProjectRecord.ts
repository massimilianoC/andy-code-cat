import type { RecordCollectionDefinition, RecordStatus, RecordValue } from "@andy-code-cat/contracts";

/**
 * Records of the project data store (PROJECT_DATA_STORE.md §4.2, phase D3a).
 *
 * A record belongs to one collection of one project of one owner; every query carries that full
 * scope. Field values live under `data`, whose keys are the collection's field keys (validated:
 * letters, digits, underscore) — no value written by a user ever becomes a MongoDB field name or
 * operator.
 */
export interface ProjectRecordsScope {
    ownerUserId: string;
    projectId: string;
}

export interface RecordCollectionScope extends ProjectRecordsScope {
    collectionId: string;
}

/** A collection's definition as stored (`project_capabilities`, kind "records"). */
export interface RecordCollection {
    id: string;
    ownerUserId: string;
    projectId: string;
    definition: RecordCollectionDefinition;
    schemaVersion: number;
    createdAt: Date;
    updatedAt: Date;
}

/** One indexed value (MongoDB attribute pattern): up to three fields per collection. */
export interface RecordIndexEntry {
    k: string;
    v: string | number | boolean | Date;
}

export interface ProjectRecord {
    id: string;
    /** Public identifier (RECORD_KEY_PATTERN), unique in the collection, never changed. */
    key: string;
    ownerUserId: string;
    projectId: string;
    collectionId: string;
    schemaVersion: number;
    /** null for table collections. */
    status: RecordStatus | null;
    data: Record<string, RecordValue>;
    revision: number;
    sizeBytes: number;
    createdBy: { kind: "owner"; id: string };
    createdAt: Date;
    updatedAt: Date;
    publishedAt?: Date;
}

/**
 * What a write stores besides the data — derived by the application from the collection
 * definition, never supplied by a caller: the index entries, the unique keys, the references.
 */
export interface ProjectRecordWrite {
    schemaVersion: number;
    status: RecordStatus | null;
    data: Record<string, RecordValue>;
    idx: RecordIndexEntry[];
    /** `<fieldKey>:<lowercased value>` of the collection's unique fields. */
    uniq: string[];
    /** `<collectionId>/<recordId>` of every record this one points to. */
    refs: string[];
    /** Lower-cased text of the string values, for the owner's plain-text search. */
    searchText: string;
    sizeBytes: number;
    /** When the record was first published; null while it is a draft or has no status. */
    publishedAt: Date | null;
}

export function recordRef(collectionId: string, recordId: string): string {
    return `${collectionId}/${recordId}`;
}

export function uniqueKey(fieldKey: string, value: string): string {
    return `${fieldKey}:${value.toLowerCase()}`;
}
