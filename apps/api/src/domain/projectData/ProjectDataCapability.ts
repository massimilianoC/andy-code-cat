/**
 * The contract every record-storing platform capability implements, so that one registry can
 * summarise, list, export, delete and clear a project's data — and so that project deletion can
 * never forget a capability again (it once forgot leaderboard_scores; see release 2026.11.25.5).
 *
 * Every method takes the full scope. Implementations spread it into every query; none may accept
 * a free-form filter from the caller.
 */
export interface ProjectDataScope {
    ownerUserId: string;
    projectId: string;
}

/** A column the owner's table shows for a group, in order (e.g. a form's declared fields). */
export interface ProjectDataColumn {
    key: string;
    label: string;
}

export interface ProjectDataGroupSummary {
    id: string;
    label: string;
    records: number;
    lastWriteAt?: Date;
    /** Declared columns of the group, when the capability knows them. */
    columns?: ProjectDataColumn[];
}

export interface ProjectDataRecord {
    id: string;
    groupId: string;
    createdAt: Date;
    data: Record<string, unknown>;
}

/** Inclusive bounds on the time a record shows (its createdAt in the owner's panel). */
export interface ProjectDataDateRange {
    from?: Date;
    to?: Date;
}

/** What an export takes from the owner's current view: group, text search, date range. */
export interface ProjectDataFilter extends ProjectDataDateRange {
    groupId?: string;
    search?: string;
}

export interface ProjectDataListQuery extends ProjectDataDateRange {
    groupId?: string;
    page: number;
    limit: number;
    search?: string;
}

/**
 * How long a capability keeps records and how much it keeps — the limits it enforces, stated once
 * so the owner sees them and every capability has to declare them (PROJECT_DATA_STORE.md §4.5).
 * An absent limit means none: records are kept until the owner deletes them.
 */
export interface ProjectDataPolicy {
    /** Each record is removed this many days after it was written. */
    retentionDays?: number;
    maxRecordsPerGroup?: number;
    maxRecordsPerProject?: number;
    maxBytesPerProject?: number;
    /** Size of one record. */
    maxRecordBytes?: number;
    /** Records one subject (a player, later a visitor or member) keeps. */
    maxRecordsPerSubject?: number;
    /** At a limit, new records are refused, or the group keeps only its best records. */
    atLimit: "refuse" | "keep_best";
}

export interface ProjectDataCapability {
    /** Stable id, also the typed confirmation for clear(). e.g. "leaderboard", "forms". */
    readonly id: string;
    readonly label: string;
    readonly policy: ProjectDataPolicy;
    groups(scope: ProjectDataScope): Promise<ProjectDataGroupSummary[]>;
    list(scope: ProjectDataScope, query: ProjectDataListQuery): Promise<{ items: ProjectDataRecord[]; total: number }>;
    /** Newest first, at most `max` records. */
    exportRecords(scope: ProjectDataScope, filter: ProjectDataFilter, max: number): Promise<ProjectDataRecord[]>;
    /**
     * The record as one flat table row (column key → value), for capabilities whose stored shape is
     * nested (form submissions keep their values under `fields`). Used by the owner's table and the
     * CSV export; JSON exports keep the stored shape.
     */
    toRow?(record: ProjectDataRecord): Record<string, unknown>;
    deleteRecord(scope: ProjectDataScope, recordId: string): Promise<boolean>;
    /** One group, or every group of the capability when groupId is undefined. Returns records removed. */
    clear(scope: ProjectDataScope, groupId?: string): Promise<number>;
    /**
     * For a capability that keeps more than records (e.g. the definitions of record collections):
     * removes everything it holds for the project. Project deletion calls this instead of clear().
     */
    purgeProject?(scope: ProjectDataScope): Promise<number>;
    /**
     * For a capability whose records follow definitions the owner made: those definitions, so an
     * export can be read without the platform (one JSON document each, with a string `_id`).
     */
    exportDefinitions?(scope: ProjectDataScope): Promise<Array<Record<string, unknown> & { _id: string }>>;
}
