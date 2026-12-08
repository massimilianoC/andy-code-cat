/**
 * Static fetch of a web reference page with a pinned IP (docs/specs/WEB_REFERENCE_MODULE.md §3).
 *
 * Why the `undici` package and not global fetch: global fetch (Node's bundled undici) exposes neither
 * a per-request Agent with `connect.lookup` nor `maxHeaderSize`/`maxResponseSize` without importing
 * internals. The package gives the public Agent API; it was already in the tree (cheerio depends on it),
 * so it is now a direct dependency of apps/api at the same major version.
 *
 * Each hop: guard check → an Agent whose `connect.lookup` returns ONLY the validated address (the
 * name is never resolved again, so DNS rebinding cannot swap the target; TLS SNI and Host stay the
 * original host name) → one GET without automatic redirects. Redirects are followed by hand, at most
 * WEB_REFERENCE_LIMITS.maxRedirects, each new location checked by the guard before any connection.
 */
import type { LookupFunction } from "node:net";
import { Agent, request } from "undici";
import type { GuardVerdict, UrlGuard } from "../../domain/webReference/urlGuard";
import {
    STYLE_READER_USER_AGENT,
    WEB_REFERENCE_LIMITS,
    WebFetchError,
    clampNavigationTimeout,
    type StaticFetchOptions,
    type StaticPageFetcher,
    type StaticPageResponse,
} from "../../domain/webReference/WebReference";

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const PAGE_CONTENT_TYPES = new Set(["text/html", "application/xhtml+xml"]);
const STYLESHEET_CONTENT_TYPES = new Set(["text/css"]);

type Kind = "page" | "stylesheet";

interface KindRules {
    kind: Kind;
    contentTypes: Set<string>;
    accept: string;
    maxBytes: number;
}

