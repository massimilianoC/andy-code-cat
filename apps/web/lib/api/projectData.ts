/**
 * Owner's project data panel (docs/specs/PROJECT_DATA_PANEL.md): every record a platform
 * capability stored for a project. Every call carries x-project-id; the API also requires the
 * path to name the same project.
 */
import type { FormSubjectMatchesDto, ProjectDataExportPageDto, ProjectDataRecordPageDto, ProjectDataSummaryDto, SiteVisitsReportDto, SiteEventsReportDto } from "@andy-code-cat/contracts";
import { ApiError, call, getValidAccessToken, refreshAccessToken } from "./call";

export type ProjectDataExportFormat = "json" | "csv";

/** The owner's current view: group, plain-text search, date range (ISO instants with offset). */
export interface ProjectDataView {
    groupId?: string;
    search?: string;
    from?: string;
    to?: string;
}

const headers = (token: string, projectId: string) => ({ Authorization: `Bearer ${token}`, "x-project-id": projectId });
const basePath = (projectId: string) => `/v1/projects/${encodeURIComponent(projectId)}/data`;
const capabilityPath = (projectId: string, capabilityId: string) => `${basePath(projectId)}/${encodeURIComponent(capabilityId)}`;

function queryString(params: Record<string, string | number | undefined>): string {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== "") search.set(key, String(value));
    }
    const text = search.toString();
    return text ? `?${text}` : "";
}

export function getProjectDataSummary(token: string, projectId: string) {
    return call<ProjectDataSummaryDto>("GET", basePath(projectId), undefined, headers(token, projectId));
}

export function listProjectDataRecords(
    token: string,
    projectId: string,
    capabilityId: string,
    query: ProjectDataView & { page?: number; limit?: number } = {},
) {
    return call<ProjectDataRecordPageDto>(
        "GET",
        `${capabilityPath(projectId, capabilityId)}/records${queryString({ ...query })}`,
        undefined,
        headers(token, projectId),
    );
}

export function deleteProjectDataRecord(token: string, projectId: string, capabilityId: string, recordId: string) {
    return call<void>(
        "DELETE",
        `${capabilityPath(projectId, capabilityId)}/records/${encodeURIComponent(recordId)}`,
        undefined,
        headers(token, projectId),
    );
}

/** `confirm` must be the capability id, typed by the owner. */
export function clearProjectData(token: string, projectId: string, capabilityId: string, input: { groupId?: string; confirm: string }) {
    return call<{ removed: number }>(
        "POST",
        `${capabilityPath(projectId, capabilityId)}/clear`,
        input.groupId ? { groupId: input.groupId, confirm: input.confirm } : { confirm: input.confirm },
        headers(token, projectId),
    );
}

function getApiBaseUrl(): string {
    return (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000").replace(/\/$/, "");
}

function fallbackFilename(capabilityId: string, groupId: string | undefined, format: ProjectDataExportFormat): string {
    const safe = (text: string) => text.replace(/[^A-Za-z0-9._-]+/g, "_");
    const day = new Date().toISOString().slice(0, 10);
    return ["project-data", safe(capabilityId), ...(groupId ? [safe(groupId)] : []), day].join("-") + `.${format}`;
}

function filenameFrom(disposition: string | null): string | null {
    const match = disposition?.match(/filename="([A-Za-z0-9._-]+)"/);
    return match ? match[1] : null;
}

/**
 * Downloads an export through an authenticated fetch (a plain link cannot carry the bearer token)
 * and hands the browser a Blob to save.
 */
export async function downloadProjectDataExport(
    projectId: string,
    capabilityId: string,
    options: ProjectDataView & { format: ProjectDataExportFormat; separator?: "comma" | "semicolon" },
): Promise<void> {
    const url = `${getApiBaseUrl()}${capabilityPath(projectId, capabilityId)}/export${queryString({
        format: options.format,
        groupId: options.groupId,
        search: options.search,
        from: options.from,
        to: options.to,
        separator: options.format === "csv" ? options.separator : undefined,
    })}`;
    await downloadFile(url, projectId, { method: "GET" }, fallbackFilename(capabilityId, options.groupId, options.format));
}

/** The export register of the project, newest first (PROJECT_HUB_SPEC.md §3 DATI). */
export function listProjectDataExports(token: string, projectId: string, query: { limit?: number; before?: string } = {}) {
    return call<ProjectDataExportPageDto>(
        "GET",
        `/v1/projects/${encodeURIComponent(projectId)}/data-exports${queryString(query)}`,
        undefined,
        headers(token, projectId),
    );
}

// ── Data-subject requests (GDPR arts. 15–17): the address goes in a POST body, never in a URL.
const subjectPath = (projectId: string) => `/v1/projects/${encodeURIComponent(projectId)}/data-subject/forms`;

export function findFormSubject(token: string, projectId: string, email: string) {
    return call<FormSubjectMatchesDto>("POST", `${subjectPath(projectId)}/find`, { email }, headers(token, projectId));
}

export function eraseFormSubject(token: string, projectId: string, email: string, confirm: string) {
    return call<{ removed: number }>("POST", `${subjectPath(projectId)}/erase`, { email, confirm }, headers(token, projectId));
}

export async function downloadFormSubjectExport(projectId: string, email: string): Promise<void> {
    await downloadFile(
        `${getApiBaseUrl()}${subjectPath(projectId)}/export`,
        projectId,
        { method: "POST", body: JSON.stringify({ email }), contentType: "application/json" },
        "form-submissions-data-subject.json",
    );
}

async function downloadFile(
    url: string,
    projectId: string,
    request: { method: "GET" | "POST"; body?: string; contentType?: string },
    fallback: string,
): Promise<void> {
    const fetchExport = (accessToken: string) => fetch(url, {
        method: request.method,
        headers: { ...headers(accessToken, projectId), ...(request.contentType ? { "Content-Type": request.contentType } : {}) },
        ...(request.body ? { body: request.body } : {}),
        cache: "no-store",
    });

    let res = await fetchExport(await getValidAccessToken());
    if (res.status === 401) {
        res = await fetchExport(await refreshAccessToken());
    }
    if (!res.ok) {
        throw new ApiError(res.status, await res.text().catch(() => ""));
    }

    const blob = await res.blob();
    const filename = filenameFrom(res.headers.get("content-disposition")) ?? fallback;
    const objectUrl = URL.createObjectURL(blob);
    try {
        const link = document.createElement("a");
        link.href = objectUrl;
        link.download = filename;
        link.rel = "noopener";
        document.body.appendChild(link);
        link.click();
        link.remove();
    } finally {
        // Give the browser a moment to start the download before the URL is released.
        setTimeout(() => URL.revokeObjectURL(objectUrl), 1_000);
    }
}

/** Anonymous visit statistics of the project's published site (A1), UTC days inclusive. */
export function getSiteVisits(token: string, projectId: string, range: { from?: string; to?: string } = {}) {
    return call<SiteVisitsReportDto>(
        "GET",
        `/v1/projects/${encodeURIComponent(projectId)}/analytics/visits${queryString({ ...range })}`,
        undefined,
        headers(token, projectId),
    );
}

/** Runtime statistics of the published site (pages, forms, refusals, errors), UTC days inclusive. */
export function getSiteEvents(token: string, projectId: string, range: { from?: string; to?: string } = {}) {
    return call<SiteEventsReportDto>(
        "GET",
        `/v1/projects/${encodeURIComponent(projectId)}/analytics/events${queryString({ ...range })}`,
        undefined,
        headers(token, projectId),
    );
}
