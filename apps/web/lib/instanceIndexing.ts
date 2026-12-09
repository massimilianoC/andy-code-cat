import type { PlatformIndexingDto } from "@andy-code-cat/contracts";
import { getApiInternalUrl } from "./api/apiBase";

/**
 * Whether this installation may be indexed (PlatformConfig.seo.indexing, SEO_PUBLISHED_SITES.md),
 * as the web SERVER knows it: read from the API's public `GET /v1/platform/indexing` at the internal
 * address and kept for a minute, so a superadmin's change reaches the app's pages within that time.
 *
 * - `true` / `false`: the setting (the last value read when a later read fails).
 * - `null`: never read (the API was unreachable since the web server started). Callers decide:
 *   robots.txt answers 503 (crawlers then hold off), pages get no header.
 */
export const INSTANCE_INDEXING_TTL_MS = 60_000;
const READ_TIMEOUT_MS = 1_500;
const RETRY_AFTER_FAILURE_MS = 10_000;

let known: { indexing: boolean; readAt: number } | null = null;
let failedAt: number | null = null;
let pending: Promise<boolean | null> | null = null;

async function readFromApi(): Promise<boolean | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), READ_TIMEOUT_MS);
    try {
        const response = await fetch(`${getApiInternalUrl()}/v1/platform/indexing`, {
            headers: { accept: "application/json" },
            cache: "no-store",
            signal: controller.signal,
        });
        if (!response.ok) throw new Error(`status ${response.status}`);
        const body = (await response.json()) as Partial<PlatformIndexingDto>;
        if (typeof body.indexing !== "boolean") throw new Error("no indexing in the answer");
        known = { indexing: body.indexing, readAt: Date.now() };
        failedAt = null;
        return body.indexing;
    } catch (error) {
        failedAt = Date.now();
        // Never silent: the app keeps the last value it knew (or none) and says so.
        console.warn("[instance-indexing] could not read /v1/platform/indexing; keeping the last known value", {
            known: known?.indexing ?? null,
            error: error instanceof Error ? error.message : "unknown",
        });
        return known?.indexing ?? null;
    } finally {
        clearTimeout(timer);
    }
}

export async function readInstanceIndexing(): Promise<boolean | null> {
    if (known && Date.now() - known.readAt < INSTANCE_INDEXING_TTL_MS) return known.indexing;
    // After a failed read, wait before the next one: a page never waits on an API that is down.
    if (failedAt !== null && Date.now() - failedAt < RETRY_AFTER_FAILURE_MS) return known?.indexing ?? null;
    pending ??= readFromApi().finally(() => { pending = null; });
    return pending;
}

/** The app origin's robots.txt: nothing allowed on an instance that is never indexed. */
export function appRobotsTxt(indexing: boolean): string {
    return indexing ? "User-agent: *\nAllow: /\n" : "User-agent: *\nDisallow: /\n";
}

/** The header every app page carries on an instance that is never indexed. */
export const APP_NOINDEX_HEADER = "noindex, nofollow";

/** Tests only: forget the value read. */
export function resetInstanceIndexingForTests(): void {
    known = null;
    failedAt = null;
    pending = null;
}
