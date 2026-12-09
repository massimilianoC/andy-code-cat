/**
 * Superadmin view of the daily e-mail cap (PROJECT_HUB_SPEC.md §6.1), as pure functions: the state
 * of the day, the cap typed in the setting, and what the overview's "Da guardare" list needs.
 */
import { EMAIL_PRIORITIES, type EmailDailyQuotaDto } from "@andy-code-cat/contracts";

/** open: everything goes out; bulkPaused: bulk waits; criticalOnly: only critical; full: nothing until tomorrow. */
export type EmailQuotaState = "open" | "bulkPaused" | "criticalOnly" | "full";

export function emailQuotaState(quota: Pick<EmailDailyQuotaDto, "sent" | "limits">): EmailQuotaState {
    const total = quota.sent.total;
    if (total >= quota.limits.critical) return "full";
    if (total >= quota.limits.transactional) return "criticalOnly";
    if (total >= quota.limits.bulk) return "bulkPaused";
    return "open";
}

/** The cap as typed: a whole number 0–100000 (0 = the default), otherwise null. */
export function parseDailyCap(text: string): number | null {
    const trimmed = text.trim();
    if (!/^\d{1,6}$/.test(trimmed)) return null;
    const value = Number(trimmed);
    return value <= 100_000 ? value : null;
}

export interface EmailQuotaWatch {
    criticalHeld: number;
    /** Today's cap is used up. */
    full: boolean;
    /** E-mails waiting in the queue, every priority. */
    queued: number;
}

export function emailQuotaWatch(quota: EmailDailyQuotaDto): EmailQuotaWatch {
    return {
        criticalHeld: quota.criticalHeld,
        full: emailQuotaState(quota) === "full",
        queued: EMAIL_PRIORITIES.reduce((sum, priority) => sum + quota.queued[priority], 0),
    };
}
