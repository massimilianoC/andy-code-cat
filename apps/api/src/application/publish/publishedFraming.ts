/**
 * Who may frame a published page (docs/specs/KIOSK_MODE.md §3, §8): the app's own origins, so a
 * kiosk on the app can show the published version of an item, and the page's own origin, as
 * `X-Frame-Options: SAMEORIGIN` allowed before. Never `*`: any other site framing a published page
 * could overlay it (clickjacking).
 *
 * The app origins are CORS_ORIGIN's entries, the one list of the app's origins the API already
 * trusts. CORS_ORIGIN="*" (local development) names none: only same-origin framing is allowed.
 */
export function publishedFrameAncestors(corsOrigin: string | undefined): string {
    const origins = (corsOrigin ?? "")
        .split(",")
        .map((entry) => entry.trim())
        .filter((entry) => entry && entry !== "*")
        .map((entry) => {
            try {
                const url = new URL(entry);
                return url.protocol === "https:" || url.protocol === "http:" ? url.origin : null;
            } catch {
                return null;
            }
        })
        .filter((origin): origin is string => origin !== null);
    return ["'self'", ...new Set(origins)].join(" ");
}
