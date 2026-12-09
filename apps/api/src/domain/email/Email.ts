import type { EmailStatusDto, EmailType as ContractEmailType } from "@andy-code-cat/contracts";

/** One message to one recipient (some providers block multi-recipient sends as policy violations). */
export interface EmailMessage {
    to: string;
    subject: string;
    text: string;
    replyTo?: string;
}

/** Sends one message. Throws an EmailSendError on failure. */
export interface EmailSender {
    send(message: EmailMessage): Promise<{ messageId?: string }>;
}

export class EmailSendError extends Error {
    constructor(
        /** SMTP response code or a short transport code (e.g. "ETIMEDOUT"). */
        readonly code: string,
        /** 4xx and network errors are worth retrying; 5xx rejections are not. */
        readonly retryable: boolean,
        message: string,
    ) {
        super(message);
        this.name = "EmailSendError";
    }
}

/**
 * The kinds of e-mail, listed once in packages/contracts (EMAIL_TYPES) with their priority under the
 * daily cap. `cost_statement_closed`: the link to a monthly cost statement once closed
 * (MONTHLY_BILLING_SPEC.md B1).
 */
export type EmailType = ContractEmailType;
/** `expired`: a mail carrying a secret whose validity ended before it was sent; never sent, no body. */
export type EmailStatus = EmailStatusDto;

/**
 * One outgoing e-mail and, after it is sent or given up, its record. The body (`message`) is
 * removed once the item is final, so the log keeps metadata only: masked and hashed address,
 * status, provider code (PROJECT_HUB_SPEC.md §6).
 */
export interface EmailOutboxItem {
    id: string;
    type: EmailType;
    /** Same key twice → one e-mail (e.g. one per form submission). */
    idempotencyKey: string;
    ownerUserId: string;
    projectId?: string;
    toMasked: string;
    toHash: string;
    message?: EmailMessage;
    status: EmailStatus;
    attempts: number;
    nextAttemptAt: Date;
    leaseUntil?: Date;
    messageId?: string;
    lastErrorCode?: string;
    lastError?: string;
    createdAt: Date;
    sentAt?: Date;
    /** When the item was given up; its body is kept 14 days after it for a manual retry. */
    failedAt?: Date;
    /**
     * Set when the message carries a secret (a link token or a code) valid until then
     * (SERVICE_PLANS_AND_PAYMENTS.md §2.1). Its body is removed as soon as it is handed to the
     * transport and on final failure (no manual retry), and it is marked `expired` instead of being
     * sent once this time has passed.
     */
    secretExpiresAt?: Date;
    /** When an item carrying a secret was dropped unsent because the secret had expired. */
    expiredAt?: Date;
}

/** What the owner sees of one e-mail sent for them (e.g. the notice of a form submission). */
export interface EmailDelivery {
    idempotencyKey: string;
    status: EmailStatus;
    toMasked: string;
    sentAt?: Date;
    failedAt?: Date;
}

/** Superadmin view of the log; metadata only, never bodies. */
export interface EmailLogQuery {
    status?: EmailStatus;
    type?: EmailType;
    projectId?: string;
    from?: Date;
    to?: Date;
    /** sha256 of the lower-cased address (exact recipient search). */
    toHash?: string;
    messageId?: string;
    limit: number;
    /** Items strictly older than this one (createdAt desc, id desc). */
    before?: { createdAt: Date; id: string };
}

export interface NewEmailOutboxItem {
    type: EmailType;
    idempotencyKey: string;
    ownerUserId: string;
    projectId?: string;
    message: EmailMessage;
    /** The message carries a secret valid until then (see EmailOutboxItem.secretExpiresAt). */
    secretExpiresAt?: Date;
}
