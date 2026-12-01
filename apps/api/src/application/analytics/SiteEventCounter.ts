import { createHash } from "crypto";
import type { SiteEvent } from "@andy-code-cat/contracts";
import type { SiteEventIncrement, SiteEventRepository } from "../../domain/analytics/SiteEvents";

/** Distinct keys kept per site and day; beyond them counts go to "other". */
export const MAX_EVENT_PAGES = 50;
export const MAX_EVENT_ERRORS = 30;
export const MAX_EVENT_REFUSED = 20;

export interface SiteEventSource {
    ownerUserId: string;
    projectId: string;
    publishId: string;
    /** The owner's own network (SiteVisitCounter.isOwnerNetwork): kept out of pages and forms. */
    internal: boolean;
}

function utcDay(now: Date): string {
    return now.toISOString().slice(0, 10);
}

function errorKey(message: string, file: string, line: number): string {
    return createHash("sha256").update(`${message}|${file}|${line}`).digest("hex").slice(0, 16);
}

function bump(map: Record<string, number>, key: string, max: number): void {
    const bucket = key in map || Object.keys(map).length < max ? key : "other";
    map[bucket] = (map[bucket] ?? 0) + 1;
}

/** Counts runtime events of published sites in memory and flushes daily totals (A1b/A2). */
export class SiteEventCounter {
    private pending = new Map<string, SiteEventIncrement>();

    constructor(private readonly deps: { repository: Pick<SiteEventRepository, "apply">; now?: () => Date }) { }

    count(event: SiteEvent, source: SiteEventSource): void {
        const day = utcDay(this.deps.now?.() ?? new Date());
        const key = `${source.ownerUserId}|${source.projectId}|${source.publishId}|${day}`;
        let entry = this.pending.get(key);
        if (!entry) {
            entry = {
                ownerUserId: source.ownerUserId, projectId: source.projectId, publishId: source.publishId, day,
                pages: {}, forms: { stored: 0, failed: 0 }, refused: {}, errors: {},
            };
            this.pending.set(key, entry);
        }
        switch (event.t) {
            case "page":
                if (!source.internal) bump(entry.pages, event.p, MAX_EVENT_PAGES);
                break;
            case "form":
                if (!source.internal) entry.forms[event.s] += 1;
                break;
            case "refused":
                bump(entry.refused, event.c, MAX_EVENT_REFUSED);
                break;
            case "error": {
                // Errors count whoever met them: the owner testing their site is the first to.
                const file = event.f ?? "";
                const line = event.l ?? 0;
                const id = errorKey(event.m, file, line);
                const current = entry.errors[id];
                if (current) current.count += 1;
                else if (Object.keys(entry.errors).length < MAX_EVENT_ERRORS) entry.errors[id] = { message: event.m, file, line, count: 1 };
                break;
            }
        }
    }

    async flush(): Promise<number> {
        if (this.pending.size === 0) return 0;
        const batch = [...this.pending.values()];
        this.pending = new Map();
        try {
            await this.deps.repository.apply(batch);
            return batch.length;
        } catch (error) {
            for (const entry of batch) {
                const key = `${entry.ownerUserId}|${entry.projectId}|${entry.publishId}|${entry.day}`;
                if (!this.pending.has(key)) this.pending.set(key, entry);
            }
            throw error;
        }
    }
}
