import {
    accountEmailRequestSchema,
    type AccountEmailRequestInput,
    type AccountRequestAcceptedDto,
} from "@andy-code-cat/contracts";
import type { UserRepository } from "../../domain/repositories/UserRepository";
import type { AccountEmails } from "./AccountEmails";

const ACCEPTED: AccountRequestAcceptedDto = { accepted: true };

async function quietly(run: () => Promise<unknown>): Promise<void> {
    try {
        await run();
    } catch (error) {
        // The answer never changes with the outcome (it would reveal the address); the address is not logged.
        console.error("[auth] account e-mail not queued", { error: error instanceof Error ? error.message : String(error) });
    }
}

/**
 * POST /v1/auth/verify-email/resend: a new verification link for an existing, unverified, not
 * blocked account (the older link stops working). Always 202 with the same body.
 */
export class ResendVerificationEmail {
    constructor(private readonly deps: {
        users: Pick<UserRepository, "findByEmail">;
        emails: Pick<AccountEmails, "sendVerification">;
    }) { }

    async execute(rawInput: AccountEmailRequestInput): Promise<AccountRequestAcceptedDto> {
        const input = accountEmailRequestSchema.parse(rawInput);
        const user = await this.deps.users.findByEmail(input.email.toLowerCase());
        if (user && !user.emailVerified && !user.isBlocked) {
            await quietly(() => this.deps.emails.sendVerification(user));
        }
        return ACCEPTED;
    }
}

/**
 * POST /v1/auth/password-reset/request: a reset link for an existing, not blocked account (the older
 * link stops working). Always 202 with the same body.
 */
export class RequestPasswordReset {
    constructor(private readonly deps: {
        users: Pick<UserRepository, "findByEmail">;
        emails: Pick<AccountEmails, "sendPasswordReset">;
    }) { }

    async execute(rawInput: AccountEmailRequestInput): Promise<AccountRequestAcceptedDto> {
        const input = accountEmailRequestSchema.parse(rawInput);
        const user = await this.deps.users.findByEmail(input.email.toLowerCase());
        if (user && !user.isBlocked) {
            await quietly(() => this.deps.emails.sendPasswordReset(user));
        }
        return ACCEPTED;
    }
}
