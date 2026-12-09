/**
 * Who may frame a published page (docs/specs/KIOSK_MODE.md §3, §8): the app's own origins, so a
 * kiosk on the app can show the published version of an item, and the page's own origin, as
 * `X-Frame-Options: SAMEORIGIN` allowed before. Never `*`: any other site framing a published page
 * could overlay it (clickjacking).
 *
 * The app origins are CORS_ORIGIN's entries, the one list of the app's origins the API already
 * trusts. CORS_ORIGIN="*" names none: only same-origin framing is allowed, except outside production,
 * where the local app (another port of localhost) may frame them, so a kiosk works in development.
 */
export function publishedFrameAncestors(corsOrigin: string | undefined, nodeEnv?: string): string {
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
    const localDev = origins.length === 0 && nodeEnv !== undefined && nodeEnv !== "production"
        ? ["http://localhost:*", "http://127.0.0.1:*"]
        : [];
    return ["'self'", ...new Set(origins), ...localDev].join(" ");
}
