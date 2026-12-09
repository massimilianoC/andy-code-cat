import type { AccountRequestAcceptedDto } from "@andy-code-cat/contracts";
import { call } from "./call";

export interface RegisterInput {
    email: string;
    password: string;
    firstName?: string;
    lastName?: string;
    /** Honeypot: hidden from people, left empty; a value means a bot. */
    hp?: string;
}
/**
 * Always the same answer, for a new and for a known address (SERVICE_PLANS_AND_PAYMENTS.md §2.2):
 * the e-mail says what happened.
 */
export type RegisterResult = AccountRequestAcceptedDto;
export function register(input: RegisterInput) {
    return call<RegisterResult>("POST", "/v1/auth/register", input);
}

/** Marks the address verified; ApiError code TOKEN_INVALID for a bad, used or expired link. */
export function verifyEmail(token: string) {
    return call<{ verified: true }>("POST", "/v1/auth/verify-email", { token });
}

/** A new verification link if the account exists and is unverified; same answer for any address. */
export function resendVerificationEmail(email: string) {
    return call<AccountRequestAcceptedDto>("POST", "/v1/auth/verify-email/resend", { email });
}

/** A reset link if the account exists; same answer for any address. */
export function requestPasswordReset(email: string) {
    return call<AccountRequestAcceptedDto>("POST", "/v1/auth/password-reset/request", { email });
}

/** Sets the new password and closes every session; ApiError code TOKEN_INVALID for a bad link. */
export function confirmPasswordReset(token: string, newPassword: string) {
    return call<{ reauthRequired: true }>("POST", "/v1/auth/password-reset/confirm", { token, newPassword });
}

export interface LoginInput {
    email: string;
    password: string;
}
export interface LoginResult {
    user: { id: string; email: string; roles: string[] };
    projects: { id: string; name: string }[];
    emailVerificationRequired: boolean;
    requiresPasswordChange: boolean;
    accessToken: string;
    refreshToken: string;
}
export function login(input: LoginInput) {
    return call<LoginResult>("POST", "/v1/auth/login", input);
}

export interface RefreshResult {
    accessToken: string;
    refreshToken: string;
    emailVerificationRequired: boolean;
    requiresPasswordChange: boolean;
}
export function refreshTokenManual(refreshToken: string) {
    return call<RefreshResult>("POST", "/v1/auth/refresh", { refreshToken });
}

export interface ChangePasswordInput {
    currentPassword: string;
    newPassword: string;
}

export interface ChangePasswordResult {
    reauthRequired: boolean;
    requiresPasswordChange: boolean;
}

export function changePassword(token: string, input: ChangePasswordInput) {
    return call<ChangePasswordResult>("POST", "/v1/auth/change-password", input, {
        Authorization: `Bearer ${token}`,
    });
}
