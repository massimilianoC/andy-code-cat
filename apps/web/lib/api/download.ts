/**
 * Downloads a file from the API through an authenticated fetch (a plain link cannot carry the
 * bearer token) and hands the browser a Blob to save. One retry with a refreshed token on 401.
 * Used by every export button (project data, data-subject exports, cost statements).
 */
import { ApiError, getValidAccessToken, refreshAccessToken } from "./call";

export function getApiBaseUrl(): string {
    return (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000").replace(/\/$/, "");
}

function filenameFrom(disposition: string | null): string | null {
    const match = disposition?.match(/filename="([A-Za-z0-9._-]+)"/);
    return match ? match[1] : null;
}

export async function downloadAuthenticatedFile(
    url: string,
    request: { method: "GET" | "POST"; body?: string; contentType?: string; headers?: Record<string, string> },
    fallback: string,
): Promise<void> {
    const fetchFile = (accessToken: string) => fetch(url, {
        method: request.method,
        headers: {
            Authorization: `Bearer ${accessToken}`,
            ...(request.headers ?? {}),
            ...(request.contentType ? { "Content-Type": request.contentType } : {}),
        },
        ...(request.body ? { body: request.body } : {}),
        cache: "no-store",
    });

    let res = await fetchFile(await getValidAccessToken());
    if (res.status === 401) {
        res = await fetchFile(await refreshAccessToken());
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
