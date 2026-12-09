import {
    changePasswordSchema,
    CURRENT_PASSWORD_POLICY_VERSION,
    type ChangePasswordInput
} from "@andy-code-cat/contracts";
import type { SessionRepository } from "../../domain/repositories/SessionRepository";
import type { UserRepository } from "../../domain/repositories/UserRepository";
import { hashPassword, verifyPassword } from "../../infra/security/password";

export class ChangePassword {
    constructor(
        private readonly userRepository: UserRepository,
        private readonly sessionRepository: SessionRepository
    ) { }

    async execute(userId: string, rawInput: ChangePasswordInput) {
        const input = changePasswordSchema.parse(rawInput);
        const user = await this.userRepository.findById(userId);

        if (!user) {
            throw Object.assign(new Error("User not found"), { statusCode: 404 });
        }

        const isCurrentPasswordValid = await verifyPassword(input.currentPassword, user.passwordHash);
        if (!isCurrentPasswordValid) {
            throw Object.assign(new Error("Current password is incorrect"), { statusCode: 400 });
        }

        const passwordHash = await hashPassword(input.newPassword);
        // Every session ends, and so do the access and refresh tokens already issued: revoked before
        // the password changes, so no old token survives into the new password's lifetime.
        await this.userRepository.bumpTokenVersion(userId);
        await this.sessionRepository.deleteAllByUserId(userId);

        const updatedUser = await this.userRepository.updatePassword(
            userId,
            passwordHash,
            CURRENT_PASSWORD_POLICY_VERSION,
        );

        if (!updatedUser) {
            throw Object.assign(new Error("Failed to update password"), { statusCode: 500 });
        }

        return {
            reauthRequired: true,
            requiresPasswordChange: false,
        };
    }
}
