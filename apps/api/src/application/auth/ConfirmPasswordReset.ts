import {
    CURRENT_PASSWORD_POLICY_VERSION,
    accountLinkTokenSchema,
    passwordResetConfirmSchema,
    type PasswordResetConfirmInput,
} from "@andy-code-cat/contracts";
import type { SessionRepository } from "../../domain/repositories/SessionRepository";
import type { UserRepository } from "../../domain/repositories/UserRepository";
import { hashPassword } from "../../infra/security/password";
import type { AccountEmails } from "./AccountEmails";
import type { AuthTokens } from "./AuthTokens";
import { invalidAccountTokenError } from "./VerifyEmail";

/**
 * POST /v1/auth/password-reset/confirm (SERVICE_PLANS_AND_PAYMENTS.md §2.3): the link's token sets a
 * new password with the current policy version after revoking every session and token (as
 * ChangePassword: the token version is raised first), voids the account's other reset links, marks the address verified
 * (the link proved the mailbox) and sends `account_password_changed`.
 */
export class ConfirmPasswordReset {
    constructor(private readonly deps: {
        tokens: Pick<AuthTokens, "consume" | "voidUnused">;
        users: Pick<UserRepository, "findById" | "updatePassword" | "bumpTokenVersion">;
        sessions: Pick<SessionRepository, "deleteAllByUserId">;
        emails: Pick<AccountEmails, "sendPasswordChanged">;
        now?: () => Date;
    }) { }

    async execute(rawInput: PasswordResetConfirmInput): Promise<{ reauthRequired: true }> {
        // A malformed token is refused like an unknown one; a weak password gets the policy's message.
        if (!accountLinkTokenSchema.safeParse((rawInput as { token?: unknown } | undefined)?.token).success) {
            throw invalidAccountTokenError();
        }
        const input = passwordResetConfirmSchema.parse(rawInput);
        // The password is hashed before the token is spent, so a failure here leaves the link usable.
        const passwordHash = await hashPassword(input.newPassword);
        const user = await this.deps.tokens.consume(input.token, "password_reset", (id) => this.deps.users.findById(id));
        if (!user || user.isBlocked) throw invalidAccountTokenError();

        const now = this.deps.now?.() ?? new Date();
        // Revoke before the password changes: once the new password works, no old token does.
        await this.deps.users.bumpTokenVersion(user.id);
        await this.deps.sessions.deleteAllByUserId(user.id);
        const updated = await this.deps.users.updatePassword(user.id, passwordHash, CURRENT_PASSWORD_POLICY_VERSION, {
            emailVerified: true,
        });
        if (!updated) throw Object.assign(new Error("Failed to update password"), { statusCode: 500 });
        await this.deps.tokens.voidUnused(user.id, "password_reset");
        try {
            await this.deps.emails.sendPasswordChanged(user, now);
        } catch (error) {
            console.error("[auth] password-changed notice not queued", { error: error instanceof Error ? error.message : String(error) });
        }
        return { reauthRequired: true };
    }
}
