import { createHash, randomBytes } from "crypto";
import { AUTH_TOKEN_TTL_MS, type AuthTokenPurpose } from "@andy-code-cat/contracts";
import type { AuthTokenRepository } from "../../domain/auth/AuthToken";

/** 32 random bytes, base64url: what travels in the link's fragment. */
export function generateLinkToken(): string {
    return randomBytes(32).toString("base64url");
}

/** sha256 (hex) of a link token: the only form ever stored. */
export function hashLinkToken(token: string): string {
    return createHash("sha256").update(token, "utf8").digest("hex");
}

export interface IssuedToken {
    /** The token in clear: put in the e-mail link, never stored or logged. */
    token: string;
    /** Id of the stored record (a safe idempotency key for the e-mail). */
    id: string;
    expiresAt: Date;
}

/**
 * Single-use, expiring, hashed account tokens (SERVICE_PLANS_AND_PAYMENTS.md §2.1). Issuing one voids
 * the account's older unused tokens of the same purpose; consuming one is atomic.
 */
export class AuthTokens {
    constructor(private readonly deps: {
        repository: AuthTokenRepository;
        now?: () => Date;
        generate?: () => string;
    }) { }

    private now(): Date {
        return this.deps.now?.() ?? new Date();
    }

    async issue(userId: string, purpose: AuthTokenPurpose): Promise<IssuedToken> {
        const now = this.now();
        const token = (this.deps.generate ?? generateLinkToken)();
        const expiresAt = new Date(now.getTime() + AUTH_TOKEN_TTL_MS[purpose]);
        const stored = await this.deps.repository.replace({ userId, purpose, tokenHash: hashLinkToken(token), expiresAt }, now);
        return { token, id: stored.id, expiresAt };
    }

    /** The account the token belongs to, or null for an unknown, used, expired or other-purpose token. */
    async consume(token: string, purpose: AuthTokenPurpose): Promise<string | null> {
        const consumed = await this.deps.repository.consume(hashLinkToken(token), purpose, this.now());
        return consumed?.userId ?? null;
    }

    async voidUnused(userId: string, purpose: AuthTokenPurpose): Promise<void> {
        await this.deps.repository.voidUnused(userId, purpose);
    }
}
