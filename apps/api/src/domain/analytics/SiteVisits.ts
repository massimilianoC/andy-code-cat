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
    /** Every counted view, internal ones included. */
    views: number;
    /** Views from the owner's own network (an address the owner used the app from that day). */
    internalViews: number;
    /** External visitors (address + browser), external distinct addresses, external visitors with 2+ views. */
    uniques: number;
    ips: number;
    returning: number;
    /** External views by source: "direct" (no referrer), "site" (the site itself), "app" (the Andy app), else the domain. */
    referrers: Record<string, number>;
    /** External views by device. */
    devices: { mobile: number; desktop: number };
}

export interface SiteVisitDay {
    projectId: string;
    publishId: string;
    day: string;
    path: string;
    views: number;
    /** 0 on days counted before internal views existed. */
    internalViews: number;
    uniques: number;
    ips: number;
    returning: number;
    referrers: Record<string, number>;
    devices: { mobile: number; desktop: number };
}

export interface SiteVisitRepository {
    /** Adds the increments to the daily documents (upsert). */
    apply(increments: SiteVisitIncrement[]): Promise<void>;
    /** Daily documents of one project of one owner, days in [fromDay, toDay]. */
    listForProject(scope: { ownerUserId: string; projectId: string }, fromDay: string, toDay: string): Promise<SiteVisitDay[]>;
    /** External views (internal ones excluded) of all the owner's sites, per day in [fromDay, toDay]. */
    externalViewsByDayForOwner(ownerUserId: string, fromDay: string, toDay: string): Promise<Array<{ day: string; views: number; internalViews: number }>>;
}
