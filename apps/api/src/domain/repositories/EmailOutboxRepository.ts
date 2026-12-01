import type { EmailDelivery, EmailLogQuery, EmailOutboxItem, EmailType, NewEmailOutboxItem } from "../email/Email";

export interface EmailOutboxRepository {
    /** Queues the item; false when its idempotency key is already queued or sent. */
    enqueue(item: NewEmailOutboxItem, now: Date): Promise<boolean>;
    /** Delivery state of an owner's e-mails by idempotency key (metadata only, never bodies). */
    deliveriesByKeys(ownerUserId: string, keys: string[]): Promise<EmailDelivery[]>;
    /** Items of a type queued for a project since `since` (rate limit). */
    countSince(type: EmailType, projectId: string, since: Date): Promise<number>;
    /** Claims up to `limit` due items for `leaseMs`; a crashed sender's items come back after it. */
    claimDue(now: Date, leaseMs: number, limit: number): Promise<EmailOutboxItem[]>;
    markSent(id: string, messageId: string | undefined, now: Date): Promise<void>;
    /** `retryAt` null: given up — a failed record whose body is kept 14 days for a manual retry. */
    markFailed(id: string, error: { code: string; message: string }, retryAt: Date | null, now?: Date): Promise<void>;
    /** Removes the bodies of items given up before `before` (the log keeps metadata only). */
    dropFailedBodies(before: Date): Promise<number>;
    /** Superadmin log, newest first, without bodies. */
    search(query: EmailLogQuery): Promise<EmailOutboxItem[]>;
    /** A failed item that still has its body goes back to the queue; false otherwise. */
    requeueFailed(id: string, now: Date): Promise<boolean>;
}
