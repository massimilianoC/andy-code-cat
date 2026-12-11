import type { PipelineModelRole } from "./LlmCatalog";

export type UserRole = "user" | "admin" | "superadmin";

export type UserPlan = "free" | "pro" | "enterprise" | "unlimited";

export interface UserLimits {
    maxProjects: number;          // -1 = unlimited
    maxMonthlyTokensK: number;    // monthly LLM tokens in thousands; -1 = unlimited
    maxStorageMb: number;         // asset storage cap in MB; -1 = unlimited
    maxPublishedSites: number;    // concurrent live deployments; -1 = unlimited
    plan: UserPlan;
    planExpiresAt?: Date;
}

export const DEFAULT_USER_LIMITS: UserLimits = {
    maxProjects: -1,
    maxMonthlyTokensK: -1,
    maxStorageMb: -1,
    maxPublishedSites: -1,
    plan: "unlimited",
};

export interface UserLlmPreferences {
    defaultProvider: string;
    roleModelOverrides?: Partial<Record<PipelineModelRole, string>>;
}

export interface User {
    id: string;
    email: string;
    passwordHash: string;
    passwordPolicyVersion?: number;
    firstName?: string;
    lastName?: string;
    emailVerified: boolean;
    isBlocked: boolean;
    roles: UserRole[];
    limits?: UserLimits;
    llmPreferences?: UserLlmPreferences;
    /** Lifetime total tokens consumed via LLM calls (integer, accumulated). */
    tokensConsumedLifetime?: number;
    /**
     * Raised by one on every revocation (password reset or change, admin reset, block). Access and
     * refresh tokens carry the version they were issued under (`tv` claim) and are refused once it
     * differs, so a stolen token does not outlive the revocation by up to its TTL. Absent means 0.
     */
    tokenVersion?: number;
    /**
     * Platform terms and privacy notice accepted at registration (SERVICE_PLANS_AND_PAYMENTS.md §2.7):
     * the versions the form showed and when. Absent: no acceptance recorded (every account created
     * before acceptance was enforced, or while it is off).
     */
    termsVersion?: string;
    termsAcceptedAt?: Date;
    privacyVersion?: string;
    privacyAcceptedAt?: Date;
    createdAt: Date;
}

/** The version a token must carry to be accepted for this account (absent counts as 0). */
export function currentTokenVersion(user: Pick<User, "tokenVersion">): number {
    return user.tokenVersion ?? 0;
}
