import type { KioskActivityDto, SiteEventsReportDto, SiteVisitsQuery } from "@andy-code-cat/contracts";
import { kioskUsageMonth, type Kiosk } from "../../domain/entities/Kiosk";
import { isTerminalStatus } from "../../domain/entities/BackgroundRun";
import type { KioskActivitySource, KioskRunSummary } from "../../domain/repositories/KioskActivitySource";
import type { KioskRepository } from "../../domain/repositories/KioskRepository";
import type { ProjectRepository } from "../../domain/repositories/ProjectRepository";
import type { SiteEventReport } from "../analytics/SiteEventReport";
import { kioskMonthStart } from "./KioskGuestCreation";

/** Runs read for the counts: far above a month of guest creations (≤ KIOSK_GUEST_MONTHLY_MAX). */
const RUNS_READ = 1000;

function outcome(runs: KioskRunSummary[]): { working: number; done: number; failed: number } {
    const counts = { working: 0, done: 0, failed: 0 };
    for (const run of runs) {
        if (!isTerminalStatus(run.status)) counts.working += 1;
        else if (run.status === "done") counts.done += 1;
        else counts.failed += 1;
    }
    return counts;
}

/**
 * The Kiosk Hub's Analytics (KIOSK_MODE.md §11): what the kiosk is doing. Plays come from the same
 * anonymous counters as a published site's pages (the kiosk page's beacon counts an opened item as
 * a "page" of the kiosk's project id, SiteEventReport); creations from the runs that carry the
 * kiosk's id and the kiosk's own queue; scores from the boards' `source.kioskId`. Owner only.
 */
export class KioskActivityReport {
    constructor(private readonly deps: {
        kiosks: Pick<KioskRepository, "findByIdForOwner">;
        projects: Pick<ProjectRepository, "listForUser">;
        events: Pick<SiteEventReport, "execute">;
        source: KioskActivitySource;
        now?: () => Date;
    }) { }

    /** Null when the id is not a kiosk of the owner. */
    async execute(ownerUserId: string, kioskId: string, query: SiteVisitsQuery): Promise<KioskActivityDto | null> {
        const kiosk = await this.deps.kiosks.findByIdForOwner(kioskId, ownerUserId);
        if (!kiosk) return null;
        const now = this.deps.now?.() ?? new Date();
        const [events, runs, scores, projects] = await Promise.all([
            this.deps.events.execute({ ownerUserId, projectId: kiosk.id }, query),
            this.deps.source.runs(ownerUserId, kiosk.id, RUNS_READ),
            this.deps.source.scoresByItem(ownerUserId, kiosk.id),
            this.deps.projects.listForUser(ownerUserId, { includeDeleted: true }),
        ]);
        const names = new Map(projects.map((project) => [project.id, project.name]));
        const title = (projectId: string) => names.get(projectId) ?? "";
        return {
            from: events.from,
            to: events.to,
            plays: playsOf(events, title),
            creations: creationsOf(kiosk, runs, now),
            leaderboard: {
                entries: scores.reduce((sum, row) => sum + row.entries, 0),
                byItem: scores.map((row) => ({ projectId: row.projectId, title: title(row.projectId), entries: row.entries })),
            },
        };
    }
}

function playsOf(events: SiteEventsReportDto, title: (projectId: string) => string): KioskActivityDto["plays"] {
    // Only item ids: anything else a page key could hold ("other" past the bucket limit) is not a game.
    return events.pages
        .filter((page) => /^[a-f0-9]{24}$/.test(page.page))
        .map((page) => ({ projectId: page.page, title: title(page.page), plays: page.views }));
}

function creationsOf(kiosk: Kiosk, runs: KioskRunSummary[], now: Date): KioskActivityDto["creations"] {
    const month = kioskUsageMonth(now);
    const monthStart = kioskMonthStart(now);
    const guest = runs.filter((run) => run.guest);
    const pending = new Set(kiosk.pendingItemIds);
    const rejected = new Set(kiosk.rejectedItemIds);
    return {
        month,
        proposalsThisMonth: kiosk.guestUsage?.month === month ? kiosk.guestUsage.proposals ?? 0 : 0,
        runsThisMonth: guest.filter((run) => run.createdAt >= monthStart).length,
        guestRuns: outcome(guest),
        ownerRuns: outcome(runs.filter((run) => !run.guest)),
        pending: kiosk.pendingItemIds.length,
        // A finished guest creation the owner did not reject and that no longer waits: approved, or
        // published at once in "Subito" mode.
        approved: guest.filter((run) => run.status === "done" && !pending.has(run.projectId) && !rejected.has(run.projectId)).length,
        rejected: guest.filter((run) => rejected.has(run.projectId)).length,
    };
}
