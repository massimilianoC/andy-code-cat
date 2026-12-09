/**
 * Where the API is — the ONE reader of `NEXT_PUBLIC_API_URL` in the web app (SSOT).
 *
 * `NEXT_PUBLIC_API_URL` is inlined into the bundle at build time, so its value decides whether an
 * image can move between instances (staging → production):
 *
 * - `same-origin` (production images): the API is on the browser's own origin — nginx routes
 *   `/v1`, `/version`, `/health` and `/p/` of the app host to the API. In the browser the base is
 *   `window.location.origin`; on the server it is "" (origin-relative), so nothing rendered on the
 *   server carries an origin the browser would not compute the same way. One image serves any host.
 * - an absolute URL (local development: `http://localhost:4000`; a split `api.` host): used as is.
 * - unset or empty: `http://localhost:4000`, the local development default.
 *
 * Server-side code that really calls the API (middleware, route handlers) never uses this: it
 * reads `getApiInternalUrl()` — the address of the API inside the deployment.
 */

/** The value of `NEXT_PUBLIC_API_URL` meaning "the browser's own origin". */
export const SAME_ORIGIN_API_URL = "same-origin";
/** Unset or empty `NEXT_PUBLIC_API_URL`: the API of a local development stack. */
export const DEFAULT_DEV_API_URL = "http://localhost:4000";
/** Unset `API_INTERNAL_URL`: "api" is the API service name in every compose stack. */
export const DEFAULT_API_INTERNAL_URL = "http://api:4000";

function withoutTrailingSlash(url: string): string {
    return url.replace(/\/+$/, "");
}

/** `NEXT_PUBLIC_API_URL` as configured (trimmed). Written literally so Next inlines it. */
export function configuredApiUrl(): string {
    return (process.env.NEXT_PUBLIC_API_URL ?? "").trim();
}

/** Whether this build calls the API on the browser's own origin. */
export function isSameOriginApi(): boolean {
    return configuredApiUrl() === SAME_ORIGIN_API_URL;
}

/**
 * The API base the browser calls, without a trailing slash. With `same-origin`: the page's origin in
 * the browser, "" on the server (an origin-relative URL, which the browser resolves itself).
 */
export function getApiBaseUrl(): string {
    const configured = configuredApiUrl();
    if (configured === SAME_ORIGIN_API_URL) {
        return typeof window !== "undefined" ? window.location.origin : "";
    }
    return withoutTrailingSlash(configured || DEFAULT_DEV_API_URL);
}

/** An API path (`/v1/...`, `/p/media/...`) as the browser calls it. */
export function apiUrl(path: string): string {
    return `${getApiBaseUrl()}${path}`;
}

/**
 * An address from the API resolved against the API base: absolute addresses as they are,
 * origin-relative ones (`/p/{publishId}/`) against the base — or left relative when the base is ""
 * (same-origin on the server), where the browser resolves them against the page.
 */
export function resolveAgainstApi(address: string, base: string = getApiBaseUrl()): string {
    if (/^https?:\/\//i.test(address)) return address;
    if (!base) return address;
    return new URL(address, base).toString();
}

/** The API as the web SERVER reaches it (middleware, route handlers): `API_INTERNAL_URL`. */
export function getApiInternalUrl(): string {
    return withoutTrailingSlash((process.env.API_INTERNAL_URL ?? "").trim() || DEFAULT_API_INTERNAL_URL);
}
