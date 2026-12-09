import { z } from "zod";

// ── Kinds and priorities of outgoing e-mail (PROJECT_HUB_SPEC.md §6.1) ─────────────────────────────

/**
 * Every kind of e-mail the platform queues. A new kind is added here and nowhere else: the zod
 * enum, the DTO and the priority map below all read this list, and `EMAIL_TYPE_PRIORITY` does not
 * compile (and its test fails) until the new kind has a priority.
 */
export const EMAIL_TYPES = [
    "form_owner_notice",
    "cost_statement_closed",
    "account_verify_email",
    "account_signup_existing",
    "account_password_reset",
    "account_password_changed",
] as const;
export type EmailType = (typeof EMAIL_TYPES)[number];

/**
 * Who goes first under the daily cap. `critical`: verification, one-time codes, password reset,
 * account security; `transactional`: a notice the recipient expects because of something that just
 * happened (a form submission, an approval); `bulk`: reports, digests, statements.
 */
export const EMAIL_PRIORITIES = ["critical", "transactional", "bulk"] as const;
export type EmailPriority = (typeof EMAIL_PRIORITIES)[number];

/** Explicit priority of every kind; there is no default. */
export const EMAIL_TYPE_PRIORITY: Record<EmailType, EmailPriority> = {
    /** The owner's notice of one form submission. */
    form_owner_notice: "transactional",
    /** The monthly cost statement link (MONTHLY_BILLING_SPEC.md B1). */
    cost_statement_closed: "bulk",
    /** The sign-up verification link (SERVICE_PLANS_AND_PAYMENTS.md §2.2); carries a token. */
    account_verify_email: "critical",
    /** "Someone tried to register with this address": sent instead of revealing the account (§2.2). */
    account_signup_existing: "critical",
    /** The password-reset link (§2.3); carries a token. */
    account_password_reset: "critical",
    /** Notice that the password was reset and every session closed (§2.3). */
    account_password_changed: "critical",
};

/** Messages handed to the transport per Europe/Rome day when the superadmin set none (or 0). */
export const DEFAULT_EMAIL_DAILY_CAP = 90;
export const EMAIL_DAILY_CAP_TIME_ZONE = "Europe/Rome";

/**
 * Superadmin setting stored in PlatformConfig.email (PATCH /v1/admin/config `{ email: { dailyCap } }`).
 * 0 means "the default" (DEFAULT_EMAIL_DAILY_CAP), the same as leaving it unset.
 */
export const emailSendingSettingsSchema = z.object({
    dailyCap: z.number().int().min(0).max(100_000),
}).strict();

export type EmailSendingSettings = z.infer<typeof emailSendingSettingsSchema>;

/** The effective setting: `source` "default" while no positive cap is saved. */
export interface EmailSendingSettingsDto {
    dailyCap: number;
    source: "config" | "default";
}

/** Superadmin view of today's sending against the cap (GET /v1/admin/emails/quota). */
export interface EmailDailyQuotaDto {
    /** Europe/Rome calendar day, YYYY-MM-DD. */
    day: string;
    timeZone: string;
    cap: number;
    capSource: "config" | "default";
    /** A priority may be handed to the transport while today's total is below its limit. */
    limits: Record<EmailPriority, number>;
    /** Handed to the transport today (each attempt counts, whatever the provider answered). */
    sent: { total: number } & Record<EmailPriority, number>;
    /** Waiting in the outbox (queued or being sent), by priority. */
    queued: Record<EmailPriority, number>;
    /** Most critical e-mails held at once today because even the reserve was used up; 0 = none. */
    criticalHeld: number;
    criticalHeldAt?: string;
    /** When the next day starts (the counters reset). */
    resetsAt: string;
}

/**
 * Superadmin log of outgoing e-mail (PROJECT_HUB_SPEC.md §6): metadata only — masked address,
 * status, provider code. Never a message body. Searched with a POST body so an address never
 * appears in a URL.
 */
/**
 * States of an outbox item. `expired`: a mail carrying a token or code that was not handed to the
 * transport before its token expired (e.g. deferred by the daily cap); its body is gone and it is
 * never sent (SERVICE_PLANS_AND_PAYMENTS.md §2.1).
 */
export const EMAIL_STATUSES = ["queued", "sending", "sent", "failed", "expired"] as const;
export type EmailStatusDto = (typeof EMAIL_STATUSES)[number];

export const emailLogSearchSchema = z.object({
    status: z.enum(EMAIL_STATUSES).optional(),
    type: z.enum(EMAIL_TYPES).optional(),
    projectId: z.string().regex(/^[a-f0-9]{24}$/).optional(),
    from: z.string().datetime({ offset: true }).optional(),
    to: z.string().datetime({ offset: true }).optional(),
    /** Exact recipient; hashed by the server, never stored or logged in clear. */
    email: z.string().trim().toLowerCase().email().max(254).optional(),
    messageId: z.string().trim().max(300).optional(),
    limit: z.number().int().min(1).max(100).default(50),
    before: z.string().max(120).optional(),
}).strict();

export type EmailLogSearchInput = z.infer<typeof emailLogSearchSchema>;

export interface EmailLogEntryDto {
    id: string;
    type: EmailType;
    status: EmailStatusDto;
    ownerUserId: string;
    projectId?: string;
    toMasked: string;
    attempts: number;
    messageId?: string;
    lastErrorCode?: string;
    lastError?: string;
    createdAt: string;
    sentAt?: string;
    failedAt?: string;
    nextAttemptAt?: string;
}

export interface EmailLogPageDto {
    items: EmailLogEntryDto[];
    nextBefore?: string;
}
