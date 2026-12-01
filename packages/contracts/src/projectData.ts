import { z } from "zod";

/**
 * Project data — one owner-facing view over every platform capability that stores records for a
 * project (leaderboards, form submissions, …). docs/specs/PROJECT_DATA_PANEL.md.
 *
 * A capability groups its records (a leaderboard board, a form). Records are shown as plain JSON;
 * the owner can list, export, delete one, or clear a group or the whole capability.
 */

export const projectDataCapabilityIdSchema = z.string().regex(/^[a-z][a-z0-9-]{1,31}$/);
export const projectDataGroupIdSchema = z.string().min(1).max(64).regex(/^[A-Za-z0-9_.:-]+$/);

export interface ProjectDataColumnDto {
    key: string;
    label: string;
}

export interface ProjectDataGroupSummaryDto {
    id: string;
    label: string;
    records: number;
    lastWriteAt?: string;
    /** Declared columns (a form's fields, in form order); absent when the capability has none. */
    columns?: ProjectDataColumnDto[];
}

/** Limits the capability enforces; an absent limit means none (PROJECT_DATA_STORE.md §4.5). */
export interface ProjectDataPolicyDto {
    retentionDays?: number;
    maxRecordsPerGroup?: number;
    maxRecordsPerProject?: number;
    maxBytesPerProject?: number;
    maxRecordBytes?: number;
    maxRecordsPerSubject?: number;
    atLimit: "refuse" | "keep_best";
}

export interface ProjectDataCapabilitySummaryDto {
    id: string;
    label: string;
    policy: ProjectDataPolicyDto;
    records: number;
    lastWriteAt?: string;
    groups: ProjectDataGroupSummaryDto[];
}

export interface ProjectDataSummaryDto {
    capabilities: ProjectDataCapabilitySummaryDto[];
}

export interface ProjectDataRecordDto {
    id: string;
    groupId: string;
    createdAt: string;
    /** The stored record, as the owner may see it. Never contains another project's data. */
    data: Record<string, unknown>;
    /** The record as one flat table row, for capabilities with a nested stored shape (forms). */
    row?: Record<string, unknown>;
}

/** An instant with its offset (the browser sends local midnight / end of day as ISO 8601). */
const instantSchema = z.string().datetime({ offset: true });

/** The owner's current view of a capability: group, plain-text search, date range (inclusive). */
const projectDataViewSchema = {
    groupId: projectDataGroupIdSchema.optional(),
    /** Plain text, matched case-insensitively against the record's string values. Never a query language. */
    search: z.string().trim().max(100).optional(),
    from: instantSchema.optional(),
    to: instantSchema.optional(),
};

export const listProjectDataRecordsQuerySchema = z.object({
    ...projectDataViewSchema,
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type ListProjectDataRecordsQuery = z.infer<typeof listProjectDataRecordsQuerySchema>;

export interface ProjectDataRecordPageDto {
    items: ProjectDataRecordDto[];
    total: number;
    page: number;
    limit: number;
}

export const clearProjectDataSchema = z.object({
    groupId: projectDataGroupIdSchema.optional(),
    /** Must equal the capability id: a typed confirmation, so a stray request cannot wipe data. */
    confirm: z.string(),
}).strict();

export const exportProjectDataQuerySchema = z.object({
    ...projectDataViewSchema,
    format: z.enum(["json", "csv"]).default("json"),
    /** CSV separator: `comma` (RFC 4180) or `semicolon` (Excel in Italian and most European locales). */
    separator: z.enum(["comma", "semicolon"]).default("comma"),
});

/** Upper bound of one export; a capability with more records is exported in its newest N. */
export const PROJECT_DATA_EXPORT_MAX_RECORDS = 10_000;

// ── Export register (PROJECT_HUB_SPEC.md §3 DATI): who exported what, never the content ──

export type ProjectDataExportFormatDto = "json" | "csv" | "zip";

export interface ProjectDataExportEntryDto {
    id: string;
    projectId: string;
    /** The account that downloaded the file. */
    userId: string;
    /** Capability id, "zip" for the whole-project package, "forms-subject" for a data-subject export. */
    capability: string;
    groupId?: string;
    /** The view exported; a data-subject export records only that it was one, never the address. */
    filter: { search?: string; from?: string; to?: string; subject?: boolean };
    format: ProjectDataExportFormatDto;
    rows: number;
    /** SHA-256 of the downloaded file, hex. */
    sha256: string;
    at: string;
}

export interface ProjectDataExportPageDto {
    items: ProjectDataExportEntryDto[];
    /** Pass as `before` to get the next (older) page; absent on the last page. */
    nextBefore?: string;
}

export const listProjectDataExportsQuerySchema = z.object({
    limit: z.coerce.number().int().min(1).max(100).default(25),
    /** Cursor: the `nextBefore` of the previous page. */
    before: z.string().max(80).optional(),
});

// ── Data-subject requests on form submissions (GDPR arts. 15–17) ──
// The address travels in the request body, never in a URL.

export const formSubjectQuerySchema = z.object({
    email: z.string().trim().toLowerCase().email().max(254),
}).strict();

export const formSubjectDeleteSchema = z.object({
    email: z.string().trim().toLowerCase().email().max(254),
    /** Must repeat the address: a typed confirmation. */
    confirm: z.string().trim().toLowerCase(),
}).strict();

export interface FormSubjectMatchesDto {
    total: number;
    items: ProjectDataRecordDto[];
}
