import {
    ACCOUNT_ERROR_CODES,
    CURRENT_PASSWORD_POLICY_VERSION,
    loginSchema,
    type LoginInput
} from "@andy-code-cat/contracts";
import { randomUUID } from "crypto";
import { currentTokenVersion } from "../../domain/entities/User";
import type { UserRepository } from "../../domain/repositories/UserRepository";
import type { ProjectRepository } from "../../domain/repositories/ProjectRepository";
import type { SessionRepository } from "../../domain/repositories/SessionRepository";
import { verifyPassword, verifyPasswordForUnknownAccount, hashPassword } from "../../infra/security/password";
import { signAccessToken, signRefreshToken, verifyRefreshToken } from "../../infra/security/jwt";
import { env } from "../../config";
import { bypassOnlyEmailVerificationPolicy, type EmailVerificationPolicy } from "../auth/EmailVerificationPolicy";

export class LoginUser {
    constructor(
        private readonly userRepository: UserRepository,
        private readonly projectRepository: ProjectRepository,
        private readonly sessionRepository: SessionRepository,
        private readonly verificationPolicy: EmailVerificationPolicy = bypassOnlyEmailVerificationPolicy(env.authBypassEmailVerification),
    ) { }

    async execute(rawInput: LoginInput, metadata?: { ip?: string; userAgent?: string }) {
        const input = loginSchema.parse(rawInput);
        const normalizedEmail = input.email.toLowerCase();

        const user = await this.userRepository.findByEmail(normalizedEmail);
        // An unknown address spends one real bcrypt comparison too, so the answer takes as long as a
        // wrong password and does not tell which addresses have an account (§2.5).
        const isValidPassword = user
            ? await verifyPassword(input.password, user.passwordHash)
            : await verifyPasswordForUnknownAccount(input.password);
        if (!user || !isValidPassword) {
            throw Object.assign(new Error("Invalid credentials"), { statusCode: 401 });
        }

        // A blocked account gets no tokens (they would be refused on every call anyway).
        if (user.isBlocked) {
            throw Object.assign(new Error("Account suspended"), { statusCode: 403, code: ACCOUNT_ERROR_CODES.accountSuspended });
        }

        if (!user.emailVerified && await this.verificationPolicy.isRequired()) {
            throw Object.assign(new Error("Email not verified"), {
                statusCode: 403,
                code: ACCOUNT_ERROR_CODES.emailNotVerified,
                userMessage: "Verifica il tuo indirizzo e-mail per accedere: apri il link che ti abbiamo inviato, oppure chiedine uno nuovo.",
            });
        }

        // A login is not bound to a project. Every project-scoped request names its project in
        // x-project-id and the sandbox middleware verifies ownership there; the project once
        // stored on the session was never read by anything. Binding to one is what forced a
        // "Default Project" into existence for every account with none.
        const projects = await this.projectRepository.listForUser(user.id);

        const tokenId = randomUUID();
        const tv = currentTokenVersion(user);
        const accessToken = signAccessToken({ sub: user.id, roles: user.roles, sid: tokenId, tv });
        const refreshToken = signRefreshToken({ sub: user.id, sid: tokenId, tv });
        const refreshPayload = verifyRefreshToken(refreshToken);

        const refreshTokenHash = await hashPassword(refreshToken);
        await this.sessionRepository.create({
            userId: user.id,
            tokenId,
            refreshTokenHash,
            expiresAt: new Date((refreshPayload.exp ?? 0) * 1000),
            ip: metadata?.ip,
            userAgent: metadata?.userAgent
        });

        const requiresPasswordChange = (user.passwordPolicyVersion ?? 1) < CURRENT_PASSWORD_POLICY_VERSION;

        return {
            user: {
                id: user.id,
                email: user.email,
                firstName: user.firstName,
                lastName: user.lastName,
                roles: user.roles,
                llmPreferences: user.llmPreferences
            },
            projects,
            emailVerificationRequired: !user.emailVerified,
            requiresPasswordChange,
            accessToken,
            refreshToken
        };
    }
}
