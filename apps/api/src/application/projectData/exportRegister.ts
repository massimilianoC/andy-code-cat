import { createHash } from "crypto";
import type { ProjectDataExportEntryDto, ProjectDataExportPageDto } from "@andy-code-cat/contracts";
import type { ProjectDataScope } from "../../domain/projectData/ProjectDataCapability";
import type {
    ExportLogCursor,
    NewProjectDataExportEntry,
    ProjectDataExportEntry,
    ProjectDataExportLogRepository,
} from "../../domain/projectData/ProjectDataExportLog";

export function sha256Hex(body: string | Buffer): string {
    return createHash("sha256").update(body).digest("hex");
}

export function toExportEntryDto(entry: ProjectDataExportEntry): ProjectDataExportEntryDto {
    return {
        id: entry.id,
        projectId: entry.projectId,
        userId: entry.userId,
        capability: entry.capability,
        ...(entry.groupId ? { groupId: entry.groupId } : {}),
        filter: {
            ...(entry.filter.search ? { search: entry.filter.search } : {}),
            ...(entry.filter.from ? { from: entry.filter.from.toISOString() } : {}),
            ...(entry.filter.to ? { to: entry.filter.to.toISOString() } : {}),
            ...(entry.filter.subject ? { subject: true } : {}),
        },
        format: entry.format,
        rows: entry.rows,
        sha256: entry.sha256,
        at: entry.at.toISOString(),
    };
}

/** Cursor text: "<ISO time>_<id>". Anything else is ignored (first page). */
export function decodeExportCursor(text: string | undefined): ExportLogCursor | undefined {
    if (!text) return undefined;
    const index = text.indexOf("_");
    if (index <= 0) return undefined;
    const at = new Date(text.slice(0, index));
    const id = text.slice(index + 1);
    if (Number.isNaN(at.getTime()) || !/^[A-Za-z0-9-]{1,64}$/.test(id)) return undefined;
    return { at, id };
}

export function encodeExportCursor(entry: ProjectDataExportEntry): string {
    return `${entry.at.toISOString()}_${entry.id}`;
}

function page(entries: ProjectDataExportEntry[], limit: number): ProjectDataExportPageDto {
    const items = entries.slice(0, limit);
    const last = items[items.length - 1];
    return {
        items: items.map(toExportEntryDto),
        ...(entries.length > limit && last ? { nextBefore: encodeExportCursor(last) } : {}),
    };
}

/**
 * The export register (PROJECT_HUB_SPEC.md §3 DATI): every download of project data writes one
 * entry before the file is handed over. A register that cannot be written refuses the export:
 * accountability for personal data is not optional.
 */
export class ProjectDataExportRegister {
    constructor(private readonly repository: ProjectDataExportLogRepository) { }

    record(entry: NewProjectDataExportEntry): Promise<ProjectDataExportEntry> {
        return this.repository.record(entry);
    }

    async listForProject(scope: ProjectDataScope, query: { limit: number; before?: string }): Promise<ProjectDataExportPageDto> {
        const entries = await this.repository.listForProject(scope, { limit: query.limit + 1, before: decodeExportCursor(query.before) });
        return page(entries, query.limit);
    }

    async listAll(query: { limit: number; before?: string; projectId?: string }): Promise<ProjectDataExportPageDto> {
        const entries = await this.repository.listAll({ limit: query.limit + 1, before: decodeExportCursor(query.before), projectId: query.projectId });
        return page(entries, query.limit);
    }
}
