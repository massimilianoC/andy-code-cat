/**
 * Answers that reveal nothing (SERVICE_PLANS_AND_PAYMENTS.md §2.2, §2.3, §2.5): registration, the
 * verification resend and the reset request answer the same for a new, a known and an unknown
 * address, and spend the same work on the password; sign-in compares a password for an unknown
 * address too, refuses a blocked account before issuing tokens, and reads the verification switch.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../config", () => ({
    env: {
        JWT_ACCESS_SECRET: "test-access-secret-0123456789",
        JWT_REFRESH_SECRET: "test-refresh-secret-0123456789",
        JWT_ACCESS_TTL: "2h",
        JWT_REFRESH_TTL: "30d",
        LLM_DEFAULT_PROVIDER: "openrouter",
        authBypassEmailVerification: false,
    },
}));

// Fast stand-ins for bcrypt, spied so each path's password work can be counted.
vi.mock("../../../infra/security/password", () => ({
    hashPassword: vi.fn(async (raw: string) => `hashed:${raw}`),
    verifyPassword: vi.fn(async (raw: string, hash: string) => hash === `hashed:${raw}`),
    verifyPasswordForUnknownAccount: vi.fn(async () => false),
}));

import { ACCOUNT_ERROR_CODES } from "@andy-code-cat/contracts";
import { RegisterUser } from "../../use-cases/RegisterUser";
import { LoginUser } from "../../use-cases/LoginUser";
import { RefreshSession } from "../../use-cases/RefreshSession";
import { RequestPasswordReset, ResendVerificationEmail } from "../AccountEmailRequests";
import { accountMailWork } from "../AfterAnswer";
import { platformEmailVerificationPolicy } from "../EmailVerificationPolicy";
import * as password from "../../../infra/security/password";
import type { User } from "../../../domain/entities/User";
import type { UserRepository } from "../../../domain/repositories/UserRepository";
import type { ProjectRepository } from "../../../domain/repositories/ProjectRepository";
import type { SessionRepository } from "../../../domain/repositories/SessionRepository";

const PASSWORD = "Str0ng!Passw0rd#2026";

function account(overrides: Partial<User> = {}): User {
    return {
        id: "507f1f77bcf86cd799439011",
        email: "known@example.test",
        passwordHash: `hashed:${PASSWORD}`,
        passwordPolicyVersion: 2,
        emailVerified: true,
        isBlocked: false,
        roles: ["user"],
        createdAt: new Date(),
        ...overrides,
    };
}

function users(existing: User[] = []) {
    const created: unknown[] = [];
    const repo = {
        findByEmail: vi.fn(async (email: string) => existing.find((u) => u.email === email.toLowerCase()) ?? null),
        findById: vi.fn(async (id: string) => existing.find((u) => u.id === id) ?? null),
        create: vi.fn(async (input: { email: string; emailVerified: boolean }) => {
            created.push(input);
            return account({ id: "507f1f77bcf86cd799439099", email: input.email, emailVerified: input.emailVerified });
        }),
    } as unknown as UserRepository;
    return { repo, created };
}

function mails() {
    return {
        sendVerification: vi.fn(async () => true),
        sendSignupExisting: vi.fn(async () => true),
        sendPasswordReset: vi.fn(async () => true),
    };
}

beforeEach(() => vi.clearAllMocks());

describe("registration answers the same for a new and a known address", () => {
    it("a new address gets the account and the verification e-mail", async () => {
        const { repo, created } = users();
        const emails = mails();
        const answer = await new RegisterUser(repo, emails, false).execute({ email: "New@Example.test", password: PASSWORD });
        expect(answer).toEqual({ accepted: true });
        expect(created).toEqual([expect.objectContaining({ email: "new@example.test", emailVerified: false })]);
        // The mail is queued after the answer.
        expect(emails.sendVerification).not.toHaveBeenCalled();
        await accountMailWork.idle();
        expect(emails.sendVerification).toHaveBeenCalledTimes(1);
        expect(emails.sendSignupExisting).not.toHaveBeenCalled();
    });

    it("a known address gets the same answer, no account, and the 'someone tried to register' e-mail", async () => {
        const known = account();
        const { repo, created } = users([known]);
        const emails = mails();
        const answer = await new RegisterUser(repo, emails, false).execute({ email: "KNOWN@example.test", password: PASSWORD });
        expect(answer).toEqual({ accepted: true });
        expect(created).toEqual([]);
        await accountMailWork.idle();
        expect(emails.sendSignupExisting).toHaveBeenCalledWith(known);
        expect(emails.sendVerification).not.toHaveBeenCalled();
    });

    it("hashes the password on both paths, so a known address takes as long as a new one", async () => {
        await new RegisterUser(users().repo, mails(), false).execute({ email: "new@example.test", password: PASSWORD });
        await new RegisterUser(users([account()]).repo, mails(), false).execute({ email: "known@example.test", password: PASSWORD });
        expect(password.hashPassword).toHaveBeenCalledTimes(2);
    });

    it("a honeypot gets the same answer and nothing is created or sent", async () => {
        const { repo, created } = users();
        const emails = mails();
        expect(await new RegisterUser(repo, emails, false).execute({ email: "bot@example.test", password: PASSWORD, hp: "https://spam.example" }))
            .toEqual({ accepted: true });
        await accountMailWork.idle();
        expect(created).toEqual([]);
        expect(emails.sendVerification).not.toHaveBeenCalled();
    });

    it("a mail that cannot be queued does not change the answer", async () => {
        const emails = { ...mails(), sendSignupExisting: vi.fn(async () => { throw new Error("outbox down"); }) };
        const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
        expect(await new RegisterUser(users([account()]).repo, emails, false).execute({ email: "known@example.test", password: PASSWORD }))
            .toEqual({ accepted: true });
        await accountMailWork.idle();
        expect(logged).toHaveBeenCalledWith("[auth] account e-mail not queued", { error: "outbox down" });
        expect(JSON.stringify(logged.mock.calls)).not.toContain("known@example.test");
    });

    it("the development override creates the account verified and sends no verification", async () => {
        const { repo, created } = users();
        const emails = mails();
        await new RegisterUser(repo, emails, true).execute({ email: "dev@example.test", password: PASSWORD });
        await accountMailWork.idle();
        expect(created).toEqual([expect.objectContaining({ emailVerified: true })]);
        expect(emails.sendVerification).not.toHaveBeenCalled();
    });
});

describe("verification resend and reset request answer the same for any address", () => {
    const cases: Array<[string, User[], boolean, boolean]> = [
        // label, accounts, resend mails?, reset mails?
        ["an unknown address", [], false, false],
        ["an unverified account", [account({ emailVerified: false })], true, true],
        ["a verified account", [account()], false, true],
        ["a blocked account", [account({ emailVerified: false, isBlocked: true })], false, false],
    ];
    for (const [label, accounts, resendMails, resetMails] of cases) {
        it(`${label}: 'accepted', mails only when they make sense`, async () => {
            const emails = mails();
            const { repo } = users(accounts);
            expect(await new ResendVerificationEmail({ users: repo, emails }).execute({ email: "known@example.test" })).toEqual({ accepted: true });
            expect(await new RequestPasswordReset({ users: repo, emails }).execute({ email: "known@example.test" })).toEqual({ accepted: true });
            // Answered before the account is even looked up: the work runs after the answer.
            expect(repo.findByEmail).not.toHaveBeenCalled();
            await accountMailWork.idle();
            expect(emails.sendVerification).toHaveBeenCalledTimes(resendMails ? 1 : 0);
            expect(emails.sendPasswordReset).toHaveBeenCalledTimes(resetMails ? 1 : 0);
        });
    }
});

describe("work after the answer", () => {
    it("a failure is logged without the address and the answer is already given", async () => {
        const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
        const emails = { ...mails(), sendPasswordReset: vi.fn(async () => { throw new Error("outbox down"); }) };
        expect(await new RequestPasswordReset({ users: users([account()]).repo, emails }).execute({ email: "known@example.test" }))
            .toEqual({ accepted: true });
        await accountMailWork.idle();
        expect(emails.sendPasswordReset).toHaveBeenCalledTimes(1);
        expect(logged).toHaveBeenCalledWith("[auth] account e-mail not queued", { error: "outbox down" });
        expect(JSON.stringify(logged.mock.calls)).not.toContain("known@example.test");
        logged.mockRestore();
    });
});

describe("sign-in", () => {
    function login(existing: User[], required = true) {
        const sessionCreate = vi.fn(async (input: Record<string, unknown>) => ({ id: "s1", ...input }));
        const loginUser = new LoginUser(
            users(existing).repo,
            { listForUser: vi.fn(async () => []) } as unknown as ProjectRepository,
            { create: sessionCreate } as unknown as SessionRepository,
            { isRequired: async () => required },
        );
        return { loginUser, sessionCreate };
    }

    it("compares a password for an unknown address too, and answers like a wrong password", async () => {
        const { loginUser } = login([account()]);
        const unknown = await loginUser.execute({ email: "nobody@example.test", password: PASSWORD }).catch((error: unknown) => error);
        const wrong = await loginUser.execute({ email: "known@example.test", password: "Wrong!Passw0rd-1" }).catch((error: unknown) => error);
        expect(password.verifyPasswordForUnknownAccount).toHaveBeenCalledTimes(1);
        expect(password.verifyPassword).toHaveBeenCalledTimes(1);
        expect(unknown).toMatchObject({ statusCode: 401, message: "Invalid credentials" });
        expect(wrong).toMatchObject({ statusCode: 401, message: "Invalid credentials" });
    });

    it("refuses a blocked account with the right password, before any token or session", async () => {
        const { loginUser, sessionCreate } = login([account({ isBlocked: true })]);
        await expect(loginUser.execute({ email: "known@example.test", password: PASSWORD }))
            .rejects.toMatchObject({ statusCode: 403, code: ACCOUNT_ERROR_CODES.accountSuspended });
        expect(sessionCreate).not.toHaveBeenCalled();
    });

    it("refuses an unverified account while verification is required, with a code the page acts on", async () => {
        const { loginUser, sessionCreate } = login([account({ emailVerified: false })], true);
        await expect(loginUser.execute({ email: "known@example.test", password: PASSWORD }))
            .rejects.toMatchObject({ statusCode: 403, code: ACCOUNT_ERROR_CODES.emailNotVerified });
        expect(sessionCreate).not.toHaveBeenCalled();
    });

    it("lets an unverified account in when the switch is off", async () => {
        const { loginUser } = login([account({ emailVerified: false })], false);
        const result = await loginUser.execute({ email: "known@example.test", password: PASSWORD });
        expect(result.accessToken).toBeTruthy();
        expect(result.emailVerificationRequired).toBe(true);
    });

    it("refresh refuses an unverified account only while the switch is on", async () => {
        const user = account({ emailVerified: false });
        const { signRefreshToken } = await import("../../../infra/security/jwt");
        const refreshToken = signRefreshToken({ sub: user.id, sid: "sid-1" });
        const sessions = {
            findActiveByTokenId: vi.fn(async () => ({ id: "s1", userId: user.id, tokenId: "sid-1", refreshTokenHash: `hashed:${refreshToken}`, expiresAt: new Date(Date.now() + 60_000) })),
            updateRefreshToken: vi.fn(async () => ({ id: "s1" })),
        } as unknown as SessionRepository;
        await expect(new RefreshSession(sessions, users([user]).repo, { isRequired: async () => true }).execute(refreshToken))
            .rejects.toMatchObject({ statusCode: 403, code: ACCOUNT_ERROR_CODES.emailNotVerified });
        await expect(new RefreshSession(sessions, users([user]).repo, { isRequired: async () => false }).execute(refreshToken))
            .resolves.toMatchObject({ emailVerificationRequired: true });
    });
});

describe("the verification switch", () => {
    it("reads PlatformConfig.emailVerificationRequired, requires it when nothing is stored, and yields to the development override", async () => {
        const stored = (value: boolean | null) => ({ get: async () => (value === null ? null : { emailVerificationRequired: value }) as never });
        expect(await platformEmailVerificationPolicy({ config: stored(null), devBypass: false }).isRequired()).toBe(true);
        expect(await platformEmailVerificationPolicy({ config: stored(true), devBypass: false }).isRequired()).toBe(true);
        expect(await platformEmailVerificationPolicy({ config: stored(false), devBypass: false }).isRequired()).toBe(false);
        expect(await platformEmailVerificationPolicy({ config: stored(true), devBypass: true }).isRequired()).toBe(false);
    });
});
