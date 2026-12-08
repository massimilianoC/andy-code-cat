/**
 * ReadWebReference — reads up to four public web pages as style references
 * (docs/specs/WEB_REFERENCE_MODULE.md, STYLE_FROM_URL.md §3 and §8).
 *
 * One reusable module: a background-run step, an awaited HTTP request and a test all call
 * `execute`. No DB writes and no LLM call: the result is measured data (tokens, outline, meta,
 * screenshots in memory) that `renderWebReferenceContext` turns into context + directives.
 *
 * Per URL: guard → static fetch (pinned IP, detects walls cheaply) → browser capture → tokens.
 * URLs are processed one after the other (one browser at a time), with at least
 * `perHostIntervalMs` between two top-level requests to the same host.
 *
 * Progress and cancellation: `onProgress` is called once per URL as soon as its result is final. When
 * `signal` aborts, `execute` still resolves: finished results are kept, the URL in progress and the
 * ones not started are `failed` with reason "aborted". A caller that must stop checks `signal.aborted`.
 */
import { detectBotWall, isRefusalStatus } from "../../domain/webReference/botWall";
import { sanitizePageExtraction } from "../../domain/webReference/sanitizeExtraction";
import type { UrlGuard } from "../../domain/webReference/urlGuard";
import {
    WEB_REFERENCE_LIMITS,
    WebCaptureError,
    WebFetchError,
    type PageCapturer,
    type StaticPageFetcher,
    type StaticPageResponse,
    type WebReferenceResult,
    type WebReferenceStatus,
} from "../../domain/webReference/WebReference";
import { deriveStyleTokens, deriveToneNotes } from "./styleTokens";

export class WebReferenceInputError extends Error {
    constructor(readonly code: "NO_URLS" | "TOO_MANY_URLS", message: string) {
        super(message);
        this.name = "WebReferenceInputError";
    }
}

export interface ReadWebReferenceInput {
    urls: string[];
    signal?: AbortSignal;
    /** Called once per URL, in order, when its result is final (also for aborted ones). */
    onProgress?: (result: WebReferenceResult, index: number) => void;
}

/** Reason of a URL the caller's abort left unread: not a reading of the page (callers may retry it). */
export const ABORTED_REASON = "aborted before the page was read";

/** Reason of a page this server could not render (browser capture unavailable, e.g. as root). */
export const CAPTURE_UNAVAILABLE_REASON =
    "this server cannot render web pages yet (browser capture unavailable), so the style was not measured; ask the user for a screenshot";

export interface ReadWebReferenceDeps {
    guard: UrlGuard;
    fetcher: StaticPageFetcher;
    capturer: PageCapturer;
    /** Injected for tests. */
    now?: () => number;
    sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
        if (signal?.aborted) return reject(signal.reason);
        const timer = setTimeout(() => { signal?.removeEventListener("abort", onAbort); resolve(); }, ms);
        const onAbort = () => { clearTimeout(timer); reject(signal!.reason); };
        signal?.addEventListener("abort", onAbort, { once: true });
    });
}

function hostOf(url: string): string | null {
    try {
        return new URL(url).hostname.toLowerCase();
    } catch {
        return null;
    }
}

export class ReadWebReference {
    private readonly now: () => number;
    private readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
    /** host → time of the last top-level request, across calls of this instance. */
    private readonly lastRequestAt = new Map<string, number>();

    constructor(private readonly deps: ReadWebReferenceDeps) {
        this.now = deps.now ?? Date.now;
        this.sleep = deps.sleep ?? defaultSleep;
    }

    async execute(input: ReadWebReferenceInput): Promise<WebReferenceResult[]> {
        const urls = [...new Set(input.urls.map((url) => url.trim()).filter(Boolean))];
        if (urls.length === 0) throw new WebReferenceInputError("NO_URLS", "no URL to read");
        if (urls.length > WEB_REFERENCE_LIMITS.maxUrlsPerCall) {
            throw new WebReferenceInputError("TOO_MANY_URLS", `at most ${WEB_REFERENCE_LIMITS.maxUrlsPerCall} URLs per call (got ${urls.length})`);
        }
        const results: WebReferenceResult[] = [];
        for (const [index, url] of urls.entries()) {
            let result: WebReferenceResult;
            if (input.signal?.aborted) {
                result = this.abortedResult(url);
            } else {
                try {
                    result = await this.readOne(url, input.signal);
                } catch (error) {
                    if (!input.signal?.aborted) throw error;
                    result = this.abortedResult(url);
                }
            }
            results.push(result);
            input.onProgress?.(result, index);
        }
        return results;
    }

