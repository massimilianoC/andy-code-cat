import { z } from "zod";

/**
 * Superadmin log of outgoing e-mail (PROJECT_HUB_SPEC.md §6): metadata only — masked address,
 * status, provider code. Never a message body. Searched with a POST body so an address never
 * appears in a URL.
 */
export const emailLogSearchSchema = z.object({
    status: z.enum(["queued", "sending", "sent", "failed"]).optional(),
    type: z.enum(["form_owner_notice", "cost_statement_closed"]).optional(),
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
    type: "form_owner_notice" | "cost_statement_closed";
    status: "queued" | "sending" | "sent" | "failed";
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
