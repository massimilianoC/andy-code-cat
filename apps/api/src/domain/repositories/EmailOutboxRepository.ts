import type { EmailOutboxItem, EmailType, NewEmailOutboxItem } from "../email/Email";

export interface EmailOutboxRepository {
    /** Queues the item; false when its idempotency key is already queued or sent. */
    enqueue(item: NewEmailOutboxItem, now: Date): Promise<boolean>;
    /** Items of a type queued for a project since `since` (rate limit). */
    countSince(type: EmailType, projectId: string, since: Date): Promise<number>;
    /** Claims up to `limit` due items for `leaseMs`; a crashed sender's items come back after it. */
    claimDue(now: Date, leaseMs: number, limit: number): Promise<EmailOutboxItem[]>;
    markSent(id: string, messageId: string | undefined, now: Date): Promise<void>;
    /** `retryAt` null: given up — the body is removed and the item stays as a failed record. */
    markFailed(id: string, error: { code: string; message: string }, retryAt: Date | null): Promise<void>;
}
