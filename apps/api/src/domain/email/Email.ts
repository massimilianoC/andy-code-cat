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

export type EmailType = "form_owner_notice";
export type EmailStatus = "queued" | "sending" | "sent" | "failed";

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
}

export interface NewEmailOutboxItem {
    type: EmailType;
    idempotencyKey: string;
    ownerUserId: string;
    projectId?: string;
    message: EmailMessage;
}
