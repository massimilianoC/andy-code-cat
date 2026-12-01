import {
    PROJECT_DATA_EXPORT_MAX_RECORDS,
    type ListProjectDataRecordsQuery,
    type ProjectDataCapabilitySummaryDto,
    type ProjectDataRecordDto,
    type ProjectDataRecordPageDto,
    type ProjectDataSummaryDto,
} from "@andy-code-cat/contracts";
import type { ProjectDataCapability, ProjectDataFilter, ProjectDataGroupSummary, ProjectDataRecord, ProjectDataScope } from "../../domain/projectData/ProjectDataCapability";
import { sha256Hex, type ProjectDataExportRegister } from "./exportRegister";
import type { ProjectDataRegistry } from "./ProjectDataRegistry";
import { encodeProjectDataCsv } from "./projectDataCsv";

export interface ProjectDataExportFile {
    filename: string;
    contentType: string;
    body: string;
    /** Records exported, and records the capability holds for the same group(s). */
    exported: number;
    total: number;
}

export function toProjectDataRecordDto(record: ProjectDataRecord, toRow?: (record: ProjectDataRecord) => Record<string, unknown>): ProjectDataRecordDto {
    const dto: ProjectDataRecordDto = { id: record.id, groupId: record.groupId, createdAt: record.createdAt.toISOString(), data: record.data };
    return toRow ? { ...dto, row: toRow(record) } : dto;
}

/** Declared columns of the exported group(s), first-seen order, no duplicates. */
function declaredColumns(groups: ProjectDataGroupSummary[], groupId: string | undefined): string[] {
    const keys = new Set<string>();
    for (const group of groups) {
        if (groupId !== undefined && group.id !== groupId) continue;
        for (const column of group.columns ?? []) keys.add(column.key);
    }
    return [...keys];
}

function latest(dates: (Date | undefined)[]): Date | undefined {
    return dates.reduce<Date | undefined>((acc, date) => (date && (!acc || date > acc) ? date : acc), undefined);
}

function sumRecords(groups: ProjectDataGroupSummary[]): number {
    return groups.reduce((acc, group) => acc + group.records, 0);
}

/** File-name safe: letters, digits, dot, dash and underscore only. */
function safeFilenamePart(text: string): string {
    return text.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^[._]+/, "").slice(0, 64) || "data";
}

function timestamp(now: Date): string {
    return now.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
}

function notFound(capabilityId: string): Error {
    return Object.assign(new Error(`Unknown project data capability: ${capabilityId}`), {
        statusCode: 404,
        code: "PROJECT_DATA_CAPABILITY_NOT_FOUND",
        userMessage: "This kind of project data does not exist.",
    });
}

/**
 * The owner's view over every capability in the registry (docs/specs/PROJECT_DATA_PANEL.md).
 * Every call takes the scope resolved by the sandbox; nothing here accepts a filter beyond the
 * closed set of the contract (group, page, limit, plain-text search).
 */
/** "2026-12-01T00:00:00+01:00" → Date; undefined stays undefined. */
function instant(text: string | undefined): Date | undefined {
    return text ? new Date(text) : undefined;
}

function viewOf(input: { groupId?: string; search?: string; from?: string; to?: string }): ProjectDataFilter {
    return {
        groupId: input.groupId,
        search: input.search || undefined,
        from: instant(input.from),
        to: instant(input.to),
    };
}

function hasNarrowing(filter: ProjectDataFilter): boolean {
    return Boolean(filter.search || filter.from || filter.to);
}

export class ManageProjectData {
    constructor(
        private readonly registry: ProjectDataRegistry,
        /** When given, every export is recorded before the file is returned (PROJECT_HUB_SPEC.md §3). */
        private readonly register?: Pick<ProjectDataExportRegister, "record">,
    ) { }

    private capability(capabilityId: string): ProjectDataCapability {
        const capability = this.registry.get(capabilityId);
        if (!capability) throw notFound(capabilityId);
        return capability;
    }

    async summary(scope: ProjectDataScope): Promise<ProjectDataSummaryDto> {
        const capabilities = await Promise.all(this.registry.capabilities.map(async (capability): Promise<ProjectDataCapabilitySummaryDto> => {
            const groups = await capability.groups(scope);
            const lastWriteAt = latest(groups.map((group) => group.lastWriteAt));
            return {
                id: capability.id,
                label: capability.label,
                policy: { ...capability.policy },
                records: sumRecords(groups),
                ...(lastWriteAt ? { lastWriteAt: lastWriteAt.toISOString() } : {}),
                groups: groups.map((group) => ({
                    id: group.id,
                    label: group.label,
                    records: group.records,
                    ...(group.lastWriteAt ? { lastWriteAt: group.lastWriteAt.toISOString() } : {}),
                    ...(group.columns?.length ? { columns: group.columns.map((column) => ({ ...column })) } : {}),
                })),
            };
        }));
        return { capabilities };
    }

