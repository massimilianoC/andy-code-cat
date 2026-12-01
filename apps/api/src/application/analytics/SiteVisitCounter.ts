import { createHash, randomBytes } from "crypto";
import type { SiteVisitIncrement, SiteVisitRepository } from "../../domain/analytics/SiteVisits";

/** Agents that are not people: crawlers, link previews, monitors, scripts. */
const BOT_UA = /bot|crawl|spider|slurp|facebookexternalhit|embedly|preview|monitor|uptime|kuma|pingdom|lighthouse|headless|phantom|curl|wget|python-requests|httpclient|okhttp|go-http-client|java\//i;
const MOBILE_UA = /mobi|android|iphone|ipad|ipod/i;
/** Referring domains kept per site page and day; the rest count as "other". */
export const MAX_REFERRERS = 20;

export interface SiteVisit {
    ownerUserId: string;
    projectId: string;
    publishId: string;
    path: string;
    ip: string;
    userAgent: string;
    /** The Referer header, if any. */
    referrer?: string;
    /** The host the page was served on (a referrer from it is "direct"). */
    host?: string;
}

function utcDay(now: Date): string {
    return now.toISOString().slice(0, 10);
}

/** "https://www.example.com/x?y" → "www.example.com"; same host or garbage → "direct". */
export function referrerDomain(referrer: string | undefined, host: string | undefined): string {
    if (!referrer) return "direct";
    try {
        const url = new URL(referrer);
        if (url.protocol !== "http:" && url.protocol !== "https:") return "direct";
        const domain = url.hostname.toLowerCase().slice(0, 100);
        const own = (host ?? "").split(":")[0]?.toLowerCase();
        return !domain || domain === own ? "direct" : domain;
    } catch {
        return "direct";
    }
}

/** Path inside a site, without query string or fragment, bounded. */
export function visitPath(path: string): string {
    const clean = (path.split(/[?#]/)[0] ?? "/").slice(0, 200);
    return clean.startsWith("/") ? clean : `/${clean}`;
}

/**
 * Counts page views of published sites in memory and flushes daily aggregates (A1).
 *
 * Unique visitors of a day: sha256(salt | ip | user agent | publishId) in an in-memory set, where
 * the salt is random, regenerated every UTC day and never written anywhere. At the day change the
 * set and the salt are dropped, so nothing can link a visit to a person afterwards. A restart
 * starts a new salt: the uniques of that day may be over-counted, never linked.
 */
export class SiteVisitCounter {
    private day = "";
    private salt: Buffer = randomBytes(32);
    private seen = new Set<string>();
    private pending = new Map<string, SiteVisitIncrement>();

    constructor(private readonly deps: { repository: Pick<SiteVisitRepository, "apply">; now?: () => Date }) { }

    count(visit: SiteVisit): void {
        if (!visit.userAgent || BOT_UA.test(visit.userAgent)) return;
        const now = this.deps.now?.() ?? new Date();
        const day = utcDay(now);
        if (day !== this.day) {
            this.day = day;
            this.salt = randomBytes(32);
            this.seen = new Set();
        }
        const path = visitPath(visit.path);
        const key = `${visit.ownerUserId}|${visit.projectId}|${visit.publishId}|${day}|${path}`;
        let entry = this.pending.get(key);
        if (!entry) {
            entry = {
                ownerUserId: visit.ownerUserId,
                projectId: visit.projectId,
                publishId: visit.publishId,
                day,
                path,
                views: 0,
                uniques: 0,
                referrers: {},
                devices: { mobile: 0, desktop: 0 },
            };
            this.pending.set(key, entry);
        }
        entry.views += 1;
        const visitor = createHash("sha256").update(this.salt).update(`|${visit.ip}|${visit.userAgent}|${visit.publishId}`).digest("base64");
        if (!this.seen.has(visitor)) {
            this.seen.add(visitor);
            entry.uniques += 1;
        }
        const domain = referrerDomain(visit.referrer, visit.host);
        const bucket = domain in entry.referrers || Object.keys(entry.referrers).length < MAX_REFERRERS ? domain : "other";
        entry.referrers[bucket] = (entry.referrers[bucket] ?? 0) + 1;
        if (MOBILE_UA.test(visit.userAgent)) entry.devices.mobile += 1;
        else entry.devices.desktop += 1;
    }

    /** Writes what was counted since the last flush; on failure the counts are kept for the next one. */
    async flush(): Promise<number> {
        if (this.pending.size === 0) return 0;
        const batch = [...this.pending.values()];
        this.pending = new Map();
        try {
            await this.deps.repository.apply(batch);
            return batch.length;
        } catch (error) {
            for (const entry of batch) {
                const key = `${entry.ownerUserId}|${entry.projectId}|${entry.publishId}|${entry.day}|${entry.path}`;
                const current = this.pending.get(key);
                if (!current) {
                    this.pending.set(key, entry);
                    continue;
                }
                current.views += entry.views;
                current.uniques += entry.uniques;
                current.devices.mobile += entry.devices.mobile;
                current.devices.desktop += entry.devices.desktop;
                for (const [domain, count] of Object.entries(entry.referrers)) current.referrers[domain] = (current.referrers[domain] ?? 0) + count;
            }
            throw error;
        }
    }

    /** Visible for tests: the number of distinct visitors remembered today. */
    get rememberedVisitors(): number {
        return this.seen.size;
    }
}
