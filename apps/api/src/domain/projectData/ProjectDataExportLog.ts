import type { ProjectDataScope } from "./ProjectDataCapability";

/**
 * One export of project data, as the register keeps it (PROJECT_HUB_SPEC.md §3 DATI): who
 * downloaded which view, how many rows and the file's hash — never the content.
 */
export interface ProjectDataExportEntry {
    id: string;
    ownerUserId: string;
    projectId: string;
    /** The account that downloaded the file (the owner, today). */
    userId: string;
    /** Capability id, "zip" for the project package, "forms-subject" for a data-subject export. */
    capability: string;
    groupId?: string;
    /** A data-subject export records `subject: true`, never the address. */
    filter: { search?: string; from?: Date; to?: Date; subject?: boolean };
    format: "json" | "csv" | "zip";
    rows: number;
    sha256: string;
    at: Date;
}

export type NewProjectDataExportEntry = Omit<ProjectDataExportEntry, "id">;

/** Position in a newest-first list: entries strictly older than this one. */
export interface ExportLogCursor {
    at: Date;
    id: string;
}

export interface ProjectDataExportLogRepository {
    record(entry: NewProjectDataExportEntry): Promise<ProjectDataExportEntry>;
    /** The project's exports, newest first. */
    listForProject(scope: ProjectDataScope, page: { limit: number; before?: ExportLogCursor }): Promise<ProjectDataExportEntry[]>;
    /** Every export of the installation, newest first (superadmin). */
    listAll(page: { limit: number; before?: ExportLogCursor; projectId?: string }): Promise<ProjectDataExportEntry[]>;
}
