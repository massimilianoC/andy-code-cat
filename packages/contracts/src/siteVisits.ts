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
    totals: { views: number; uniques: number; mobile: number; desktop: number };
    /** One entry per day of the range, zeros included. */
    days: Array<{ day: string; views: number; uniques: number }>;
    /** Top referring domains of the range ("direct" = none or the site itself). */
    referrers: Array<{ domain: string; views: number }>;
    paths: Array<{ path: string; views: number }>;
}
