/**
 * Runtime statistics of published sites (A1b/A2): what the page reports through the analytics
 * runtime module, as daily totals only — no visitor, no address, no form value.
 */

export interface SiteErrorTotal {
    message: string;
    file: string;
    line: number;
    count: number;
}

/** Increments for one site on one UTC day, as the counter flushes them. */
export interface SiteEventIncrement {
    ownerUserId: string;
    projectId: string;
    publishId: string;
    day: string;
    /** Page id (multi-page sites) → external views. */
    pages: Record<string, number>;
    forms: { stored: number; failed: number };
    /** "capability.code" → count. */
    refused: Record<string, number>;
    /** Stable key of message+file+line → the error and how often it happened (owner's views included). */
    errors: Record<string, SiteErrorTotal>;
}

export interface SiteEventDay extends Omit<SiteEventIncrement, "ownerUserId"> {}

export interface SiteEventRepository {
    apply(increments: SiteEventIncrement[]): Promise<void>;
    listForProject(scope: { ownerUserId: string; projectId: string }, fromDay: string, toDay: string): Promise<SiteEventDay[]>;
}
