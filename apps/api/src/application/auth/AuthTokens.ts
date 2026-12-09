import { createHash, randomBytes } from "crypto";
import { AUTH_TOKEN_TTL_MS, type AuthTokenPurpose } from "@andy-code-cat/contracts";
import type { AuthTokenRepository } from "../../domain/auth/AuthToken";
import { hashEmail } from "../email/emailAddress";

/** The account a token is issued to: its id, and the address the link is mailed to. */
export interface TokenAccount {
    id: string;
    email: string;
}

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
 * the account's older unused token of the same purpose; consuming one is atomic; a token is bound to
 * the address it was mailed to and refused once the account's address differs.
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

    async issue(account: TokenAccount, purpose: AuthTokenPurpose): Promise<IssuedToken> {
        const now = this.now();
        const token = (this.deps.generate ?? generateLinkToken)();
        const expiresAt = new Date(now.getTime() + AUTH_TOKEN_TTL_MS[purpose]);
        const stored = await this.deps.repository.replace({
            userId: account.id,
            purpose,
            tokenHash: hashLinkToken(token),
            emailHash: hashEmail(account.email),
            expiresAt,
        }, now);
        return { token, id: stored.id, expiresAt };
    }

    /**
     * Spends the token and returns its account, loaded with `loadAccount`, when the token is known,
     * unused, unexpired, of this purpose, and the account still has the address it was mailed to;
     * null otherwise (the token is spent either way once found).
     */
    async consume<A extends TokenAccount>(
        token: string,
        purpose: AuthTokenPurpose,
        loadAccount: (userId: string) => Promise<A | null>,
    ): Promise<A | null> {
        const consumed = await this.deps.repository.consume(hashLinkToken(token), purpose, this.now());
        if (!consumed) return null;
        const account = await loadAccount(consumed.userId);
        if (!account || account.id !== consumed.userId || hashEmail(account.email) !== consumed.emailHash) return null;
        return account;
    }

    /** Voids the account's unused tokens of a purpose, or of every purpose. */
    async voidUnused(userId: string, purpose?: AuthTokenPurpose): Promise<void> {
        await this.deps.repository.voidUnused(userId, purpose);
    }
}
