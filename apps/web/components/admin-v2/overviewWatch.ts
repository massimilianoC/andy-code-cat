/**
 * Superadmin overview extras: the cost period (the cost ledger is the only overview source that
 * accepts a date range) and the "Da guardare" list, built only from what the existing APIs report.
 */
import type { EmailQuotaWatch } from "./emailQuota";

export type CostPeriod ="7d" | "30d" | "all";
export const COST_PERIODS: readonly CostPeriod[] = ["7d", "30d", "all"];

const DAY_MS = 24 * 60 * 60 * 1000;

/** ISO start of the period for /admin/cost/dashboard `from`, or undefined for "Sempre". */
export function costPeriodFrom(period: CostPeriod, now = Date.now()): string | undefined {
    if (period === "all") return undefined;
    const days = period === "7d" ? 7 : 30;
    return new Date(now - days * DAY_MS).toISOString();
}

/** A count read from a paged list: `more` when the page was full, so the count is a lower bound. */
export interface PagedCount {
    count: number;
    more: boolean;
}

export function pagedCount(itemsOnPage: number, hasMore: boolean): PagedCount {
    return { count: itemsOnPage, more: hasMore };
}

export interface WatchInput {
    failedEmails?: PagedCount | null;
    blockedUsers: number;
    blockedSites?: PagedCount | null;
    /** Active providers that need an API key and have none configured. */
    providersWithoutKey?: string[] | null;
    failedImages?: number | null;
    /** The daily e-mail cap today (emailQuotaWatch of GET /admin/emails/quota). */
    emailQuota?: EmailQuotaWatch | null;
}

export type WatchKey = "emailCritical" | "emails" | "emailCap" | "users" | "sites" | "keys" | "images";

export interface WatchItem {
    key: WatchKey;
    count: number;
    more: boolean;
    href?: string;
    names?: string[];
}

/** Items worth a look, most urgent first; sources that failed to load (null) are skipped. */
export function buildWatchItems(input: WatchInput): WatchItem[] {
    const items: WatchItem[] = [];
    // Critical mail (verification, codes, password reset) held by a full day comes before anything.
    if (input.emailQuota && input.emailQuota.criticalHeld > 0) {
        items.push({ key: "emailCritical", count: input.emailQuota.criticalHeld, more: false, href: "/admin/records?tab=emails" });
    }
    if (input.providersWithoutKey && input.providersWithoutKey.length > 0) {
        items.push({ key: "keys", count: input.providersWithoutKey.length, more: false, href: "/admin/models", names: [...input.providersWithoutKey].sort() });
    }
    if (input.failedEmails && input.failedEmails.count > 0) {
        items.push({ key: "emails", count: input.failedEmails.count, more: input.failedEmails.more, href: "/admin/records?tab=emails" });
    }
    if (input.emailQuota && input.emailQuota.full && input.emailQuota.queued > 0) {
        items.push({ key: "emailCap", count: input.emailQuota.queued, more: false, href: "/admin/records?tab=emails" });
    }
    if (input.blockedUsers > 0) {
        items.push({ key: "users", count: input.blockedUsers, more: false, href: "/admin/users?blocked=true" });
    }
    if (input.blockedSites && input.blockedSites.count > 0) {
        items.push({ key: "sites", count: input.blockedSites.count, more: input.blockedSites.more, href: "/admin/projects" });
    }
    if (input.failedImages && input.failedImages > 0) {
        items.push({ key: "images", count: input.failedImages, more: false });
    }
    return items;
}
