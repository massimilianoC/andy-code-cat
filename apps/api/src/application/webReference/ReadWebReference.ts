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
    type PageExtraction,
    type StaticPageResponse,
    type StaticStylesTrace,
    type StyleTokens,
    type WebReferenceResult,
    type WebReferenceStatus,
} from "../../domain/webReference/WebReference";
import { cssImports, extractStaticStyles, fontServiceFamilies, isFontServiceUrl, parseCss, parseStaticHtml } from "./staticStyles";
import { deriveStyleTokens, deriveToneNotes } from "./styleTokens";

interface StaticReading {
    extraction: PageExtraction;
    tokens: StyleTokens;
    trace: StaticStylesTrace;
}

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

/** Reason of a page whose HTML is an empty shell built by JavaScript, when no browser could run it. */
export const JAVASCRIPT_SHELL_REASON =
    "the site is built in JavaScript (its HTML is an empty shell) and this server cannot run it, so the style was not measured; ask the user for a screenshot";

/**
 * True for a reading that says nothing about the site, only that this server could not render it: it
 * must not be reused, so the link is read again once the capture works.
 */
export function isCaptureUnavailableReason(reason: string | null | undefined): boolean {
    return Boolean(reason && (reason.startsWith(CAPTURE_UNAVAILABLE_REASON) || reason.startsWith(JAVASCRIPT_SHELL_REASON)));
}

/** Static tokens worth giving the model: a colour, a named web font, or a few design-token variables. */
export function staticTokensUsable(tokens: StyleTokens): boolean {
    const p = tokens.palette;
    const named = (family: string | undefined) => Boolean(family && family !== "custom");
    return Boolean(p.background || p.text || p.accents.length > 0)
        || tokens.typography.webFonts.length > 0
        || named(tokens.typography.heading?.family) || named(tokens.typography.body?.family)
        || tokens.cssVariables.length >= 2;
}

/**
 * Rendered tokens win; gaps are filled from the static reading (CSS variables, web fonts, a missing
 * heading or body family).
 */
