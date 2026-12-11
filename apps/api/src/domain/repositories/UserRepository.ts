import type { User, UserLimits, UserRole } from "../entities/User";
import type { UserLlmPreferences } from "../entities/User";

export interface ListUsersFilter {
    search?: string;
    role?: UserRole;
    isBlocked?: boolean;
}

export interface ListUsersResult {
    users: User[];
    total: number;
}

export interface CreateUserInput {
    email: string;
    passwordHash: string;
    passwordPolicyVersion?: number;
    firstName?: string;
    lastName?: string;
    emailVerified: boolean;
    llmPreferences?: UserLlmPreferences;
    /** Recorded only while acceptance is enforced (SERVICE_PLANS_AND_PAYMENTS.md §2.7). */
    termsAcceptance?: { termsVersion: string; privacyVersion: string; acceptedAt: Date };
}

export interface UpdateUserProfileInput {
    email?: string;
    firstName?: string;
    lastName?: string;
    emailVerified?: boolean;
}

export interface UserRepository {
    create(input: CreateUserInput): Promise<User>;
    findByEmail(email: string): Promise<User | null>;
    findById(userId: string): Promise<User | null>;
    /**
     * Sets the password. `options.emailVerified` marks the address verified (a reset link proved the
     * mailbox). Revocation is separate: call `bumpTokenVersion` (and end the sessions) first.
     */
    updatePassword(
        userId: string,
        passwordHash: string,
        passwordPolicyVersion: number,
        options?: { emailVerified?: boolean },
    ): Promise<User | null>;
    /**
     * Atomically raises `tokenVersion` by one, so every access and refresh token issued before is
     * refused from now on. Returns the new version, or null when the account does not exist.
     */
    bumpTokenVersion(userId: string): Promise<number | null>;
    updateProfile(userId: string, input: UpdateUserProfileInput): Promise<User | null>;
    setPasswordPolicyVersion(userId: string, passwordPolicyVersion: number): Promise<User | null>;
    setBlocked(userId: string, isBlocked: boolean): Promise<void>;
    // ── Admin ops ─────────────────────────────────────────────────────────────
    listPaginated(page: number, limit: number, filter?: ListUsersFilter): Promise<ListUsersResult>;
    setRoles(userId: string, roles: UserRole[]): Promise<void>;
    setLimits(userId: string, limits: UserLimits): Promise<void>;
    countAll(): Promise<number>;
    countBlocked(): Promise<number>;
    sumTokensConsumedLifetime(): Promise<number>;
    deleteById(userId: string): Promise<void>;
    incrementTokensConsumed(userId: string, tokens: number): Promise<void>;
}
