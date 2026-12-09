import { ACCOUNT_ERROR_CODES, verifyEmailSchema, type VerifyEmailInput } from "@andy-code-cat/contracts";
import type { UserRepository } from "../../domain/repositories/UserRepository";
import type { AuthTokens } from "./AuthTokens";

/** The one refusal of a verification or reset link: unknown, used or expired, without saying which. */
export function invalidAccountTokenError(): Error {
    return Object.assign(new Error("Invalid or expired link"), {
        statusCode: 400,
        code: ACCOUNT_ERROR_CODES.tokenInvalid,
        userMessage: "Il link non è valido o è scaduto. Chiedine uno nuovo.",
    });
}

/** POST /v1/auth/verify-email: the link from the sign-up e-mail marks the address verified, once. */
export class VerifyEmail {
    constructor(private readonly deps: {
        tokens: Pick<AuthTokens, "consume">;
        users: Pick<UserRepository, "findById" | "updateProfile">;
    }) { }

    async execute(rawInput: VerifyEmailInput): Promise<{ verified: true }> {
        const parsed = verifyEmailSchema.safeParse(rawInput);
        if (!parsed.success) throw invalidAccountTokenError();
        const userId = await this.deps.tokens.consume(parsed.data.token, "verify_email");
        const user = userId ? await this.deps.users.findById(userId) : null;
        if (!user) throw invalidAccountTokenError();
        if (!user.emailVerified) await this.deps.users.updateProfile(user.id, { emailVerified: true });
        return { verified: true };
    }
}