    /**
     * 1 request per second per host (top-level requests: the static fetch and the navigation).
     * The slot is reserved synchronously, before any await, so concurrent calls cannot share one.
     */
    private async waitTurn(host: string, signal?: AbortSignal): Promise<void> {
        const interval = WEB_REFERENCE_LIMITS.perHostIntervalMs;
        const now = this.now();
        for (const [known, at] of this.lastRequestAt) {
            if (at + interval < now) this.lastRequestAt.delete(known); // past slots no longer constrain anything
        }
        const last = this.lastRequestAt.get(host);
        const slot = last === undefined ? now : Math.max(now, last + interval);
        this.lastRequestAt.set(host, slot);
        if (slot > now) await this.sleep(slot - now, signal);
    }

    private abortedResult(url: string): WebReferenceResult {
        const result = this.emptyResult(url, this.now());
        result.reason = ABORTED_REASON;
        return result;
    }

    private emptyResult(url: string, started: number): WebReferenceResult {
        return {
            url,
            finalUrl: null,
            host: hostOf(url),
            status: "failed",
            reason: null,
            meta: null,
            tokens: null,
            outline: [],
            landmarks: [],
            tone: null,
            textSample: "",
            images: [],
            logoCandidates: [],
            screenshots: null,
            trace: { startedAt: new Date(started).toISOString(), durationMs: 0, staticFetch: null, capture: null },
        };
    }

    private async readOne(url: string, signal?: AbortSignal): Promise<WebReferenceResult> {
        const started = this.now();
        const result = this.emptyResult(url, started);
        const finish = (status: WebReferenceStatus, reason: string | null) => {
            result.status = status;
            result.reason = reason;
            result.trace.durationMs = this.now() - started;
            return result;
        };

        // 1. Guard (the fetcher and the capturer guard every hop and sub-request again).
        const verdict = await this.deps.guard.check(url);
        if (!verdict.ok) return finish(verdict.code === "dns_failed" ? "failed" : "refused", verdict.reason);
        result.host = verdict.hostname;
        result.finalUrl = verdict.url;

        // 2. Static fetch: cheap, and it detects a wall or a block before the browser starts.
        let page: StaticPageResponse;
        try {
            await this.waitTurn(verdict.hostname, signal);
            page = await this.deps.fetcher.fetch(verdict.url, { signal });
        } catch (error) {
            if (signal?.aborted) throw signal.reason;
            if (error instanceof WebFetchError) return finish(error.code === "refused" ? "refused" : "failed", error.message);
            throw error;
        }
        result.finalUrl = page.finalUrl;
        result.host = hostOf(page.finalUrl);
        result.trace.staticFetch = { status: page.status, finalUrl: page.finalUrl, contentType: page.contentType, bytes: page.bytes, redirects: page.redirects };

        const staticWall = detectBotWall({ status: page.status, headers: page.headers, html: page.html });
        if (staticWall) return finish("unreadable", `${staticWall}: the site cannot be read automatically; ask the user for a screenshot`);
        if (isRefusalStatus(page.status)) return finish("unreadable", `HTTP ${page.status}: the site refuses automated reading; ask the user for a screenshot`);
        if (page.status >= 400) return finish("failed", `HTTP ${page.status}`);

        // 3. Capture in the browser.
        let capture;
        try {
            await this.waitTurn(result.host ?? verdict.hostname, signal);
            capture = await this.deps.capturer.capture(page.finalUrl, { signal });
        } catch (error) {
            if (signal?.aborted) throw signal.reason;
            if (error instanceof WebCaptureError) {
                // Tokens are computed styles: the static HTML alone gives none. The reference is
                // unreadable on this server, and the reason keeps the capturer's own words.
                if (error.code === "unavailable") return finish("unreadable", `${CAPTURE_UNAVAILABLE_REASON} (${error.message})`);
                return finish(error.code === "refused" ? "refused" : "failed", `capture: ${error.message}`);
            }
            throw error;
        }
        result.finalUrl = capture.finalUrl;
        result.trace.capture = capture.trace;
        // The in-page result is untrusted (the page controls its JavaScript world): validated first.
        const extraction = sanitizePageExtraction(capture.extraction);

        const renderedWall = detectBotWall({
            status: capture.status,
            headers: capture.headers,
            html: extraction.htmlHead,
            visibleTextLength: extraction.visibleTextLength,
        });
        if (renderedWall) return finish("unreadable", `${renderedWall}: the site cannot be read automatically; ask the user for a screenshot`);
        if (isRefusalStatus(capture.status)) return finish("unreadable", `HTTP ${capture.status} in the browser; ask the user for a screenshot`);

        // 4. Deterministic tokens.
        result.meta = extraction.meta;
        result.tokens = deriveStyleTokens(extraction);
        result.tone = deriveToneNotes(extraction);
        result.outline = extraction.outline;
        result.landmarks = extraction.landmarks;
        result.textSample = extraction.textSample;
        result.images = extraction.images;
        result.logoCandidates = extraction.logoCandidates;
        result.screenshots = capture.screenshots;
        return finish("ready", null);
    }
}