function rulesFor(kind: Kind, maxBytes: number | undefined): KindRules {
    if (kind === "stylesheet") {
        const cap = Math.max(1, Math.min(maxBytes ?? WEB_REFERENCE_LIMITS.maxStylesheetBytes, WEB_REFERENCE_LIMITS.maxStylesheetBytes));
        return { kind, contentTypes: STYLESHEET_CONTENT_TYPES, accept: "text/css,*/*;q=0.1", maxBytes: cap };
    }
    return { kind, contentTypes: PAGE_CONTENT_TYPES, accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1", maxBytes: WEB_REFERENCE_LIMITS.maxBodyBytes };
}
/** For an error status the body is only read for wall detection. */
const ERROR_BODY_BYTES = 256 * 1024;

/** A lookup that ignores the name it is asked for and answers with the validated address. */
export function pinnedLookup(address: string, family: 4 | 6): LookupFunction {
    const lookup = (_hostname: string, options: { all?: boolean } | undefined, callback: (...args: unknown[]) => void) => {
        if (options && options.all) callback(null, [{ address, family }]);
        else callback(null, address, family);
    };
    return lookup as unknown as LookupFunction;
}

interface Hop {
    status: number;
    headers: Record<string, string>;
    contentType: string;
    location: string | null;
    html: string;
    bytes: number;
}

function flattenHeaders(raw: Record<string, string | string[] | undefined>): Record<string, string> {
    const headers: Record<string, string> = {};
    for (const [name, value] of Object.entries(raw)) {
        if (value !== undefined) headers[name.toLowerCase()] = Array.isArray(value) ? value.join(", ") : value;
    }
    return headers;
}

function decode(body: Buffer, contentTypeHeader: string): string {
    const charset = /charset=["']?([\w-]+)/i.exec(contentTypeHeader)?.[1] ?? "utf-8";
    try {
        return new TextDecoder(charset).decode(body);
    } catch {
        return new TextDecoder("utf-8").decode(body);
    }
}

export class UndiciStaticPageFetcher implements StaticPageFetcher {
    constructor(
        private readonly guard: UrlGuard,
        private readonly timeoutMs: number = WEB_REFERENCE_LIMITS.navigationTimeoutMs,
    ) { }

    async fetch(url: string, options: StaticFetchOptions = {}): Promise<StaticPageResponse> {
        const rules = rulesFor(options.as ?? "page", options.maxBytes);
        const timeoutMs = clampNavigationTimeout(this.timeoutMs);
        const deadline = AbortSignal.timeout(timeoutMs);
        const signal = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline;
        const redirects: string[] = [];
        let current = url;

        for (let hop = 0; ; hop++) {
            const verdict = await this.guard.check(current);
            if (!verdict.ok) {
                const where = hop === 0 ? "" : `redirect to ${current} refused: `;
                throw new WebFetchError(verdict.code === "dns_failed" ? "dns_failed" : "refused", `${where}${verdict.reason}`);
            }

            let response: Hop;
            try {
                response = await this.requestOnce(verdict, signal, timeoutMs, rules);
            } catch (error) {
                throw this.toFetchError(error, options.signal, deadline);
            }

            if (REDIRECT_STATUSES.has(response.status) && response.location) {
                if (hop >= WEB_REFERENCE_LIMITS.maxRedirects) {
                    throw new WebFetchError("too_many_redirects", `more than ${WEB_REFERENCE_LIMITS.maxRedirects} redirects`);
                }
                current = new URL(response.location, verdict.url).toString();
                redirects.push(current);
                continue;
            }

            if (response.status < 400 && !rules.contentTypes.has(response.contentType)) {
                throw new WebFetchError("content_type", `not a ${rules.kind === "page" ? "web page" : "stylesheet"} (${response.contentType || "no content type"})`);
            }
            return {
                requestedUrl: url,
                finalUrl: verdict.url,
                redirects,
                status: response.status,
                contentType: response.contentType,
                headers: response.headers,
                html: response.html,
                bytes: response.bytes,
            };
        }
    }

    private async requestOnce(verdict: Extract<GuardVerdict, { ok: true }>, signal: AbortSignal, timeoutMs: number, rules: KindRules): Promise<Hop> {
        const maxBody = rules.maxBytes;
        const agent = new Agent({
            connect: { lookup: pinnedLookup(verdict.address, verdict.family), timeout: timeoutMs },
            headersTimeout: timeoutMs,
            bodyTimeout: timeoutMs,
            maxHeaderSize: WEB_REFERENCE_LIMITS.maxHeaderBytes,
            maxResponseSize: maxBody,
        });
        try {
            const res = await request(verdict.url, {
                dispatcher: agent,
                method: "GET",
                signal,
                headers: {
                    "user-agent": STYLE_READER_USER_AGENT,
                    accept: rules.accept,
                    // No compression: the byte limit counts what is really transferred.
                    "accept-encoding": "identity",
                },
            });
            const headers = flattenHeaders(res.headers as Record<string, string | string[] | undefined>);
            const contentTypeHeader = headers["content-type"] ?? "";
            const contentType = contentTypeHeader.split(";")[0]!.trim().toLowerCase();
            const location = REDIRECT_STATUSES.has(res.statusCode) ? headers["location"] ?? null : null;

            // Redirects and bodies of another type are not read; an error body only for a page (walls).
            const isPage = res.statusCode < 300 && rules.contentTypes.has(contentType);
            const isError = res.statusCode >= 400 && rules.kind === "page";
            if (!isPage && !isError) {
                await res.body.dump();
                return { status: res.statusCode, headers, contentType, location, html: "", bytes: 0 };
            }

            const cap = isPage ? maxBody : ERROR_BODY_BYTES;
            const declared = Number(headers["content-length"]);
            if (isPage && Number.isFinite(declared) && declared > cap) {
                res.body.destroy();
                throw new WebFetchError("too_large", `${rules.kind} larger than ${cap} bytes (content-length ${declared})`);
            }
            const chunks: Buffer[] = [];
            let bytes = 0;
            for await (const chunk of res.body) {
                const buffer = chunk as Buffer;
                bytes += buffer.length;
                if (bytes > cap) {
                    res.body.destroy();
                    if (isPage) throw new WebFetchError("too_large", `${rules.kind} larger than ${cap} bytes`);
                    break;
                }
                chunks.push(buffer);
            }
            return { status: res.statusCode, headers, contentType, location, html: decode(Buffer.concat(chunks), contentTypeHeader), bytes };
        } finally {
            await agent.destroy().catch(() => undefined);
        }
    }

    private toFetchError(error: unknown, callerSignal: AbortSignal | undefined, deadline: AbortSignal): WebFetchError {
        if (error instanceof WebFetchError) return error;
        if (callerSignal?.aborted) return new WebFetchError("aborted", "aborted by the caller");
        if (deadline.aborted) return new WebFetchError("timeout", "the page did not answer in time");
        const code = (error as { code?: string })?.code ?? "";
        const message = error instanceof Error ? error.message : String(error);
        if (code === "UND_ERR_HEADERS_OVERFLOW" || code === "UND_ERR_RES_EXCEEDED_MAX_SIZE") return new WebFetchError("too_large", message);
        if (/TIMEOUT/.test(code)) return new WebFetchError("timeout", message);
        return new WebFetchError("network", `${code ? `${code}: ` : ""}${message}`);
    }
}
