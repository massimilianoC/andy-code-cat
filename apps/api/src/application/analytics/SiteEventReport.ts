import type { SiteEventsReportDto, SiteVisitsQuery } from "@andy-code-cat/contracts";
import type { SiteEventRepository } from "../../domain/analytics/SiteEvents";

const DAY_MS = 24 * 60 * 60 * 1000;

function dayOf(date: Date): string {
    return date.toISOString().slice(0, 10);
}

/** Owner's view of a project's runtime statistics (pages, forms, refusals, errors) over a range. */
export class SiteEventReport {
    constructor(private readonly deps: { repository: Pick<SiteEventRepository, "listForProject">; now?: () => Date }) { }

    async execute(scope: { ownerUserId: string; projectId: string }, query: SiteVisitsQuery): Promise<SiteEventsReportDto> {
        const to = query.to ?? dayOf(this.deps.now?.() ?? new Date());
        const from = query.from ?? dayOf(new Date(Date.parse(`${to}T00:00:00Z`) - 29 * DAY_MS));
        const docs = await this.deps.repository.listForProject(scope, from, to);
        const pages = new Map<string, number>();
        const refused = new Map<string, number>();
        const errors = new Map<string, { message: string; file: string; line: number; count: number; lastDay: string }>();
        const forms = { stored: 0, failed: 0 };
        for (const doc of docs) {
            for (const [page, count] of Object.entries(doc.pages)) pages.set(page, (pages.get(page) ?? 0) + count);
            for (const [code, count] of Object.entries(doc.refused)) refused.set(code, (refused.get(code) ?? 0) + count);
            forms.stored += doc.forms.stored;
            forms.failed += doc.forms.failed;
            for (const error of Object.values(doc.errors)) {
                const key = `${error.message}|${error.file}|${error.line}`;
                const current = errors.get(key);
                if (current) {
                    current.count += error.count;
                    if (doc.day > current.lastDay) current.lastDay = doc.day;
                } else {
                    errors.set(key, { ...error, lastDay: doc.day });
                }
            }
        }
        const sorted = <T extends { count: number }>(rows: T[]) => rows.sort((a, b) => b.count - a.count);
        return {
            from,
            to,
            pages: [...pages.entries()].map(([page, views]) => ({ page, views })).sort((a, b) => b.views - a.views).slice(0, 50),
            forms,
            refused: sorted([...refused.entries()].map(([code, count]) => ({ code, count }))).slice(0, 20),
            errors: sorted([...errors.values()]).slice(0, 30),
        };
    }
}
