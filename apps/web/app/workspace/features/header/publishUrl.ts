import type { SiteDeploymentDto } from "@/lib/api";
import { getApiBaseUrl } from "@/lib/api/apiBase";

function ensureTrailingSlash(path: string): string {
    return path.endsWith("/") ? path : `${path}/`;
}

function isLoopbackHostname(hostname: string): boolean {
    return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
}

/**
 * Turns a site address from the API (`publicUrl` — see resolvePublicSiteUrl in the API) into the
 * link a browser can open. Absolute addresses (subdomain mode) are used as they are; relative ones
 * (`/slug/`, `/p/id/` — path mode) are resolved against the API origin, which serves both.
 */
export function resolvePublicSiteAddress(
    address: string,
    options?: { apiBaseUrl?: string; browserUrl?: string },
): string {
    if (/^https?:\/\//i.test(address)) return address;

    const path = ensureTrailingSlash(address);
    const apiBaseUrl = options?.apiBaseUrl ?? getApiBaseUrl();
    // Same-origin API on the server: the path stays origin-relative and the browser resolves it.
    if (!apiBaseUrl) return path;
    const browserUrl = options?.browserUrl ?? (typeof window !== "undefined" ? window.location.href : undefined);

    try {
        const apiUrl = new URL(apiBaseUrl);
        if (isLoopbackHostname(apiUrl.hostname) && browserUrl) {
            const browser = new URL(browserUrl);
            // Both compose stacks expose nginx on the browser host's default HTTP(S) port.
            // Dropping direct web/API ports keeps /p and /p/media on one CSP-safe origin.
            return new URL(path, `${browser.protocol}//${browser.hostname}`).toString();
        }
        return new URL(path, apiUrl).toString();
    } catch {
        return path;
    }
}

export function resolvePublicDeploymentUrl(
    deployment: SiteDeploymentDto,
    options?: { apiBaseUrl?: string; browserUrl?: string },
): string {
    return resolvePublicSiteAddress(deployment.publicUrl, options);
}

/**
 * A link the OWNER follows from the app to their own site: marked `from=andy`, so the site's
 * statistics count the visit as internal (PROJECT_HUB_SPEC.md §7). Only for "open" links — an
 * address the owner copies to share stays unmarked.
 */
export function ownerSiteLink(address: string): string {
    const resolved = resolvePublicSiteAddress(address);
    const hashAt = resolved.indexOf("#");
    const base = hashAt >= 0 ? resolved.slice(0, hashAt) : resolved;
    const hash = hashAt >= 0 ? resolved.slice(hashAt) : "";
    if (/[?&]from=andy(?:&|$)/.test(base)) return resolved;
    return `${base}${base.includes("?") ? "&" : "?"}from=andy${hash}`;
}
