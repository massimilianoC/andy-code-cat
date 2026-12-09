import type { EmailDelivery, EmailLogQuery, EmailOutboxItem, EmailType, NewEmailOutboxItem } from "../email/Email";
import type { EmailPriority } from "../email/emailPriority";

export interface EmailOutboxRepository {
    /** Queues the item; false when its idempotency key is already queued or sent. */
    enqueue(item: NewEmailOutboxItem, now: Date): Promise<boolean>;
    /** Delivery state of an owner's e-mails by idempotency key (metadata only, never bodies). */
    deliveriesByKeys(ownerUserId: string, keys: string[]): Promise<EmailDelivery[]>;
    /** Items of a type queued for a project since `since` (rate limit). */
    countSince(type: EmailType, projectId: string, since: Date): Promise<number>;
    /**
     * Claims up to `limit` due items whose priority rank is at most `maxRank` (EMAIL_PRIORITY_RANK),
     * highest priority first, then oldest first, for `leaseMs`; a crashed sender's items come back
     * after it.
     */
    claimDue(now: Date, leaseMs: number, limit: number, maxRank: number): Promise<EmailOutboxItem[]>;
    /** Gives a claimed item back to the queue untouched (the daily cap refused its slot). */
    releaseClaim(id: string): Promise<void>;
    /** Due items of exactly this priority rank waiting in the queue. */
    countDue(now: Date, rank: number): Promise<number>;
    /** Items waiting (queued or being sent), by priority. */
    waitingByPriority(): Promise<Record<EmailPriority, number>>;
    /** Items of a type queued for one account since `since` (e.g. one notice per address per day). */
    countForOwnerSince(type: EmailType, ownerUserId: string, since: Date): Promise<number>;
    markSent(id: string, messageId: string | undefined, now: Date): Promise<void>;
    /**
     * `retryAt` null: given up — a failed record whose body is kept 14 days for a manual retry, except
     * an item carrying a secret (`secretExpiresAt`), whose body is removed at once (no manual retry).
     */
    markFailed(id: string, error: { code: string; message: string }, retryAt: Date | null, now?: Date): Promise<void>;
    /** A claimed item carrying a secret that expired before it could be sent: `expired`, body removed. */
    markExpired(id: string, now: Date): Promise<void>;
    /** Every queued item whose secret expired becomes `expired` without its body; returns how many. */
    expireSecrets(now: Date): Promise<number>;
    /** Removes the bodies of items given up before `before` (the log keeps metadata only). */
    dropFailedBodies(before: Date): Promise<number>;
    /** Superadmin log, newest first, without bodies. */
    search(query: EmailLogQuery): Promise<EmailOutboxItem[]>;
    /** A failed item that still has its body goes back to the queue; false otherwise. */
    requeueFailed(id: string, now: Date): Promise<boolean>;
}
