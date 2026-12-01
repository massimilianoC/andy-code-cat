import { senderWithName } from "../infra/email/senderAddress";
/**
 * The one wiring of outgoing e-mail (PROJECT_HUB_SPEC.md §6). Null while MAIL_TRANSPORT is
 * disabled: nothing is queued and nothing is sent.
 */
import { env } from "../config";
import { EmailOutboxDrainer, EmailQueue } from "../application/email/EmailOutbox";
import { MongoEmailOutboxRepository } from "../infra/repositories/MongoEmailOutboxRepository";
import { SmtpEmailSender } from "../infra/email/SmtpEmailSender";

export function composeEmailQueue(): { queue: EmailQueue; appBaseUrl: string } | undefined {
    if (env.MAIL_TRANSPORT !== "smtp") return undefined;
    return {
        queue: new EmailQueue({ outbox: new MongoEmailOutboxRepository(), perProjectPerHour: env.MAIL_OWNER_NOTICES_PER_PROJECT_HOUR }),
        appBaseUrl: env.PUBLIC_API_BASE_URL,
    };
}

export function composeEmailDrainer(): EmailOutboxDrainer | null {
    if (env.MAIL_TRANSPORT !== "smtp") return null;
    return new EmailOutboxDrainer({
        outbox: new MongoEmailOutboxRepository(),
        sender: new SmtpEmailSender({
            host: env.SMTP_HOST!,
            port: env.SMTP_PORT,
            secure: env.SMTP_SECURE,
            user: env.SMTP_USER!,
            pass: env.SMTP_PASS!,
            from: senderWithName(env.SMTP_FROM!, env.SMTP_FROM_NAME),
            replyTo: env.SMTP_REPLY_TO,
        }),
    });
}
