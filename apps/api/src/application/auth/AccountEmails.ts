import { ACCOUNT_LINK_PATHS, AUTH_TOKEN_TTL_MS } from "@andy-code-cat/contracts";
import type { EmailMessage } from "../../domain/email/Email";
import type { EmailOutboxRepository } from "../../domain/repositories/EmailOutboxRepository";
import type { User } from "../../domain/entities/User";
import type { EmailQueue } from "../email/EmailOutbox";
import { isPlainEmail } from "../email/emailAddress";
import type { AuthTokens } from "./AuthTokens";

/** "Someone tried to register with your address" goes out at most once per address in this window. */
export const SIGNUP_EXISTING_NOTICE_WINDOW_MS = 24 * 60 * 60 * 1000;

const FOOTER = "Questo messaggio è inviato automaticamente; non rispondere.";

function greeting(firstName: string | undefined): string {
    const name = firstName?.trim();
    return name ? `Ciao ${name},` : "Ciao,";
}

function stamp(date: Date): string {
    return new Intl.DateTimeFormat("it-IT", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Rome" }).format(date);
}

/** Link to an account page on the app origin; a token goes in the fragment, never in the query. */
export function accountLink(appOrigin: string, path: string, token?: string): string {
    const base = `${appOrigin.replace(/\/+$/, "")}${path}`;
    return token ? `${base}#t=${token}` : base;
}

export function buildVerifyEmailMessage(input: { to: string; firstName?: string; link: string }): EmailMessage {
    const hours = Math.round(AUTH_TOKEN_TTL_MS.verify_email / 3_600_000);
    return {
        to: input.to,
        subject: "Andy — conferma il tuo indirizzo e-mail",
        text: [
            greeting(input.firstName),
            "",
            `per attivare il tuo account apri questo link entro ${hours} ore:`,
            input.link,
            "",
            "Il link vale una sola volta. Se è scaduto, dalla pagina di accesso puoi chiederne uno nuovo.",
            "Se non hai creato tu l'account, ignora questo messaggio: senza conferma l'account resta inattivo.",
            "",
            FOOTER,
        ].join("\n"),
    };
}

export function buildSignupExistingMessage(input: { to: string; firstName?: string; loginUrl: string; forgotUrl: string }): EmailMessage {
    return {
        to: input.to,
        subject: "Andy — tentativo di registrazione con il tuo indirizzo",
        text: [
            greeting(input.firstName),
            "",
            "qualcuno, forse tu, ha provato a creare un account con questo indirizzo, che ne ha già uno.",
            "",
            `Per entrare: ${input.loginUrl}`,
            `Se non ricordi la password, reimpostala da qui: ${input.forgotUrl}`,
            "",
            "Se non sei stato tu, puoi ignorare questo messaggio: il tuo account non è cambiato.",
            "",
            FOOTER,
        ].join("\n"),
    };
}

export function buildPasswordResetMessage(input: { to: string; firstName?: string; link: string }): EmailMessage {
    const minutes = Math.round(AUTH_TOKEN_TTL_MS.password_reset / 60_000);
    return {
        to: input.to,
        subject: "Andy — reimposta la password",
        text: [
            greeting(input.firstName),
            "",
            `per scegliere una nuova password apri questo link entro ${minutes} minuti:`,
            input.link,
            "",
            "Il link vale una sola volta. Quando la password cambia, tutte le sessioni aperte vengono chiuse.",
            "Se non l'hai chiesto tu, ignora questo messaggio: la password resta quella di prima.",
            "",
            FOOTER,
        ].join("\n"),
    };
}

export function buildPasswordChangedMessage(input: { to: string; firstName?: string; at: Date; forgotUrl: string }): EmailMessage {
    return {
        to: input.to,
        subject: "Andy — la tua password è stata cambiata",
        text: [
            greeting(input.firstName),
            "",
            `la password del tuo account è stata reimpostata il ${stamp(input.at)} e tutte le sessioni aperte sono state chiuse.`,
            "",
            `Se non sei stato tu, reimposta subito la password da qui: ${input.forgotUrl}`,
            "e avvisa l'amministratore della piattaforma.",
            "",
            FOOTER,
        ].join("\n"),
    };
}

type AccountUser = Pick<User, "id" | "email" | "firstName">;

/**
 * The account e-mails (SERVICE_PLANS_AND_PAYMENTS.md §2.2–2.3), all `critical` under the daily cap.
 * Without a mail transport (MAIL_TRANSPORT=disabled) nothing is issued or queued: the superadmin's
 * manual verification stays the way in. A token travels only inside the message body, which the
 * outbox removes as soon as the message is handed over (`secretExpiresAt`); nothing here logs it.
 */
export class AccountEmails {
    constructor(private readonly deps: {
        /** Absent while no mail transport is configured. */
        queue?: Pick<EmailQueue, "enqueue">;
        outbox: Pick<EmailOutboxRepository, "countForOwnerSince">;
        tokens: Pick<AuthTokens, "issue">;
        /** The web app's origin, where the account pages live. */
        appOrigin: string;
        now?: () => Date;
    }) { }

    private now(): Date {
        return this.deps.now?.() ?? new Date();
    }

    /** True when account e-mails can be sent at all. */
    get enabled(): boolean {
        return Boolean(this.deps.queue);
    }

    async sendVerification(user: AccountUser): Promise<boolean> {
        const queue = this.deps.queue;
        if (!queue || !isPlainEmail(user.email)) return false;
        const issued = await this.deps.tokens.issue(user.id, "verify_email");
        const outcome = await queue.enqueue({
            type: "account_verify_email",
            idempotencyKey: `account-verify-email:${issued.id}`,
            ownerUserId: user.id,
            secretExpiresAt: issued.expiresAt,
            message: buildVerifyEmailMessage({
                to: user.email,
                firstName: user.firstName,
                link: accountLink(this.deps.appOrigin, ACCOUNT_LINK_PATHS.verifyEmail, issued.token),
            }),
        });
        return outcome === "queued";
    }

    /** At most once per address per SIGNUP_EXISTING_NOTICE_WINDOW_MS. */
    async sendSignupExisting(user: AccountUser): Promise<boolean> {
        const queue = this.deps.queue;
        if (!queue || !isPlainEmail(user.email)) return false;
        const now = this.now();
        const recent = await this.deps.outbox.countForOwnerSince(
            "account_signup_existing", user.id, new Date(now.getTime() - SIGNUP_EXISTING_NOTICE_WINDOW_MS),
        );
        if (recent > 0) return false;
        const outcome = await queue.enqueue({
            type: "account_signup_existing",
            idempotencyKey: `account-signup-existing:${user.id}:${now.getTime()}`,
            ownerUserId: user.id,
            message: buildSignupExistingMessage({
                to: user.email,
                firstName: user.firstName,
                loginUrl: accountLink(this.deps.appOrigin, ACCOUNT_LINK_PATHS.login),
                forgotUrl: accountLink(this.deps.appOrigin, ACCOUNT_LINK_PATHS.forgotPassword),
            }),
        });
        return outcome === "queued";
    }

    async sendPasswordReset(user: AccountUser): Promise<boolean> {
        const queue = this.deps.queue;
        if (!queue || !isPlainEmail(user.email)) return false;
        const issued = await this.deps.tokens.issue(user.id, "password_reset");
        const outcome = await queue.enqueue({
            type: "account_password_reset",
            idempotencyKey: `account-password-reset:${issued.id}`,
            ownerUserId: user.id,
            secretExpiresAt: issued.expiresAt,
            message: buildPasswordResetMessage({
                to: user.email,
                firstName: user.firstName,
                link: accountLink(this.deps.appOrigin, ACCOUNT_LINK_PATHS.passwordReset, issued.token),
            }),
        });
        return outcome === "queued";
    }

    async sendPasswordChanged(user: AccountUser, at: Date): Promise<boolean> {
        const queue = this.deps.queue;
        if (!queue || !isPlainEmail(user.email)) return false;
        const outcome = await queue.enqueue({
            type: "account_password_changed",
            idempotencyKey: `account-password-changed:${user.id}:${at.getTime()}`,
            ownerUserId: user.id,
            message: buildPasswordChangedMessage({
                to: user.email,
                firstName: user.firstName,
                at,
                forgotUrl: accountLink(this.deps.appOrigin, ACCOUNT_LINK_PATHS.forgotPassword),
            }),
        });
        return outcome === "queued";
    }
}
