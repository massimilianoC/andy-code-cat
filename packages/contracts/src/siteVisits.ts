import { z } from "zod";

/** UTC days, inclusive. Default: the last 30 days. */
export const siteVisitsQuerySchema = z.object({
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export type SiteVisitsQuery = z.infer<typeof siteVisitsQuerySchema>;

/** Anonymous visit statistics of a project's published site (PROJECT_HUB_SPEC.md §7, A1). */
export interface SiteVisitsReportDto {
    from: string;
    to: string;
    /**
     * views: every view; internalViews: from the owner's own network (excluded from everything
     * else); uniques: external visitors (address + browser, per day); ips: distinct external
     * addresses (per day); returning: external visitors with 2+ views in a day. Day-based counts
     * are summed over the range, never matched across days.
     */
    totals: { views: number; internalViews: number; uniques: number; ips: number; returning: number; mobile: number; desktop: number };
    /** One entry per day of the range, zeros included. */
    days: Array<{ day: string; views: number; internalViews: number; uniques: number }>;
    /** Top external sources: "direct" (no referrer), "site" (the site itself), "app" (the Andy app), else a domain. */
    referrers: Array<{ domain: string; views: number }>;
    paths: Array<{ path: string; views: number }>;
}
