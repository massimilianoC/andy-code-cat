import { ACCOUNT_ERROR_CODES, CURRENT_PASSWORD_POLICY_VERSION } from "@andy-code-cat/contracts";
import { randomUUID } from "crypto";
import { env } from "../../config";
import { currentTokenVersion } from "../../domain/entities/User";
import type { SessionRepository } from "../../domain/repositories/SessionRepository";
import type { UserRepository } from "../../domain/repositories/UserRepository";
import { verifyRefreshToken, signAccessToken, signRefreshToken, tokenVersionMatches } from "../../infra/security/jwt";
import { hashPassword, verifyPassword } from "../../infra/security/password";
import { bypassOnlyEmailVerificationPolicy, type EmailVerificationPolicy } from "../auth/EmailVerificationPolicy";

/** The code a revoked access or refresh token is refused with (401). */
export const SESSION_REVOKED_CODE = "SESSION_REVOKED";

export class RefreshSession {
    constructor(
        private readonly sessionRepository: SessionRepository,
        private readonly userRepository: UserRepository,
        private readonly verificationPolicy: EmailVerificationPolicy = bypassOnlyEmailVerificationPolicy(env.authBypassEmailVerification),
    ) { }

    async execute(rawRefreshToken: string, metadata?: { ip?: string; userAgent?: string }) {
        if (!rawRefreshToken || typeof rawRefreshToken !== "string") {
            throw Object.assign(new Error("Invalid refresh token format"), { statusCode: 400 });
        }

        const payload = verifyRefreshToken(rawRefreshToken);
        const userId = payload.sub;

        if (!userId) {
            throw Object.assign(new Error("Invalid refresh token payload"), { statusCode: 401 });
        }

        const session = payload.sid
            ? await this.sessionRepository.findActiveByTokenId(payload.sid)
            : await this.sessionRepository.findActiveByUserId(userId);

        if (!session) {
            throw Object.assign(new Error("No active session found"), { statusCode: 401 });
        }

        if (session.userId !== userId) {
            throw Object.assign(new Error("Refresh token does not match the active session"), { statusCode: 401 });
        }

        const isValidToken = await verifyPassword(rawRefreshToken, session.refreshTokenHash);
        if (!isValidToken) {
            throw Object.assign(new Error("Refresh token does not match stored token"), { statusCode: 401 });
        }

        if (new Date() > session.expiresAt) {
            throw Object.assign(new Error("Session has expired"), { statusCode: 401 });
        }

        const user = await this.userRepository.findById(userId);
        if (!user || user.isBlocked) {
            throw Object.assign(new Error("Account suspended"), { statusCode: 403, code: ACCOUNT_ERROR_CODES.accountSuspended });
        }
        // A refresh token issued before the last revocation is refused. The new pair carries the
        // version the presented token was checked against, never a fresher one read later: a refresh
        // racing a revocation can then only mint tokens that the bumped version already refuses.
        const tv = currentTokenVersion(user);
        if (!tokenVersionMatches(payload.tv, tv)) {
            throw Object.assign(new Error("Session revoked"), { statusCode: 401, code: SESSION_REVOKED_CODE });
        }
        if (!user.emailVerified && await this.verificationPolicy.isRequired()) {
            throw Object.assign(new Error("Email not verified"), { statusCode: 403, code: ACCOUNT_ERROR_CODES.emailNotVerified });
        }

        const nextTokenId = randomUUID();
        const newAccessToken = signAccessToken({ sub: userId, roles: user.roles, sid: nextTokenId, tv });
        const newRefreshToken = signRefreshToken({ sub: userId, sid: nextTokenId, tv });
        const refreshPayload = verifyRefreshToken(newRefreshToken);

        const updatedSession = await this.sessionRepository.updateRefreshToken(session.id, {
            tokenId: nextTokenId,
            refreshTokenHash: await hashPassword(newRefreshToken),
            expiresAt: new Date((refreshPayload.exp ?? 0) * 1000),
            ip: metadata?.ip,
            userAgent: metadata?.userAgent,
        });

        if (!updatedSession) {
            throw Object.assign(new Error("Failed to rotate the session"), { statusCode: 500 });
        }

        return {
            accessToken: newAccessToken,
            refreshToken: newRefreshToken,
            emailVerificationRequired: !user.emailVerified,
            requiresPasswordChange: (user.passwordPolicyVersion ?? 1) < CURRENT_PASSWORD_POLICY_VERSION
        };
    }
}