    async list(scope: ProjectDataScope, capabilityId: string, query: ListProjectDataRecordsQuery): Promise<ProjectDataRecordPageDto> {
        const capability = this.capability(capabilityId);
        const { items, total } = await capability.list(scope, { ...viewOf(query), page: query.page, limit: query.limit });
        const toRow = capability.toRow?.bind(capability);
        return { items: items.map((item) => toProjectDataRecordDto(item, toRow)), total, page: query.page, limit: query.limit };
    }

    async deleteRecord(scope: ProjectDataScope, capabilityId: string, recordId: string): Promise<boolean> {
        return this.capability(capabilityId).deleteRecord(scope, recordId);
    }

    /** `confirm` must equal the capability id: a typed confirmation, so a stray request cannot wipe data. */
    async clear(scope: ProjectDataScope, capabilityId: string, input: { groupId?: string; confirm: string }): Promise<{ removed: number }> {
        const capability = this.capability(capabilityId);
        if (input.confirm !== capability.id) {
            throw Object.assign(new Error("Clear confirmation does not match the capability id"), {
                statusCode: 400,
                code: "PROJECT_DATA_CONFIRMATION_MISMATCH",
                userMessage: `Type "${capability.id}" to confirm.`,
            });
        }
        return { removed: await capability.clear(scope, input.groupId) };
    }

    async exportFile(
        scope: ProjectDataScope,
        capabilityId: string,
        input: { groupId?: string; search?: string; from?: string; to?: string; format: "json" | "csv"; separator?: "comma" | "semicolon" },
        now: Date = new Date(),
    ): Promise<ProjectDataExportFile> {
        const capability = this.capability(capabilityId);
        const filter = viewOf(input);
        const [records, groups, narrowed] = await Promise.all([
            capability.exportRecords(scope, filter, PROJECT_DATA_EXPORT_MAX_RECORDS),
            capability.groups(scope),
            // A search or a date range: count what the view holds, not the whole group.
            hasNarrowing(filter) ? capability.list(scope, { ...filter, page: 1, limit: 1 }) : Promise.resolve(null),
        ]);
        const total = narrowed
            ? narrowed.total
            : sumRecords(input.groupId === undefined ? groups : groups.filter((group) => group.id === input.groupId));
        const exportedRecords = records.slice(0, PROJECT_DATA_EXPORT_MAX_RECORDS);
        const filename = [
            "project-data",
            safeFilenamePart(capability.id),
            ...(input.groupId !== undefined ? [safeFilenamePart(input.groupId)] : []),
            timestamp(now),
        ].join("-") + `.${input.format}`;

        if (input.format === "csv") {
            // Flat rows (a form's fields as columns) when the capability has a nested stored shape.
            const rows = capability.toRow
                ? exportedRecords.map((record) => ({ ...record, data: capability.toRow!(record) }))
                : exportedRecords;
            const body = encodeProjectDataCsv(rows, {
                separator: input.separator === "semicolon" ? ";" : ",",
                columns: declaredColumns(groups, input.groupId),
            });
            await this.recordExport(scope, capability.id, filter, "csv", exportedRecords.length, body, now);
            return { filename, contentType: "text/csv; charset=utf-8", body, exported: exportedRecords.length, total };
        }
        const document = {
            capability: capability.id,
            label: capability.label,
            groupId: input.groupId ?? null,
            ...(hasNarrowing(filter) ? { filter: { search: filter.search ?? null, from: filter.from?.toISOString() ?? null, to: filter.to?.toISOString() ?? null } } : {}),
            exportedAt: now.toISOString(),
            total,
            truncated: total > exportedRecords.length,
            records: exportedRecords.map((record) => toProjectDataRecordDto(record)),
        };
        const body = JSON.stringify(document, null, 2);
        await this.recordExport(scope, capability.id, filter, "json", exportedRecords.length, body, now);
        return {
            filename,
            contentType: "application/json; charset=utf-8",
            body,
            exported: exportedRecords.length,
            total,
        };
    }

    private async recordExport(scope: ProjectDataScope, capabilityId: string, filter: ProjectDataFilter, format: "json" | "csv", rows: number, body: string, at: Date): Promise<void> {
        if (!this.register) return;
        await this.register.record({
            ownerUserId: scope.ownerUserId,
            projectId: scope.projectId,
            userId: scope.ownerUserId,
            capability: capabilityId,
            ...(filter.groupId !== undefined ? { groupId: filter.groupId } : {}),
            filter: {
                ...(filter.search ? { search: filter.search } : {}),
                ...(filter.from ? { from: filter.from } : {}),
                ...(filter.to ? { to: filter.to } : {}),
            },
            format,
            rows,
            sha256: sha256Hex(body),
            at,
        });
    }
}
