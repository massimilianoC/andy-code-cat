/**
 * Anonymous visit statistics of published sites (PROJECT_HUB_SPEC.md §7, A1). Only daily
 * aggregates are stored: no cookie, no identifier, no IP or hash of it, no query string.
 */

/** Increments for one site page on one UTC day, as the counter flushes them. */
export interface SiteVisitIncrement {
    ownerUserId: string;
    projectId: string;
    publishId: string;
    /** UTC day, "YYYY-MM-DD". */
    day: string;
    /** Path inside the site, without query string ("/" for the single-document sites of today). */
    path: string;
    views: number;
    uniques: number;
    /** Referring domain → views ("direct" when none or same site). */
    referrers: Record<string, number>;
    devices: { mobile: number; desktop: number };
}

export interface SiteVisitDay {
    projectId: string;
    publishId: string;
    day: string;
    path: string;
    views: number;
    uniques: number;
    referrers: Record<string, number>;
    devices: { mobile: number; desktop: number };
}

export interface SiteVisitRepository {
    /** Adds the increments to the daily documents (upsert). */
    apply(increments: SiteVisitIncrement[]): Promise<void>;
    /** Daily documents of one project of one owner, days in [fromDay, toDay]. */
    listForProject(scope: { ownerUserId: string; projectId: string }, fromDay: string, toDay: string): Promise<SiteVisitDay[]>;
}
