/**
 * Account tokens (SERVICE_PLANS_AND_PAYMENTS.md §2.1): random, hashed at rest, single use, expiring,
 * and a new token voids the older ones of the same purpose. The in-memory repository follows the
 * port's contract; MongoAuthTokenRepository is exercised against a real database in
 * accountBasics.e2e.test.ts.
 */
import { createHash } from "crypto";
import { describe, expect, it } from "vitest";
import { AUTH_TOKEN_TTL_MS, type AuthTokenPurpose } from "@andy-code-cat/contracts";
import type { AuthToken, AuthTokenRepository, NewAuthToken } from "../../../domain/auth/AuthToken";
import { AuthTokens, generateLinkToken, hashLinkToken } from "../AuthTokens";
import { hashEmail } from "../../email/emailAddress";

const U1 = { id: "u1", email: "u1@example.test" };
const U2 = { id: "u2", email: "u2@example.test" };
/** The accounts as they are now (an address change is a new entry). */
const accounts = new Map<string, { id: string; email: string }>([["u1", U1], ["u2", U2]]);
const load = async (id: string) => accounts.get(id) ?? null;

function memoryTokens() {
    const rows: AuthToken[] = [];
    let id = 0;
    const repository: AuthTokenRepository = {
        async replace(token: NewAuthToken, now: Date) {
            for (let i = rows.length - 1; i >= 0; i -= 1) {
                const row = rows[i]!;
                if (row.userId === token.userId && row.purpose === token.purpose && !row.usedAt) rows.splice(i, 1);
            }
            const row: AuthToken = { id: `t${++id}`, ...token, attempts: 0, createdAt: now };
            rows.push(row);
            return row;
        },
        async consume(tokenHash: string, purpose: AuthTokenPurpose, now: Date) {
            const row = rows.find((r) => r.tokenHash === tokenHash && r.purpose === purpose && !r.usedAt && r.expiresAt > now);
            if (!row) return null;
            row.usedAt = now;
            return row;
        },
        async voidUnused(userId: string, purpose?: AuthTokenPurpose) {
            const before = rows.length;
            for (let i = rows.length - 1; i >= 0; i -= 1) {
                const row = rows[i]!;
                if (row.userId === userId && (!purpose || row.purpose === purpose) && !row.usedAt) rows.splice(i, 1);
            }
            return before - rows.length;
        },
    };
    return { rows, repository };
}

function clock(start: string) {
    let now = new Date(start);
    return { now: () => now, advance: (ms: number) => { now = new Date(now.getTime() + ms); } };
}

describe("link tokens", () => {
    it("are 32 random bytes in base64url (43 characters), different every time", () => {
        const a = generateLinkToken();
        const b = generateLinkToken();
        expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
        expect(Buffer.from(a, "base64url")).toHaveLength(32);
        expect(a).not.toBe(b);
    });

    it("are stored as their sha256 only, never in clear", async () => {
        const { rows, repository } = memoryTokens();
        const issued = await new AuthTokens({ repository }).issue(U1, "verify_email");
        expect(rows).toHaveLength(1);
        expect(rows[0]!.tokenHash).toBe(createHash("sha256").update(issued.token).digest("hex"));
        expect(rows[0]!.tokenHash).toBe(hashLinkToken(issued.token));
        expect(JSON.stringify(rows)).not.toContain(issued.token);
    });
});

describe("AuthTokens", () => {
    it("expires a verification token after 24 h and a reset token after 30 min", async () => {
        const time = clock("2026-12-09T10:00:00.000Z");
        const { repository } = memoryTokens();
        const tokens = new AuthTokens({ repository, now: time.now });
        const verify = await tokens.issue(U1, "verify_email");
        const reset = await tokens.issue(U1, "password_reset");
        expect(verify.expiresAt.getTime() - time.now().getTime()).toBe(AUTH_TOKEN_TTL_MS.verify_email);
        expect(AUTH_TOKEN_TTL_MS.verify_email).toBe(24 * 3_600_000);
        expect(reset.expiresAt.getTime() - time.now().getTime()).toBe(30 * 60_000);

        time.advance(30 * 60_000);
        expect(await tokens.consume(reset.token, "password_reset", load)).toBeNull();
        expect(await tokens.consume(verify.token, "verify_email", load)).toEqual(U1);
    });

    it("refuses a verification token one millisecond past its 24 h", async () => {
        const time = clock("2026-12-09T10:00:00.000Z");
        const tokens = new AuthTokens({ repository: memoryTokens().repository, now: time.now });
        const verify = await tokens.issue(U1, "verify_email");
        time.advance(AUTH_TOKEN_TTL_MS.verify_email);
        expect(await tokens.consume(verify.token, "verify_email", load)).toBeNull();
    });

    it("accepts a token once", async () => {
        const tokens = new AuthTokens({ repository: memoryTokens().repository });
        const issued = await tokens.issue(U1, "password_reset");
        expect(await tokens.consume(issued.token, "password_reset", load)).toEqual(U1);
        expect(await tokens.consume(issued.token, "password_reset", load)).toBeNull();
    });

    it("refuses a token of another purpose, an unknown token and a tampered one", async () => {
        const tokens = new AuthTokens({ repository: memoryTokens().repository });
        const issued = await tokens.issue(U1, "verify_email");
        expect(await tokens.consume(issued.token, "password_reset", load)).toBeNull();
        expect(await tokens.consume(generateLinkToken(), "verify_email", load)).toBeNull();
        expect(await tokens.consume(`${issued.token.slice(0, -1)}${issued.token.endsWith("A") ? "B" : "A"}`, "verify_email", load)).toBeNull();
        expect(await tokens.consume(issued.token, "verify_email", load)).toEqual(U1);
    });

    it("voids the older token of the same purpose when a new one is issued, not the other purpose's", async () => {
        const tokens = new AuthTokens({ repository: memoryTokens().repository });
        const first = await tokens.issue(U1, "password_reset");
        const verify = await tokens.issue(U1, "verify_email");
        const second = await tokens.issue(U1, "password_reset");
        expect(await tokens.consume(first.token, "password_reset", load)).toBeNull();
        expect(await tokens.consume(second.token, "password_reset", load)).toEqual(U1);
        expect(await tokens.consume(verify.token, "verify_email", load)).toEqual(U1);
    });

    it("does not void another account's tokens", async () => {
        const tokens = new AuthTokens({ repository: memoryTokens().repository });
        const mine = await tokens.issue(U1, "password_reset");
        await tokens.issue(U2, "password_reset");
        expect(await tokens.consume(mine.token, "password_reset", load)).toEqual(U1);
    });

    it("binds a token to the address it was mailed to: refused once the account's address differs", async () => {
        const { rows, repository } = memoryTokens();
        const tokens = new AuthTokens({ repository });
        const issued = await tokens.issue(U1, "password_reset");
        expect(rows[0]!.emailHash).toBe(hashEmail("U1@example.test"));
        const moved = async (id: string) => (id === "u1" ? { id: "u1", email: "new-u1@example.test" } : null);
        expect(await tokens.consume(issued.token, "password_reset", moved)).toBeNull();
        // Spent by the refused attempt: it does not come back when the address does.
        expect(await tokens.consume(issued.token, "password_reset", load)).toBeNull();
    });

    it("refuses a token whose account is gone", async () => {
        const tokens = new AuthTokens({ repository: memoryTokens().repository });
        const issued = await tokens.issue(U1, "verify_email");
        expect(await tokens.consume(issued.token, "verify_email", async () => null)).toBeNull();
    });
});
