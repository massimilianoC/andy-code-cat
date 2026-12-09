import type { EmailSender, NewEmailOutboxItem } from "../../domain/email/Email";
import { EmailSendError } from "../../domain/email/Email";
import type { EmailOutboxRepository } from "../../domain/repositories/EmailOutboxRepository";
import type { EmailDailySendRepository } from "../../domain/repositories/EmailDailySendRepository";
import { EMAIL_PRIORITY_RANK, emailPriorityOf } from "../../domain/email/emailPriority";
import { emailCapDay, emailDailyLimits, nextEmailCapDayStart, sendablePriorities } from "./emailDailyCap";

/** Waits before each retry; after the last one the item is given up. */
export const EMAIL_RETRY_DELAYS_MS = [60_000, 5 * 60_000, 30 * 60_000, 2 * 60 * 60_000];
const LEASE_MS = 2 * 60_000;
export const FAILED_BODY_KEEP_MS = 14 * 24 * 60 * 60_000;
const BATCH = 10;

/**
 * Drains the e-mail outbox (worker process): one message per recipient, low volume, retried with
 * backoff on temporary failures. Never throws: a failed send is recorded on its item.
 *
 * Daily cap (PROJECT_HUB_SPEC.md §6.1): before a message is handed to the transport it takes a slot
 * of the Europe/Rome day's durable counter. Only the priorities still under their limit are
 * claimed, highest first and oldest first; what does not fit stays queued for the next day. Each
 * hand-off counts, whatever the provider answers (a refused or retried message may have counted on
 * its side too).
 */
export class EmailOutboxDrainer {
    /** The last "critical held" report written to the log, so a full day logs once per change. */
    private lastHeldReport = "";

    constructor(private readonly deps: {
        outbox: Pick<EmailOutboxRepository, "claimDue" | "releaseClaim" | "countDue" | "markSent" | "markFailed" | "dropFailedBodies" | "markExpired" | "expireSecrets">;
        dailySends: Pick<EmailDailySendRepository, "get" | "reserve" | "noteCriticalHeld">;
        /** The effective daily cap, read at every tick. */
        dailyCap: () => Promise<number>;
        sender: EmailSender;
        now?: () => Date;
    }) { }

    /** Sends what is due and fits today's cap; returns how many items were handed over or given up. */
    async tick(): Promise<number> {
        const now = this.deps.now?.() ?? new Date();
        // Bodies of given-up e-mails are kept 14 days for a manual retry, then dropped.
        await this.deps.outbox.dropFailedBodies(new Date(now.getTime() - FAILED_BODY_KEEP_MS));
        // A mail whose token or code has expired is never delivered (a dead link held back by the
        // daily cap): it becomes `expired` and loses its body (SERVICE_PLANS_AND_PAYMENTS.md §2.1).
        const expired = await this.deps.outbox.expireSecrets(now);
        if (expired > 0) console.warn("[email] mails with an expired token dropped unsent", { count: expired });
        const day = emailCapDay(now);
        const cap = await this.deps.dailyCap();
        const limits = emailDailyLimits(cap);
        const sendable = sendablePriorities((await this.deps.dailySends.get(day)).total, limits);
        const lowest = sendable[sendable.length - 1];
        if (!lowest) {
            await this.reportHeldCritical(day, cap, now);
            return 0;
        }
        const items = await this.deps.outbox.claimDue(now, LEASE_MS, BATCH, EMAIL_PRIORITY_RANK[lowest]);
        let handled = 0;
        let criticalRefused = false;
        for (const item of items) {
            if (!item.message) {
                await this.deps.outbox.markFailed(item.id, { code: "NO_BODY", message: "Message body missing" }, null, now);
                handled += 1;
                continue;
            }
            if (item.secretExpiresAt && item.secretExpiresAt.getTime() <= now.getTime()) {
                await this.deps.outbox.markExpired(item.id, now);
                handled += 1;
                continue;
            }
            const priority = emailPriorityOf(item.type);
            // Another sender may have taken the last slots since the read above: the slot is the authority.
            if (!(await this.deps.dailySends.reserve(day, priority, limits[priority], now))) {
                await this.deps.outbox.releaseClaim(item.id);
                if (priority === "critical") criticalRefused = true;
                continue;
            }
            handled += 1;
            try {
                const result = await this.deps.sender.send(item.message);
                await this.deps.outbox.markSent(item.id, result.messageId, this.deps.now?.() ?? new Date());
            } catch (error) {
                const failure = error instanceof EmailSendError
                    ? error
                    : new EmailSendError("UNKNOWN", true, error instanceof Error ? error.message : "Unknown error");
                const delay = EMAIL_RETRY_DELAYS_MS[item.attempts - 1];
                const retryAt = failure.retryable && delay !== undefined ? new Date(now.getTime() + delay) : null;
                await this.deps.outbox.markFailed(item.id, { code: failure.code, message: failure.message.slice(0, 200) }, retryAt, now);
                console.warn("[email] send failed", { id: item.id, type: item.type, code: failure.code, attempt: item.attempts, retry: Boolean(retryAt) });
            }
        }
        if (criticalRefused) await this.reportHeldCritical(day, cap, now);
        return handled;
    }

    /**
     * Critical e-mails that are due while even the reserve is used up: an error in the log (once per
     * change of the count) and a durable count on the day that the superadmin sees.
     */
    private async reportHeldCritical(day: string, cap: number, now: Date): Promise<void> {
        const held = await this.deps.outbox.countDue(now, EMAIL_PRIORITY_RANK.critical);
        if (held === 0) return;
        await this.deps.dailySends.noteCriticalHeld(day, held, now);
        const report = `${day}:${held}`;
        if (report === this.lastHeldReport) return;
        this.lastHeldReport = report;
        console.error("[email] daily cap reached: critical e-mails held until the next day", { day, cap, held, resetsAt: nextEmailCapDayStart(now).toISOString() });
    }
}

/** Queues e-mails (api process), within a per-project hourly cap. */
export class EmailQueue {
    constructor(private readonly deps: {
        outbox: Pick<EmailOutboxRepository, "enqueue" | "countSince">;
        perProjectPerHour: number;
        now?: () => Date;
    }) { }

    /** "queued", "duplicate" (same idempotency key) or "capped" (hourly cap reached). */
    async enqueue(item: NewEmailOutboxItem): Promise<"queued" | "duplicate" | "capped"> {
        const now = this.deps.now?.() ?? new Date();
        if (item.projectId) {
            const lastHour = await this.deps.outbox.countSince(item.type, item.projectId, new Date(now.getTime() - 60 * 60_000));
            if (lastHour >= this.deps.perProjectPerHour) return "capped";
        }
        return (await this.deps.outbox.enqueue(item, now)) ? "queued" : "duplicate";
    }
}
