import type { EmailLogEntryDto, EmailLogPageDto, EmailLogSearchInput } from "@andy-code-cat/contracts";
import type { EmailOutboxItem } from "../../domain/email/Email";
import type { EmailOutboxRepository } from "../../domain/repositories/EmailOutboxRepository";
import { hashEmail } from "./emailAddress";

export function toEmailLogEntryDto(item: EmailOutboxItem): EmailLogEntryDto {
    return {
        id: item.id,
        type: item.type,
        status: item.status,
        ownerUserId: item.ownerUserId,
        ...(item.projectId ? { projectId: item.projectId } : {}),
        toMasked: item.toMasked,
        attempts: item.attempts,
        ...(item.messageId ? { messageId: item.messageId } : {}),
        ...(item.lastErrorCode ? { lastErrorCode: item.lastErrorCode } : {}),
        ...(item.lastError ? { lastError: item.lastError } : {}),
        createdAt: item.createdAt.toISOString(),
        ...(item.sentAt ? { sentAt: item.sentAt.toISOString() } : {}),
        ...(item.failedAt ? { failedAt: item.failedAt.toISOString() } : {}),
        ...(item.status === "queued" ? { nextAttemptAt: item.nextAttemptAt.toISOString() } : {}),
    };
}

/** Cursor text "<ISO createdAt>_<id>"; anything else means the first page. */
export function decodeEmailLogCursor(text: string | undefined): { createdAt: Date; id: string } | undefined {
    if (!text) return undefined;
    const index = text.indexOf("_");
    if (index <= 0) return undefined;
    const createdAt = new Date(text.slice(0, index));
    const id = text.slice(index + 1);
    if (Number.isNaN(createdAt.getTime()) || !/^[A-Za-z0-9-]{1,64}$/.test(id)) return undefined;
    return { createdAt, id };
}

/** Superadmin view of outgoing e-mail: search the log, retry a failed e-mail. Never a body. */
export class EmailLog {
    constructor(private readonly deps: {
        outbox: Pick<EmailOutboxRepository, "search" | "requeueFailed">;
        now?: () => Date;
    }) { }

    async search(input: EmailLogSearchInput): Promise<EmailLogPageDto> {
        const limit = input.limit ?? 50;
        const items = await this.deps.outbox.search({
            status: input.status,
            type: input.type,
            projectId: input.projectId,
            from: input.from ? new Date(input.from) : undefined,
            to: input.to ? new Date(input.to) : undefined,
            toHash: input.email ? hashEmail(input.email) : undefined,
            messageId: input.messageId || undefined,
            limit: limit + 1,
            before: decodeEmailLogCursor(input.before),
        });
        const page = items.slice(0, limit);
        const last = page[page.length - 1];
        return {
            items: page.map(toEmailLogEntryDto),
            ...(items.length > limit && last ? { nextBefore: `${last.createdAt.toISOString()}_${last.id}` } : {}),
        };
    }

    /** Only a failed e-mail whose body is still kept (14 days) can be retried. */
    async retry(id: string): Promise<{ requeued: boolean }> {
        return { requeued: await this.deps.outbox.requeueFailed(id, this.deps.now?.() ?? new Date()) };
    }
}
