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
    /** The host the page was served on (a referrer from it is the site itself). */
    host?: string;
}

/** Sources that are not a referring domain. */
export const VISIT_SOURCE_DIRECT = "direct";
export const VISIT_SOURCE_SITE = "site";
export const VISIT_SOURCE_APP = "app";

function utcDay(now: Date): string {
    return now.toISOString().slice(0, 10);
}

/**
 * Where a view came from: "direct" (no or unusable referrer), "site" (the site itself),
 * "app" (an Andy app host — the owner opening their own site), else the referring domain.
 */
export function referrerDomain(referrer: string | undefined, host: string | undefined, appHosts: readonly string[] = []): string {
    if (!referrer) return VISIT_SOURCE_DIRECT;
    try {
        const url = new URL(referrer);
        if (url.protocol !== "http:" && url.protocol !== "https:") return VISIT_SOURCE_DIRECT;
        const domain = url.hostname.toLowerCase().slice(0, 100);
        if (!domain) return VISIT_SOURCE_DIRECT;
        const own = (host ?? "").split(":")[0]?.toLowerCase();
        if (domain === own) return VISIT_SOURCE_SITE;
        if (appHosts.includes(domain)) return VISIT_SOURCE_APP;
        return domain;
    } catch {
        return VISIT_SOURCE_DIRECT;
    }
}

/** Path inside a site, without query string or fragment, bounded. */
export function visitPath(path: string): string {
    const clean = (path.split(/[?#]/)[0] ?? "/").slice(0, 200);
    return clean.startsWith("/") ? clean : `/${clean}`;
}

function emptyIncrement(visit: SiteVisit, day: string, path: string): SiteVisitIncrement {
    return {
        ownerUserId: visit.ownerUserId,
        projectId: visit.projectId,
        publishId: visit.publishId,
        day,
        path,
        views: 0,
        internalViews: 0,
        uniques: 0,
        ips: 0,
        returning: 0,
        referrers: {},
        devices: { mobile: 0, desktop: 0 },
    };
}

/**
 * Counts page views of published sites in memory and flushes daily aggregates (A1).
 *
 * Everything that tells visitors apart is a sha256 keyed with a random salt that is regenerated
 * every UTC day, kept only in memory and never written:
 * - a visitor is (address, browser, site): distinct ones are the unique visitors, and a visitor
 *   seen a second time that day counts once as "returning";
 * - an address alone (per site) gives the distinct addresses;
 * - the addresses the owner used the app from that day (rememberOwnerNetwork) make a view
 *   "internal": counted in views and internalViews, never in visitors, sources or devices.
 * At the day change salt and sets are dropped, so nothing links a visit to a person afterwards.
 * A restart starts a new salt: that day's visitors may be over-counted, never linked.
 */
export class SiteVisitCounter {
    private day = "";
    private salt: Buffer = randomBytes(32);
    private visitors = new Map<string, number>();
    private addresses = new Set<string>();
    private ownerNetworks = new Map<string, Set<string>>();
    private pending = new Map<string, SiteVisitIncrement>();

    constructor(private readonly deps: {
        repository: Pick<SiteVisitRepository, "apply">;
        /** Hostnames of the Andy app: a referrer from them is the "app" source. */
        appHosts?: readonly string[];
        now?: () => Date;
    }) { }

    private rollDay(now: Date): string {
        const day = utcDay(now);
        if (day !== this.day) {
            this.day = day;
            this.salt = randomBytes(32);
            this.visitors = new Map();
            this.addresses = new Set();
            this.ownerNetworks = new Map();
        }
        return day;
    }

    private hash(text: string): string {
        return createHash("sha256").update(this.salt).update(text).digest("base64");
    }

    /** An authenticated app request: its address is the owner's own network for today. */
    rememberOwnerNetwork(ownerUserId: string, ip: string): void {
        if (!ownerUserId || !ip) return;
        this.rollDay(this.deps.now?.() ?? new Date());
        let networks = this.ownerNetworks.get(ownerUserId);
        if (!networks) {
            networks = new Set();
            this.ownerNetworks.set(ownerUserId, networks);
        }
        if (networks.size < 50) networks.add(this.hash(`|net|${ip}`));
    }

    /** Whether the address is one the owner used the app from today (their own network). */
    isOwnerNetwork(ownerUserId: string, ip: string): boolean {
        this.rollDay(this.deps.now?.() ?? new Date());
        return Boolean(ip && this.ownerNetworks.get(ownerUserId)?.has(this.hash(`|net|${ip}`)));
    }

    count(visit: SiteVisit): void {
        if (!visit.userAgent || BOT_UA.test(visit.userAgent)) return;
        const day = this.rollDay(this.deps.now?.() ?? new Date());
        const path = visitPath(visit.path);
        const key = `${visit.ownerUserId}|${visit.projectId}|${visit.publishId}|${day}|${path}`;
        const entry = this.pending.get(key) ?? emptyIncrement(visit, day, path);
        this.pending.set(key, entry);
        entry.views += 1;

        if (this.ownerNetworks.get(visit.ownerUserId)?.has(this.hash(`|net|${visit.ip}`))) {
            entry.internalViews += 1;
            return;
        }

        const visitor = this.hash(`|${visit.ip}|${visit.userAgent}|${visit.publishId}`);
        const seen = (this.visitors.get(visitor) ?? 0) + 1;
        this.visitors.set(visitor, seen);
        if (seen === 1) entry.uniques += 1;
        if (seen === 2) entry.returning += 1;
        const address = this.hash(`|ip|${visit.ip}|${visit.publishId}`);
        if (!this.addresses.has(address)) {
            this.addresses.add(address);
            entry.ips += 1;
        }
        const domain = referrerDomain(visit.referrer, visit.host, this.deps.appHosts);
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
                current.internalViews += entry.internalViews;
                current.uniques += entry.uniques;
                current.ips += entry.ips;
                current.returning += entry.returning;
                current.devices.mobile += entry.devices.mobile;
                current.devices.desktop += entry.devices.desktop;
                for (const [domain, count] of Object.entries(entry.referrers)) current.referrers[domain] = (current.referrers[domain] ?? 0) + count;
            }
            throw error;
        }
    }

    /** Visible for tests: the number of distinct visitors remembered today. */
    get rememberedVisitors(): number {
        return this.visitors.size;
    }
}
