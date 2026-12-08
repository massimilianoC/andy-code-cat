import { z } from "zod";

/**
 * Web references in Vibe ("copia questo stile", docs/specs/STYLE_FROM_URL.md §8, phase U2).
 *
 * The links a Vibe prompt contains are read as style references before the brief. The server is
 * the authority on which links a prompt contains (`extractPromptUrls` runs there for every path);
 * the web calls the same function only to decide whether to show the "reading the site" phase.
 */

/** Links read per prompt: the web-reference module's own ceiling (WEB_REFERENCE_LIMITS.maxUrlsPerCall). */
export const WEB_REFERENCE_MAX_URLS = 4;

/** Characters that end a link pasted in prose rather than belong to it ("vedi https://a.com/.", "(https://a.com)"). */
const TRAILING_PUNCTUATION = /[.,;:!?'"»”’)\]}>]+$/;

/**
 * The canonical form of a reference link: http(s) only, no fragment, no credentials, host
 * lowercased (URL does it), default port dropped. Null when it is not such a link.
 */
export function normalizeReferenceUrl(raw: string): string | null {
    let url: URL;
    try {
        url = new URL(raw.trim());
    } catch {
        return null;
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password || !url.hostname) return null;
    url.hash = "";
    return url.href;
}

/**
 * The distinct http(s) links of a text, in order of appearance, normalised. Every link is returned:
 * callers read at most WEB_REFERENCE_MAX_URLS of them (the first ones) and may say so.
 */
export function extractPromptUrls(text: string): string[] {
    const found: string[] = [];
    for (const match of text.matchAll(/\bhttps?:\/\/[^\s<>"'`]+/gi)) {
        const normalized = normalizeReferenceUrl(match[0].replace(TRAILING_PUNCTUATION, ""));
        if (normalized && !found.includes(normalized)) found.push(normalized);
    }
    return found;
}

/**
 * The outcome of one link: `ready` (style measured), `unreadable` (bot wall, refusal, or the server
 * cannot render pages: the person is asked for a screenshot), `refused` (the address is not a public
 * web page), `failed` (not found, timeout, aborted, daily limit…). `reason` says why when not ready.
 */
export type WebReferenceStatusDto = "ready" | "unreadable" | "refused" | "failed";

export interface WebReferenceOutcomeDto {
    url: string;
    host: string | null;
    status: WebReferenceStatusDto;
    reason: string | null;
    /** The url_reference asset of the project that holds the reading. */
    assetId: string;
    /**
     * `stored`: the project already held the reading; `reused`: copied from the owner's reading of the
     * same link in the last 24 h; `read`: read now; `limited`: not read, the daily limit was reached.
     */
    source: "stored" | "reused" | "read" | "limited";
    /** What the reading found, for the card shown at once (absent when nothing is stored). */
    summary?: WebReferenceSummaryDto;
}

/**
 * The card of a reading: what was extracted, compact. Values come from the stored tokens, already
 * validated by the server's allow-lists (hex colours, font names, CSS values); render them as text.
 */
export interface WebReferenceSummaryDto {
    status: WebReferenceStatusDto;
    reason: string | null;
    /** ISO time of the reading. */
    readAt: string;
    /** `static`: from the site's declared CSS (approximate); `rendered`: measured on the page; null: no tokens. */
    tokenSource: "static" | "rendered" | null;
    theme: "light" | "dark" | null;
    palette: { background: string | null; text: string | null; accents: string[] } | null;
    fonts: { heading: string | null; body: string | null } | null;
    corners: "sharp" | "soft" | "rounded" | "pill" | "mixed" | null;
    density: "compact" | "balanced" | "airy" | "unknown" | null;
    /** A few design-token variables (≤ 4). */
    cssVariables: Array<{ name: string; value: string }>;
    /** A desktop screenshot is stored: GET …/assets/:assetId/web-reference/screenshot. */
    hasScreenshot: boolean;
}

/** POST /v1/projects/:projectId/assets/:assetId/web-reference/read — "Rileggi": a new reading now. */
export interface RereadWebReferenceResponse {
    reference: WebReferenceOutcomeDto;
}

/** POST /v1/vibecore/read-links — the interactive reading step, awaited with a bounded time. */
export const readVibeLinksSchema = z.object({
    prompt: z.string().min(1).max(12000),
    projectId: z.string().min(1).max(128),
}).strict();

export type ReadVibeLinksRequest = z.infer<typeof readVibeLinksSchema>;

export interface ReadVibeLinksResponse {
    references: WebReferenceOutcomeDto[];
    /** Links found beyond WEB_REFERENCE_MAX_URLS, not read. */
    ignoredUrls: string[];
}
