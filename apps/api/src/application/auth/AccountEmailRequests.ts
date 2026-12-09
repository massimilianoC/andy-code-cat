import {
    accountEmailRequestSchema,
    type AccountEmailRequestInput,
    type AccountRequestAcceptedDto,
} from "@andy-code-cat/contracts";
import type { UserRepository } from "../../domain/repositories/UserRepository";
import type { AccountEmails } from "./AccountEmails";
import { accountMailWork, type AfterAnswer } from "./AfterAnswer";

const ACCEPTED: AccountRequestAcceptedDto = { accepted: true };

/**
 * POST /v1/auth/verify-email/resend: a new verification link for an existing, unverified, not
 * blocked account (the older link stops working). Always 202 with the same body, given before the
 * account is even looked up: the lookup and the mail run after the answer, so its timing reveals
 * nothing either.
 */
export class ResendVerificationEmail {
    constructor(private readonly deps: {
        users: Pick<UserRepository, "findByEmail">;
        emails: Pick<AccountEmails, "sendVerification">;
        later?: Pick<AfterAnswer, "run">;
    }) { }

    async execute(rawInput: AccountEmailRequestInput): Promise<AccountRequestAcceptedDto> {
        const email = accountEmailRequestSchema.parse(rawInput).email.toLowerCase();
        (this.deps.later ?? accountMailWork).run(async () => {
            const user = await this.deps.users.findByEmail(email);
            if (user && !user.emailVerified && !user.isBlocked) await this.deps.emails.sendVerification(user);
        });
        return ACCEPTED;
    }
}

/**
 * POST /v1/auth/password-reset/request: a reset link for an existing, not blocked account (the older
 * link stops working). Always 202 with the same body, given before the lookup and the mail.
 */
export class RequestPasswordReset {
    constructor(private readonly deps: {
        users: Pick<UserRepository, "findByEmail">;
        emails: Pick<AccountEmails, "sendPasswordReset">;
        later?: Pick<AfterAnswer, "run">;
    }) { }

    async execute(rawInput: AccountEmailRequestInput): Promise<AccountRequestAcceptedDto> {
        const email = accountEmailRequestSchema.parse(rawInput).email.toLowerCase();
        (this.deps.later ?? accountMailWork).run(async () => {
            const user = await this.deps.users.findByEmail(email);
            if (user && !user.isBlocked) await this.deps.emails.sendPasswordReset(user);
        });
        return ACCEPTED;
    }
}
