import type { AuthTokenPurpose } from "@andy-code-cat/contracts";

/**
 * A single-use account token (SERVICE_PLANS_AND_PAYMENTS.md §2.1): e-mail verification or password
 * reset. Only the sha256 of the token is stored; the token itself exists in the e-mail and in the
 * browser that opens the link, nowhere else.
 */
export interface AuthToken {
    id: string;
    userId: string;
    purpose: AuthTokenPurpose;
    /** sha256 (hex) of the token. */
    tokenHash: string;
    expiresAt: Date;
    /** Set once, atomically, when the token is used; a used token is never accepted again. */
    usedAt?: Date;
    /** Wrong attempts (one-time codes, SP2); link tokens keep 0. */
    attempts: number;
    createdAt: Date;
}

export interface NewAuthToken {
    userId: string;
    purpose: AuthTokenPurpose;
    tokenHash: string;
    expiresAt: Date;
}

export interface AuthTokenRepository {
    /** Stores the token after removing the account's unused tokens of the same purpose (they are void). */
    replace(token: NewAuthToken, now: Date): Promise<AuthToken>;
    /**
     * Marks the token used and returns it, in one atomic step, when it exists, has this purpose, is
     * unused and has not expired; null otherwise (two concurrent uses: exactly one wins).
     */
    consume(tokenHash: string, purpose: AuthTokenPurpose, now: Date): Promise<AuthToken | null>;
    /** Removes the account's unused tokens of a purpose (e.g. other reset links after a reset). */
    voidUnused(userId: string, purpose: AuthTokenPurpose): Promise<number>;
}
