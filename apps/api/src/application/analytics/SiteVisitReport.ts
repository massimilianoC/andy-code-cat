import type { SiteVisitsQuery, SiteVisitsReportDto } from "@andy-code-cat/contracts";
import type { SiteVisitRepository } from "../../domain/analytics/SiteVisits";
import { MAX_REFERRERS } from "./SiteVisitCounter";

const DAY_MS = 24 * 60 * 60 * 1000;
/** A report covers at most the retention (400 days). */
const MAX_DAYS = 400;

function dayOf(date: Date): string {
    return date.toISOString().slice(0, 10);
}

function rangeError(message: string): Error {
    return Object.assign(new Error(message), { statusCode: 400, code: "SITE_VISITS_RANGE_INVALID", userMessage: message });
}

/** Owner's view of the anonymous visit statistics of a project (A1). */
export class SiteVisitReport {
    constructor(private readonly deps: { repository: Pick<SiteVisitRepository, "listForProject">; now?: () => Date }) { }

    async execute(scope: { ownerUserId: string; projectId: string }, query: SiteVisitsQuery): Promise<SiteVisitsReportDto> {
        const today = dayOf(this.deps.now?.() ?? new Date());
        const to = query.to ?? today;
        const from = query.from ?? dayOf(new Date(Date.parse(`${to}T00:00:00Z`) - 29 * DAY_MS));
        const span = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS;
        if (Number.isNaN(span) || span < 0) throw rangeError("The start day must come before the end day.");
        if (span >= MAX_DAYS) throw rangeError(`A report covers at most ${MAX_DAYS} days.`);

        const docs = await this.deps.repository.listForProject(scope, from, to);
        const byDay = new Map<string, { views: number; internalViews: number; uniques: number }>();
        const referrers = new Map<string, number>();
        const paths = new Map<string, number>();
        const totals = { views: 0, internalViews: 0, uniques: 0, ips: 0, returning: 0, mobile: 0, desktop: 0 };
        for (const doc of docs) {
            const day = byDay.get(doc.day) ?? { views: 0, internalViews: 0, uniques: 0 };
            day.views += doc.views;
            day.internalViews += doc.internalViews;
            day.uniques += doc.uniques;
            byDay.set(doc.day, day);
            totals.views += doc.views;
            totals.internalViews += doc.internalViews;
            totals.uniques += doc.uniques;
            totals.ips += doc.ips;
            totals.returning += doc.returning;
            totals.mobile += doc.devices.mobile;
            totals.desktop += doc.devices.desktop;
            paths.set(doc.path, (paths.get(doc.path) ?? 0) + doc.views);
            for (const [domain, count] of Object.entries(doc.referrers)) referrers.set(domain, (referrers.get(domain) ?? 0) + count);
        }

        const days: SiteVisitsReportDto["days"] = [];
        for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += DAY_MS) {
            const day = dayOf(new Date(t));
            days.push({ day, ...(byDay.get(day) ?? { views: 0, internalViews: 0, uniques: 0 }) });
        }
        const top = (map: Map<string, number>, limit: number) => [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit);
        return {
            from,
            to,
            totals,
            days,
            referrers: top(referrers, MAX_REFERRERS).map(([domain, views]) => ({ domain, views })),
            paths: top(paths, 20).map(([path, views]) => ({ path, views })),
        };
    }
}
