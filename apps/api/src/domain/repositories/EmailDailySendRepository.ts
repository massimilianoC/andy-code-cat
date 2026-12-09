import type { EmailPriority } from "../email/emailPriority";

/** What was handed to the transport on one Europe/Rome day (PROJECT_HUB_SPEC.md §6.1). */
export interface EmailDailySends {
    day: string;
    total: number;
    byPriority: Record<EmailPriority, number>;
    /** Most critical e-mails held at once that day because even the reserve was used up. */
    criticalHeld: number;
    criticalHeldAt?: Date;
}

/**
 * The durable per-day counter of the daily cap. Shared by every process that sends: a slot is
 * taken atomically before a message is handed to the transport, so two senders never overshoot.
 */
export interface EmailDailySendRepository {
    /** Takes one slot of `day` for `priority` when the day's total is below `limit`; false otherwise. */
    reserve(day: string, priority: EmailPriority, limit: number, now: Date): Promise<boolean>;
    /** The day's counter (zeros when nothing was sent). */
    get(day: string): Promise<EmailDailySends>;
    /** Records `count` critical e-mails held by the cap; the day keeps its largest count. */
    noteCriticalHeld(day: string, count: number, now: Date): Promise<void>;
}
