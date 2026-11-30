import { DATA_EXPORT_RESPONSIBILITY_VERSION } from "@andy-code-cat/contracts";
import { call, ApiError, getValidAccessToken, refreshAccessToken } from "./call";

export interface ExportRecordDto {
    id: string;
    projectId: string;
    status: "pending" | "processing" | "ready" | "failed" | "expired";
    sourceType: string;
    snapshotId?: string;
    filesIncluded: string[];
    downloadUrl?: string;
    fileSha256?: string;
    errorMessage?: string;
    expiresAt?: string;
    createdAt: string;
    completedAt?: string;
}

/**
 * `includeData` adds the project's data (data/, importable in MongoDB). Only call it with true after
 * the owner accepted the declaration in ExportZipDialog: the request states that acceptance.
 */
export function requestLayer1Export(token: string, projectId: string, snapshotId?: string, options: { includeData?: boolean } = {}) {
    return call<ExportRecordDto & { downloadToken?: string; downloadUrl?: string }>(
        "POST",
        `/v1/projects/${projectId}/export/layer1`,
        {
            ...(snapshotId ? { snapshotId } : {}),
            ...(options.includeData
                ? { includeData: true, dataResponsibility: { accepted: true, noticeVersion: DATA_EXPORT_RESPONSIBILITY_VERSION } }
                : {}),
        },
        { Authorization: `Bearer ${token}`, "x-project-id": projectId }
    );
}

/**
 * Download the export ZIP as a Blob using the Bearer token (no JWT-in-URL).
 * Throws ApiError(401) if the session is expired.
 */
export async function downloadExportBlob(token: string, exportId: string): Promise<Blob> {
    const baseUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
    async function download(accessToken: string) {
        return fetch(`${baseUrl}/v1/exports/${exportId}/download`, {
            headers: { Authorization: `Bearer ${accessToken}` },
        });
    }
    let res = await download(await getValidAccessToken(token));
    if (res.status === 401) {
        res = await download(await refreshAccessToken());
    }
    if (!res.ok) {
        let body: unknown = {};
        try { body = await res.json(); } catch { /* ignore */ }
        throw new ApiError(res.status, body);
    }
    return res.blob();
}

/**
 * Capture a preview snapshot as JPEG or PDF via Puppeteer server-side rendering.
 */
export async function downloadSnapshotCapture(
    token: string,
    projectId: string,
    snapshotId: string,
    format: "jpg" | "pdf"
): Promise<Blob> {
    const baseUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
    async function download(accessToken: string) {
        return fetch(`${baseUrl}/v1/projects/${projectId}/preview-snapshots/${snapshotId}/capture?format=${format}`, {
            headers: {
                Authorization: `Bearer ${accessToken}`,
                "x-project-id": projectId,
            },
        });
    }
    let res = await download(await getValidAccessToken(token));
    if (res.status === 401) {
        res = await download(await refreshAccessToken());
    }
    if (!res.ok) {
        let body: unknown = {};
        try { body = await res.json(); } catch { /* ignore */ }
        throw new ApiError(res.status, body);
    }
    return res.blob();
}
