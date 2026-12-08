/**
 * Detection of bot walls and challenge pages (STYLE_FROM_URL.md §3: never bypassed).
 *
 * The same function judges the static response and the rendered page. A detected wall makes the
 * reference "unreadable": the caller asks the user for a screenshot instead. Detection is by obvious
 * markers only; a captcha widget on an otherwise normal page (a contact form) is not a wall.
 */

export interface BotWallEvidence {
    /** HTTP status of the page response (0 when unknown). */
    status: number;
    /** Response headers, lower-case names. */
    headers: Record<string, string | undefined>;
    /** The page markup (or its beginning). */
    html: string;
    /** Length of the visible text, when the page was rendered. */
    visibleTextLength?: number;
}

const MARKERS: ReadonlyArray<{ pattern: RegExp; reason: string }> = [
    { pattern: /<title>\s*just a moment\.{0,3}\s*<\/title>/i, reason: "Cloudflare challenge page" },
    { pattern: /challenges\.cloudflare\.com|\/cdn-cgi\/challenge-platform\/|cf-chl-|id="challenge-form"/i, reason: "Cloudflare challenge page" },
    { pattern: /<title>\s*attention required!?\s*\|\s*cloudflare/i, reason: "Cloudflare block page" },
    { pattern: /captcha-delivery\.com|geo\.captcha-delivery/i, reason: "DataDome challenge" },
    { pattern: /px-captcha|_pxCaptcha|perimeterx/i, reason: "PerimeterX challenge" },
    { pattern: /incapsula incident id|_Incapsula_Resource/i, reason: "Imperva/Incapsula block page" },
    { pattern: /sucuri website firewall/i, reason: "Sucuri firewall block page" },
    { pattern: /ddos-guard/i, reason: "DDoS-Guard challenge" },
    { pattern: /<title>\s*(checking your browser|verify(ing)? you are (a )?human|access denied)\b/i, reason: "access check page" },
];

/** A captcha widget only counts as a wall on an error status or an almost empty page. */
const CAPTCHA_WIDGET = /hcaptcha\.com|google\.com\/recaptcha|class="g-recaptcha"|turnstile/i;

/** The reason the page is a wall, or null. */
export function detectBotWall(evidence: BotWallEvidence): string | null {
    if ((evidence.headers["cf-mitigated"] ?? "").toLowerCase() === "challenge") return "Cloudflare challenge (cf-mitigated)";
    const html = evidence.html.slice(0, 200_000);
    const hit = MARKERS.find((marker) => marker.pattern.test(html));
    if (hit) return hit.reason;
    const almostEmpty = evidence.visibleTextLength !== undefined && evidence.visibleTextLength < 400;
    if (CAPTCHA_WIDGET.test(html) && (evidence.status >= 400 || almostEmpty)) return "captcha in place of the page";
    return null;
}

/** Statuses that mean "the site does not let us read it", as opposed to a broken page. */
export function isRefusalStatus(status: number): boolean {
    return status === 401 || status === 403 || status === 407 || status === 429 || status === 451;
}