export function mergeTokens(rendered: StyleTokens, staticTokens: StyleTokens | null): StyleTokens {
    const merged: StyleTokens = { ...rendered, source: "rendered" };
    if (!staticTokens) return merged;
    const typography = { ...rendered.typography };
    if (!typography.heading && staticTokens.typography.heading) typography.heading = staticTokens.typography.heading;
    if (!typography.body && staticTokens.typography.body) typography.body = staticTokens.typography.body;
    if (typography.webFonts.length === 0) typography.webFonts = staticTokens.typography.webFonts;
    merged.typography = typography;
    if (rendered.cssVariables.length === 0) merged.cssVariables = staticTokens.cssVariables;
    return merged;
}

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

        // 3. Static style reading: the HTML and the CSS it links, never executed. The base layer: it
        //    always runs, and it is the result when the browser cannot.
        const staticReading = await this.readStatic(page, signal);
        result.trace.staticStyles = staticReading.trace;
        const useStatic = (captureError: string) => {
            const { extraction, tokens } = staticReading;
            result.meta = extraction.meta;
            result.tokens = tokens;
            result.tone = deriveToneNotes(extraction);
            result.landmarks = extraction.landmarks;
            result.textSample = extraction.textSample;
            result.trace.captureError = captureError;
            return finish("ready", null);
        };

        // 4. Capture in the browser: refines the static reading when it is available.
        let capture;
        try {
            await this.waitTurn(result.host ?? verdict.hostname, signal);
            capture = await this.deps.capturer.capture(page.finalUrl, { signal });
        } catch (error) {
            if (signal?.aborted) throw signal.reason;
            if (error instanceof WebCaptureError) {
                if (staticReading.trace.usable) return useStatic(`${error.code}: ${error.message}`);
                if (error.code === "unavailable") {
                    const why = staticReading.trace.javascriptShell ? JAVASCRIPT_SHELL_REASON : CAPTURE_UNAVAILABLE_REASON;
                    return finish("unreadable", `${why} (${error.message})`);
                }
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

        // 5. Deterministic tokens: the rendered ones, with gaps filled from the static reading.
        result.meta = extraction.meta;
        result.tokens = mergeTokens(deriveStyleTokens(extraction), staticReading.trace.usable ? staticReading.tokens : null);
        result.tone = deriveToneNotes(extraction);
        result.outline = extraction.outline;
        result.landmarks = extraction.landmarks;
        result.textSample = extraction.textSample;
        result.images = extraction.images;
        result.logoCandidates = extraction.logoCandidates;
        result.screenshots = capture.screenshots;
        return finish("ready", null);
    }

    /**
     * The page's HTML and the stylesheets it links (`<link rel=stylesheet>`, then one level of
     * `@import`), each through the fetcher (guard, pinned address, redirect re-check) and the per-host
     * spacing. Caps: maxStylesheets, maxStylesheetBytes each, maxStylesheetTotalBytes together, text/css
     * only, stylesheetsTimeoutMs for all of them. Font-service CSS is not fetched (its URL names the
     * families) and no font file or script is ever downloaded. Never throws, except on the caller's abort.
     */
    private async readStatic(page: StaticPageResponse, signal?: AbortSignal): Promise<StaticReading> {
        const limits = WEB_REFERENCE_LIMITS;
        const html = parseStaticHtml(page.html, page.finalUrl);
        const budget = AbortSignal.timeout(limits.stylesheetsTimeoutMs);
        const sheetSignal = signal ? AbortSignal.any([signal, budget]) : budget;
        const stylesheets: string[] = [];
        const read: StaticStylesTrace["stylesheets"] = [];
        const skipped: StaticStylesTrace["skipped"] = [];
        const skip = (url: string, reason: string) => { if (skipped.length < 12) skipped.push({ url: url.slice(0, 300), reason: reason.slice(0, 200) }); };
        let totalBytes = 0;
        let outOfTime = false;

        // Imports of the <style> blocks are top-level too; imports of fetched sheets are one level deep.
        const queue: Array<{ url: string; depth: 0 | 1 }> = html.stylesheetUrls.map((url) => ({ url, depth: 0 as const }));
        for (const block of html.styleBlocks) {
            const root = parseCss(block);
            if (root) for (const url of cssImports(root, html.baseUrl)) queue.push({ url, depth: 0 });
        }
        const seen = new Set<string>();
        while (queue.length > 0) {
            const { url, depth } = queue.shift()!;
            if (seen.has(url)) continue;
            seen.add(url);
            if (isFontServiceUrl(url)) { html.fontLinkFamilies.push(...fontServiceFamilies(url)); continue; }
            if (outOfTime) { skip(url, "time budget for stylesheets spent"); continue; }
            if (read.length >= limits.maxStylesheets) { skip(url, `more than ${limits.maxStylesheets} stylesheets`); continue; }
            const remaining = limits.maxStylesheetTotalBytes - totalBytes;
            if (remaining <= 0) { skip(url, `stylesheets over ${limits.maxStylesheetTotalBytes} bytes together`); continue; }
            try {
                const host = hostOf(url);
                if (host) await this.waitTurn(host, sheetSignal);
                const sheet = await this.deps.fetcher.fetch(url, { signal: sheetSignal, as: "stylesheet", maxBytes: Math.min(limits.maxStylesheetBytes, remaining) });
                if (sheet.status >= 300 || sheet.contentType !== "text/css") { skip(url, `HTTP ${sheet.status} ${sheet.contentType}`.trim()); continue; }
                totalBytes += sheet.bytes;
                stylesheets.push(sheet.html);
                read.push({ url: sheet.finalUrl.slice(0, 300), bytes: sheet.bytes });
                if (depth === 0) {
                    const root = parseCss(sheet.html);
                    if (root) for (const imported of cssImports(root, sheet.finalUrl)) queue.push({ url: imported, depth: 1 });
                }
            } catch (error) {
                if (signal?.aborted) throw signal.reason;
                if (budget.aborted) { outOfTime = true; skip(url, "time budget for stylesheets spent"); continue; }
                skip(url, error instanceof WebFetchError ? `${error.code}: ${error.message}` : "could not be read");
            }
        }
        // Imports found inside an imported sheet are not followed (one level only).

        const extraction = sanitizePageExtraction(extractStaticStyles({ html, stylesheets }));
        const tokens: StyleTokens = { ...deriveStyleTokens(extraction), source: "static" };
        return {
            extraction,
            tokens,
            trace: {
                stylesheets: read,
                skipped,
                inlineStyleBytes: html.styleBlocks.reduce((sum, block) => sum + block.length, 0),
                styleAttributes: html.styleAttributes.length,
                frameworkHints: html.frameworkHints,
                javascriptShell: html.javascriptShell,
                usable: staticTokensUsable(tokens),
            },
        };
    }
}
