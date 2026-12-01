import type { EmailSender, NewEmailOutboxItem } from "../../domain/email/Email";
import { EmailSendError } from "../../domain/email/Email";
import type { EmailOutboxRepository } from "../../domain/repositories/EmailOutboxRepository";

/** Waits before each retry; after the last one the item is given up. */
export const EMAIL_RETRY_DELAYS_MS = [60_000, 5 * 60_000, 30 * 60_000, 2 * 60 * 60_000];
const LEASE_MS = 2 * 60_000;
export const FAILED_BODY_KEEP_MS = 14 * 24 * 60 * 60_000;
const BATCH = 10;

/**
 * Drains the e-mail outbox (worker process): one message per recipient, low volume, retried with
 * backoff on temporary failures. Never throws: a failed send is recorded on its item.
 */
export class EmailOutboxDrainer {
    constructor(private readonly deps: {
        outbox: Pick<EmailOutboxRepository, "claimDue" | "markSent" | "markFailed" | "dropFailedBodies">;
        sender: EmailSender;
        now?: () => Date;
    }) { }

    /** Sends what is due; returns how many items were handled. */
    async tick(): Promise<number> {
        const now = this.deps.now?.() ?? new Date();
        // Bodies of given-up e-mails are kept 14 days for a manual retry, then dropped.
        await this.deps.outbox.dropFailedBodies(new Date(now.getTime() - FAILED_BODY_KEEP_MS));
        const items = await this.deps.outbox.claimDue(now, LEASE_MS, BATCH);
        for (const item of items) {
            if (!item.message) {
                await this.deps.outbox.markFailed(item.id, { code: "NO_BODY", message: "Message body missing" }, null, now);
                continue;
            }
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
        return items.length;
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
