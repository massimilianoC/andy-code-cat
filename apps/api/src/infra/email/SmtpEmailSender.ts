import nodemailer, { type Transporter } from "nodemailer";
import { EmailSendError, type EmailMessage, type EmailSender } from "../../domain/email/Email";

export interface SmtpSettings {
    host: string;
    port: number;
    secure: boolean;
    user: string;
    pass: string;
    from: string;
    replyTo?: string;
}

/** Codes of network trouble that a later attempt may not meet. */
const RETRYABLE_NETWORK = new Set(["ETIMEDOUT", "ECONNRESET", "ECONNREFUSED", "EAI_AGAIN", "ESOCKET", "ECONNECTION", "EDNS"]);

/** SMTP over implicit TLS (port 465 by default), one recipient per message. */
export class SmtpEmailSender implements EmailSender {
    private readonly transporter: Transporter;

    constructor(private readonly settings: SmtpSettings) {
        this.transporter = nodemailer.createTransport({
            host: settings.host,
            port: settings.port,
            secure: settings.secure,
            auth: { user: settings.user, pass: settings.pass },
            tls: { minVersion: "TLSv1.2" },
            connectionTimeout: 15_000,
            greetingTimeout: 15_000,
            socketTimeout: 15_000,
        });
    }

    async send(message: EmailMessage): Promise<{ messageId?: string }> {
        try {
            const info = await this.transporter.sendMail({
                from: this.settings.from,
                to: message.to,
                subject: message.subject,
                text: message.text,
                replyTo: message.replyTo ?? this.settings.replyTo,
            });
            return { messageId: info.messageId };
        } catch (error) {
            const details = error as { responseCode?: number; code?: string; message?: string };
            if (details.responseCode) {
                // 4xx: temporary (greylisting, rate); 5xx: permanent rejection.
                throw new EmailSendError(String(details.responseCode), details.responseCode < 500, "SMTP rejected the message");
            }
            const code = details.code ?? "UNKNOWN";
            throw new EmailSendError(code, RETRYABLE_NETWORK.has(code) || code === "UNKNOWN", "SMTP connection failed");
        }
    }
}
