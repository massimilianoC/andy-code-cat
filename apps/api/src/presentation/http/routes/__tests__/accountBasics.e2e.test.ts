/**
 * Account basics end to end (SERVICE_PLANS_AND_PAYMENTS.md §2, phase SP1), real app (createApp) and
 * MongoMemoryServer, with a mail transport configured so account e-mails are queued (nothing is sent:
 * no drainer runs in the api process; the test drains with a recording transport where it needs to).
 * Each request sends its own X-Forwarded-For so the per-IP limits of one case do not touch another.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import jwt from "jsonwebtoken";
import { ObjectId, type Db } from "mongodb";
import type { Express } from "express";

const ACCESS_SECRET = "test-access-secret-min-32-chars-!!xyz";
process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = ACCESS_SECRET;
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-min-32-chars-!!xy";
process.env.EXPORT_JWT_SECRET = "test-export-secret-min-32-chars-!!xyz";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/placeholder";
process.env.STORAGE_ADAPTER = "local";
process.env.AUTH_BYPASS_EMAIL_VERIFICATION = "false";
process.env.CORS_ORIGIN = "https://app.example.test";
process.env.MAIL_TRANSPORT = "smtp";
process.env.SMTP_HOST = "smtp.example.test";
process.env.SMTP_USER = "noreply@example.test";
process.env.SMTP_PASS = "placeholder-not-a-secret";
process.env.SMTP_FROM = "noreply@example.test";

const PASSWORD = "Str0ng!Passw0rd-xyz";
const NEW_PASSWORD = "N3w!Passw0rd-after-reset";

let mongod: MongoMemoryServer;
let app: Express;
let db: Db;
let ipCounter = 0;
/** A fresh client address for each case. */
const nextIp = () => `198.51.100.${++ipCounter}`;

/** Every console line of the run, and every token read from a mail, to prove no token is ever logged. */
const logged: string[] = [];
const seenTokens = new Set<string>();

/** A POST, then the mail work it scheduled after its answer (registration, resend, reset request). */
async function post(path: string, body: unknown, ip: string, headers: Record<string, string> = {}) {
    const answer = await request(app).post(path).set({ "X-Forwarded-For": ip, ...headers }).send(body as object);
    const { accountMailWork } = await import("../../../../application/auth/AfterAnswer");
    await accountMailWork.idle();
    return answer;
}

/** GET behind authMiddleware: 200 with a live access token, 401 SESSION_REVOKED with a revoked one. */
function profile(accessToken: string, ip: string) {
    return request(app).get("/v1/users/me/profile").set({ "X-Forwarded-For": ip, Authorization: `Bearer ${accessToken}` });
}

/** An unverified-or-verified account with a known password, inserted directly. */
async function seedAccount(email: string, extra: Record<string, unknown> = {}): Promise<ObjectId> {
    const { hashPassword } = await import("../../../../infra/security/password");
    const _id = new ObjectId();
    await db.collection("users").insertOne({
        _id, email, passwordHash: await hashPassword(PASSWORD), passwordPolicyVersion: 2,
        emailVerified: true, isBlocked: false, roles: ["user"], createdAt: new Date(), ...extra,
    });
    return _id;
}

/** Two live sessions of one account (two devices). */
async function twoSessions(email: string, ip: string): Promise<Array<{ accessToken: string; refreshToken: string }>> {
    const sessions = [];
    for (let i = 0; i < 2; i += 1) {
        const login = await post("/v1/auth/login", { email, password: PASSWORD }, ip);
        expect(login.status).toBe(200);
        expect((await profile(login.body.accessToken, ip)).status).toBe(200);
        sessions.push({ accessToken: login.body.accessToken as string, refreshToken: login.body.refreshToken as string });
    }
    return sessions;
}

/** Every access token and every refresh token of the sessions is refused. */
async function expectRevoked(sessions: Array<{ accessToken: string; refreshToken: string }>, ip: string) {
    for (const session of sessions) {
        const access = await profile(session.accessToken, ip);
        expect(access.status).toBe(401);
        expect(access.body.code).toBe("SESSION_REVOKED");
        const refresh = await post("/v1/auth/refresh", { refreshToken: session.refreshToken }, ip);
        expect(refresh.status).toBe(401);
        expect(refresh.body.accessToken).toBeUndefined();
    }
}

async function outboxFor(email: string) {
    const { hashEmail } = await import("../../../../application/email/emailAddress");
    return db.collection("email_outbox").find({ toHash: hashEmail(email) }).sort({ createdAt: 1 }).toArray();
}

/** The token of the latest mail of a kind, read from the queued body (the only place it exists). */
async function tokenFromMail(email: string, type: string): Promise<string> {
    const mails = (await outboxFor(email)).filter((mail) => mail.type === type);
    const text = String(mails[mails.length - 1]?.message?.text ?? "");
    const match = /#t=([A-Za-z0-9_-]+)/.exec(text);
    if (!match) throw new Error(`no ${type} link for ${email}`);
    seenTokens.add(match[1]!);
    return match[1]!;
}

describe("account basics (SP1)", () => {
    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        process.env.MONGODB_URI = mongod.getUri();
        for (const level of ["log", "info", "warn", "error"] as const) {
            const original = console[level].bind(console);
            vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
                logged.push(args.map((arg) => (typeof arg === "string" ? arg : JSON.stringify(arg))).join(" "));
                if (level === "error") original(...args);
            });
        }
        const { createApp } = await import("../../../../app");
        const { getDb } = await import("../../../../infra/db/mongo");
        const { ensureDatabaseIndexes } = await import("../../../../infra/db/ensureDatabaseIndexes");
        db = await getDb();
        await ensureDatabaseIndexes(db);
        app = createApp();
    });

    afterAll(async () => {
        vi.restoreAllMocks();
        const { closeDb } = await import("../../../../infra/db/mongo");
        await closeDb();
        await mongod?.stop();
    });

    afterEach(async () => {
        await db.collection("platform_config").deleteMany({});
    });

    it("signs up, refuses sign-in until verified, verifies once, then signs in", async () => {
        const ip = nextIp();
        const email = "ada@example.test";
        const signup = await post("/v1/auth/register", { email, password: PASSWORD, firstName: "Ada" }, ip);
        expect(signup.status).toBe(202);
        expect(signup.body).toEqual({ accepted: true });

        const user = await db.collection("users").findOne({ email });
        expect(user).toMatchObject({ emailVerified: false });

        const [mail] = await outboxFor(email);
        expect(mail).toMatchObject({ type: "account_verify_email", priorityRank: 0, status: "queued", ownerUserId: user!._id.toHexString() });
        expect(mail!.secretExpiresAt).toBeInstanceOf(Date);
        expect(mail!.message.text).toMatch(/https:\/\/app\.example\.test\/register\/verify#t=[A-Za-z0-9_-]{43}/);
        const token = await tokenFromMail(email, "account_verify_email");

        // The token exists only in the queued body: the token store holds its hash.
        const stored = await db.collection("auth_tokens").find({ userId: user!._id.toHexString() }).toArray();
        expect(stored).toHaveLength(1);
        expect(stored[0]).toMatchObject({ purpose: "verify_email", attempts: 0 });
        expect(JSON.stringify(stored)).not.toContain(token);
        expect(mail!.idempotencyKey).not.toContain(token);

        const before = await post("/v1/auth/login", { email, password: PASSWORD }, ip);
        expect(before.status).toBe(403);
        expect(before.body.code).toBe("EMAIL_NOT_VERIFIED");
        expect(before.body.accessToken).toBeUndefined();

        const verified = await post("/v1/auth/verify-email", { token }, ip);
        expect(verified.status).toBe(200);
        expect(verified.body).toEqual({ verified: true });
        const again = await post("/v1/auth/verify-email", { token }, ip);
        expect(again.status).toBe(400);
        expect(again.body.code).toBe("TOKEN_INVALID");
        expect((await post("/v1/auth/verify-email", { token: "x".repeat(43) }, ip)).body.code).toBe("TOKEN_INVALID");
        expect((await post("/v1/auth/verify-email", { token: "short" }, ip)).body.code).toBe("TOKEN_INVALID");

        const after = await post("/v1/auth/login", { email, password: PASSWORD }, ip);
        expect(after.status).toBe(200);
        expect(after.body.accessToken).toBeTruthy();
    });

    it("answers a known address exactly like a new one, and tells the owner by e-mail once a day", async () => {
        const ip = nextIp();
        const email = "known-owner@example.test";
        const first = await post("/v1/auth/register", { email, password: PASSWORD }, ip);
        const second = await post("/v1/auth/register", { email: email.toUpperCase(), password: "An0ther!Passw0rd-z" }, ip);
        const third = await post("/v1/auth/register", { email, password: "An0ther!Passw0rd-z" }, ip);
        for (const answer of [second, third]) {
            expect(answer.status).toBe(first.status);
            expect(answer.body).toEqual(first.body);
        }
        expect(await db.collection("users").countDocuments({ email })).toBe(1);
        const kinds = (await outboxFor(email)).map((mail) => [mail.type, mail.priorityRank]);
        expect(kinds).toEqual([["account_verify_email", 0], ["account_signup_existing", 0]]);
        // The original password stays: the second registration changed nothing.
        const owner = await db.collection("users").findOne({ email });
        const { verifyPassword } = await import("../../../../infra/security/password");
        expect(await verifyPassword(PASSWORD, owner!.passwordHash)).toBe(true);
    });

    it("answers resend and reset requests the same for a known and an unknown address", async () => {
        const ip = nextIp();
        await post("/v1/auth/register", { email: "resend-me@example.test", password: PASSWORD }, ip);
        for (const path of ["/v1/auth/verify-email/resend", "/v1/auth/password-reset/request"]) {
            const known = await post(path, { email: "resend-me@example.test" }, ip);
            const unknown = await post(path, { email: "nobody-here@example.test" }, ip);
            expect(known.status).toBe(202);
            expect(unknown.status).toBe(202);
            expect(unknown.body).toEqual(known.body);
        }
        const kinds = (await outboxFor("resend-me@example.test")).map((mail) => mail.type);
        expect(kinds).toEqual(["account_verify_email", "account_verify_email", "account_password_reset"]);
        expect(await outboxFor("nobody-here@example.test")).toEqual([]);

        // A resend voids the first link.
        const userId = (await db.collection("users").findOne({ email: "resend-me@example.test" }))!._id.toHexString();
        expect(await db.collection("auth_tokens").countDocuments({ userId, purpose: "verify_email" })).toBe(1);
    });

    it("answers an unknown address at sign-in like a wrong password", async () => {
        const ip = nextIp();
        await post("/v1/auth/register", { email: "timing@example.test", password: PASSWORD }, ip);
        const wrong = await post("/v1/auth/login", { email: "timing@example.test", password: "Wrong!Passw0rd-1" }, ip);
        const unknown = await post("/v1/auth/login", { email: "no-account@example.test", password: "Wrong!Passw0rd-1" }, ip);
        expect(unknown.status).toBe(401);
        expect(unknown.status).toBe(wrong.status);
        expect(unknown.body).toEqual(wrong.body);
    });

    it("resets the password once, revokes both sessions' access and refresh tokens, verifies the address", async () => {
        const ip = nextIp();
        const email = "reset@example.test";
        const userId = await seedAccount(email, { emailVerified: false });
        // Switch off for this case: the account signs in unverified, holds two sessions.
        await db.collection("platform_config").insertOne({ _id: "global" as never, emailVerificationRequired: false, registrationOpen: true });
        const sessions = await twoSessions(email, ip);
        expect(await db.collection("sessions").countDocuments({ userId })).toBe(2);

        expect((await post("/v1/auth/password-reset/request", { email }, ip)).status).toBe(202);
        const token = await tokenFromMail(email, "account_password_reset");
        expect((await outboxFor(email)).at(-1)).toMatchObject({ type: "account_password_reset", priorityRank: 0 });

        const weak = await post("/v1/auth/password-reset/confirm", { token, newPassword: "short" }, ip);
        expect(weak.status).toBe(400);
        expect(weak.body.code).toBe("VALIDATION_ERROR");

        const confirmed = await post("/v1/auth/password-reset/confirm", { token, newPassword: NEW_PASSWORD }, ip);
        expect(confirmed.status).toBe(200);
        expect(confirmed.body).toEqual({ reauthRequired: true });
        const replay = await post("/v1/auth/password-reset/confirm", { token, newPassword: "An0ther!Passw0rd-z" }, ip);
        expect(replay.status).toBe(400);
        expect(replay.body.code).toBe("TOKEN_INVALID");

        expect(await db.collection("sessions").countDocuments({ userId })).toBe(0);
        await expectRevoked(sessions, ip);

        const user = await db.collection("users").findOne({ _id: userId });
        expect(user).toMatchObject({ emailVerified: true, passwordPolicyVersion: 2, tokenVersion: 1 });
        expect((await post("/v1/auth/login", { email, password: PASSWORD }, ip)).status).toBe(401);
        const fresh = await post("/v1/auth/login", { email, password: NEW_PASSWORD }, ip);
        expect(fresh.status).toBe(200);
        // Tokens issued after the reset work, at once (no one-second blind spot).
        expect((await profile(fresh.body.accessToken, ip)).status).toBe(200);
        expect((await post("/v1/auth/refresh", { refreshToken: fresh.body.refreshToken }, ip)).status).toBe(200);

        const changed = (await outboxFor(email)).filter((mail) => mail.type === "account_password_changed");
        expect(changed).toHaveLength(1);
        expect(changed[0]).toMatchObject({ priorityRank: 0 });
        expect(await db.collection("auth_tokens").countDocuments({ userId: userId.toHexString(), purpose: "password_reset", usedAt: { $exists: false } })).toBe(0);
    });

    it("revokes both sessions' access and refresh tokens on a password change and on an admin reset", async () => {
        const ip = nextIp();
        const email = "change@example.test";
        const userId = await seedAccount(email);
        const sessions = await twoSessions(email, ip);
        const changed = await post("/v1/auth/change-password", { currentPassword: PASSWORD, newPassword: NEW_PASSWORD }, ip, {
            Authorization: `Bearer ${sessions[0]!.accessToken}`,
        });
        expect(changed.status).toBe(200);
        expect(await db.collection("sessions").countDocuments({ userId })).toBe(0);
        await expectRevoked(sessions, ip);
        expect(await db.collection("users").findOne({ _id: userId })).toMatchObject({ tokenVersion: 1 });

        const target = "admin-reset@example.test";
        const targetId = await seedAccount(target);
        const targetSessions = await twoSessions(target, ip);
        const admin = await seedAccount("root-reset@example.test", { roles: ["superadmin"] });
        const adminToken = jwt.sign({ sub: admin.toHexString(), roles: ["superadmin"] }, ACCESS_SECRET, { expiresIn: "1h" });
        const reset = await request(app).patch(`/v1/admin/users/${targetId.toHexString()}/password-reset`)
            .set("Authorization", `Bearer ${adminToken}`).send({ newPassword: NEW_PASSWORD, requireChangeOnNextLogin: false });
        expect(reset.status).toBe(200);
        await expectRevoked(targetSessions, ip);

        // A block revokes too, and unblocking does not bring the old tokens back.
        const toBlock = await seedAccount("to-block@example.test");
        const live = await twoSessions("to-block@example.test", ip);
        for (const blocked of [true, false]) {
            const answer = await request(app).patch(`/v1/admin/users/${toBlock.toHexString()}/block`)
                .set("Authorization", `Bearer ${adminToken}`).send({ blocked });
            expect(answer.status).toBe(200);
        }
        await expectRevoked(live, ip);
    });

    it("lets a refresh racing a reset mint nothing usable", async () => {
        const ip = nextIp();
        const email = "race@example.test";
        const userId = await seedAccount(email);
        const [session] = await twoSessions(email, ip);
        expect((await post("/v1/auth/password-reset/request", { email }, ip)).status).toBe(202);
        const resetToken = await tokenFromMail(email, "account_password_reset");

        const { RefreshSession } = await import("../../../../application/use-cases/RefreshSession");
        const { MongoSessionRepository } = await import("../../../../infra/repositories/MongoSessionRepository");
        const { MongoUserRepository } = await import("../../../../infra/repositories/MongoUserRepository");
        const users = new MongoUserRepository();
        const sessions = new MongoSessionRepository();
        // Worst interleaving: the refresh has found its session and read the account (old version),
        // then the reset runs to completion before the refresh mints and stores its new pair.
        const racingUsers = Object.assign(Object.create(users), {
            findById: async (id: string) => {
                const before = await users.findById(id);
                const confirmed = await post("/v1/auth/password-reset/confirm", { token: resetToken, newPassword: NEW_PASSWORD }, ip);
                expect(confirmed.status).toBe(200);
                return before;
            },
        });
        // The session store accepts the rotation even though the reset deleted the row, as if the
        // rotation had landed just before the deletion: the minted pair must still be useless.
        const racingSessions = Object.assign(Object.create(sessions), {
            updateRefreshToken: async (id: string) => ({ id, userId: userId.toHexString() }),
        });
        const raced = await new RefreshSession(racingSessions, racingUsers).execute(session!.refreshToken);
        expect(raced.accessToken).toBeTruthy();
        await expectRevoked([{ accessToken: raced.accessToken, refreshToken: raced.refreshToken }], ip);
        expect(await db.collection("users").findOne({ _id: userId })).toMatchObject({ tokenVersion: 1 });
    });

    it("lets exactly one of two concurrent confirms of the same reset link win", async () => {
        const ip = nextIp();
        const email = "twice@example.test";
        const userId = await seedAccount(email);
        expect((await post("/v1/auth/password-reset/request", { email }, ip)).status).toBe(202);
        const token = await tokenFromMail(email, "account_password_reset");
        const answers = await Promise.all([
            post("/v1/auth/password-reset/confirm", { token, newPassword: NEW_PASSWORD }, ip),
            post("/v1/auth/password-reset/confirm", { token, newPassword: "An0ther!Passw0rd-z" }, ip),
        ]);
        expect(answers.map((answer) => answer.status).sort()).toEqual([200, 400]);
        const winner = answers[0]!.status === 200 ? NEW_PASSWORD : "An0ther!Passw0rd-z";
        const { verifyPassword } = await import("../../../../infra/security/password");
        expect(await verifyPassword(winner, (await db.collection("users").findOne({ _id: userId }))!.passwordHash)).toBe(true);
        expect((await outboxFor(email)).filter((mail) => mail.type === "account_password_changed")).toHaveLength(1);
    });

    it("issues atomically: concurrent issues leave one usable token, concurrent uses let one win", async () => {
        const { MongoAuthTokenRepository } = await import("../../../../infra/repositories/MongoAuthTokenRepository");
        const { AuthTokens } = await import("../../../../application/auth/AuthTokens");
        const tokens = new AuthTokens({ repository: new MongoAuthTokenRepository() });
        const account = { id: new ObjectId().toHexString(), email: "atomic@example.test" };
        const issued = await Promise.all(Array.from({ length: 8 }, () => tokens.issue(account, "password_reset")));
        expect(new Set(issued.map((one) => one.id)).size).toBe(8);
        expect(await db.collection("auth_tokens").countDocuments({ userId: account.id, purpose: "password_reset", usedAt: { $exists: false } })).toBe(1);
        const load = async (id: string) => (id === account.id ? account : null);
        const uses = await Promise.all(issued.flatMap((one) => [tokens.consume(one.token, "password_reset", load), tokens.consume(one.token, "password_reset", load)]));
        expect(uses.filter(Boolean)).toHaveLength(1);
        // Used, the slot is free: the next issue is a new row, the used one stays until its TTL.
        await tokens.issue(account, "password_reset");
        expect(await db.collection("auth_tokens").countDocuments({ userId: account.id, purpose: "password_reset" })).toBe(2);
    });

    it("voids the links of an address that changed, and refuses a link mailed to another address", async () => {
        const ip = nextIp();
        const email = "moving@example.test";
        expect((await post("/v1/auth/register", { email, password: PASSWORD }, ip)).status).toBe(202);
        const userId = (await db.collection("users").findOne({ email }))!._id;
        const verifyToken = await tokenFromMail(email, "account_verify_email");
        expect((await post("/v1/auth/password-reset/request", { email }, ip)).status).toBe(202);
        expect(await db.collection("auth_tokens").countDocuments({ userId: userId.toHexString() })).toBe(2);

        const admin = await seedAccount("root-moving@example.test", { roles: ["superadmin"] });
        const adminToken = jwt.sign({ sub: admin.toHexString(), roles: ["superadmin"] }, ACCESS_SECRET, { expiresIn: "1h" });
        const moved = await request(app).patch(`/v1/admin/users/${userId.toHexString()}/profile`)
            .set("Authorization", `Bearer ${adminToken}`).send({ email: "moved@example.test" });
        expect(moved.status).toBe(200);
        expect(await db.collection("auth_tokens").countDocuments({ userId: userId.toHexString() })).toBe(0);
        const refused = await post("/v1/auth/verify-email", { token: verifyToken }, ip);
        expect(refused.status).toBe(400);
        expect(refused.body.code).toBe("TOKEN_INVALID");

        // The hash check holds without the voiding too: a link outstanding when the address changes
        // by any other path is refused all the same.
        expect((await post("/v1/auth/password-reset/request", { email: "moved@example.test" }, ip)).status).toBe(202);
        const resetToken = await tokenFromMail("moved@example.test", "account_password_reset");
        await db.collection("users").updateOne({ _id: userId }, { $set: { email: "elsewhere@example.test" } });
        const stale = await post("/v1/auth/password-reset/confirm", { token: resetToken, newPassword: NEW_PASSWORD }, ip);
        expect(stale.status).toBe(400);
        expect(stale.body.code).toBe("TOKEN_INVALID");
    });

    it("gives a blocked account no tokens at sign-in and no refresh, and no reset link", async () => {
        const ip = nextIp();
        const email = "blocked@example.test";
        const userId = new ObjectId();
        const { hashPassword } = await import("../../../../infra/security/password");
        await db.collection("users").insertOne({
            _id: userId, email, passwordHash: await hashPassword(PASSWORD), passwordPolicyVersion: 2,
            emailVerified: true, isBlocked: false, roles: ["user"], createdAt: new Date(),
        });
        const session = await post("/v1/auth/login", { email, password: PASSWORD }, ip);
        expect(session.status).toBe(200);

        await db.collection("users").updateOne({ _id: userId }, { $set: { isBlocked: true } });
        const login = await post("/v1/auth/login", { email, password: PASSWORD }, ip);
        expect(login.status).toBe(403);
        expect(login.body.code).toBe("ACCOUNT_SUSPENDED");
        expect(login.body.accessToken).toBeUndefined();
        expect(await db.collection("sessions").countDocuments({ userId })).toBe(1);

        const refresh = await post("/v1/auth/refresh", { refreshToken: session.body.refreshToken }, ip);
        expect(refresh.status).toBe(403);
        expect(refresh.body.accessToken).toBeUndefined();

        expect((await post("/v1/auth/password-reset/request", { email }, ip)).status).toBe(202);
        expect(await outboxFor(email)).toEqual([]);
    });

    it("limits verification resends to 3 per address and 10 per IP an hour, each endpoint on its own counters", async () => {
        const ip = nextIp();
        const resend = (email: string, from = ip) => post("/v1/auth/verify-email/resend", { email }, from);
        for (let i = 0; i < 3; i += 1) expect((await resend("limited@example.test")).status).toBe(202);
        const limited = await resend("LIMITED@example.test", nextIp());
        expect(limited.status).toBe(429);
        expect(limited.body.code).toBe("AUTH_RATE_LIMITED");
        // The reset request keeps its own counters for the same address.
        expect((await post("/v1/auth/password-reset/request", { email: "limited@example.test" }, nextIp())).status).toBe(202);

        const busy = nextIp();
        for (let i = 0; i < 10; i += 1) expect((await resend(`other-${i}@example.test`, busy)).status).toBe(202);
        expect((await resend("other-x@example.test", busy)).status).toBe(429);
    });

    it("drops a token mail's body once handed over, and expires one whose token expired before it could go", async () => {
        const ip = nextIp();
        const email = "drain@example.test";
        await post("/v1/auth/register", { email, password: PASSWORD }, ip);
        await post("/v1/auth/password-reset/request", { email }, ip);

        const { EmailOutboxDrainer } = await import("../../../../application/email/EmailOutbox");
        const { MongoEmailOutboxRepository } = await import("../../../../infra/repositories/MongoEmailOutboxRepository");
        const { MongoEmailDailySendRepository } = await import("../../../../infra/repositories/MongoEmailDailySendRepository");
        const handedOver: string[] = [];
        const drainerAt = (now: Date) => new EmailOutboxDrainer({
            outbox: new MongoEmailOutboxRepository(),
            dailySends: new MongoEmailDailySendRepository(),
            dailyCap: async () => 90,
            sender: { send: async (message) => { handedOver.push(message.subject); return {}; } },
            now: () => now,
        });
        // 31 minutes later: the reset link (30 min) expired, the verification link (24 h) did not.
        // Only this case's mails are claimable: the other cases' queued mails are pushed to tomorrow.
        const others = await db.collection("email_outbox").updateMany({ toHash: { $ne: (await outboxFor(email))[0]!.toHash }, status: "queued" }, { $set: { nextAttemptAt: new Date(Date.now() + 86_400_000) } });
        expect(others.acknowledged).toBe(true);
        await drainerAt(new Date(Date.now() + 31 * 60_000)).tick();

        const mails = await outboxFor(email);
        const verify = mails.find((mail) => mail.type === "account_verify_email")!;
        const reset = mails.find((mail) => mail.type === "account_password_reset")!;
        expect(verify).toMatchObject({ status: "sent" });
        expect(verify.message).toBeUndefined();
        expect(reset).toMatchObject({ status: "expired" });
        expect(reset.message).toBeUndefined();
        expect(handedOver).toEqual(["Andy — conferma il tuo indirizzo e-mail"]);

        // The superadmin log can filter by the new status.
        const { MongoEmailOutboxRepository: Repo } = await import("../../../../infra/repositories/MongoEmailOutboxRepository");
        expect((await new Repo().search({ status: "expired", limit: 10 })).map((item) => item.type)).toContain("account_password_reset");
    });

    it("drops a token mail's body on final failure: no manual retry of a link", async () => {
        const ip = nextIp();
        const email = "bounce@example.test";
        await post("/v1/auth/password-reset/request", { email }, ip); // unknown: nothing queued
        await post("/v1/auth/register", { email, password: PASSWORD }, ip);
        const [mail] = await outboxFor(email);
        const { MongoEmailOutboxRepository } = await import("../../../../infra/repositories/MongoEmailOutboxRepository");
        const repo = new MongoEmailOutboxRepository();
        await repo.markFailed(String(mail!._id), { code: "550", message: "mailbox unavailable" }, null, new Date());
        const failed = (await outboxFor(email))[0]!;
        expect(failed).toMatchObject({ status: "failed" });
        expect(failed.message).toBeUndefined();
        expect(await repo.requeueFailed(String(mail!._id), new Date())).toBe(false);
    });

    it("reads PlatformConfig.emailVerificationRequired at sign-in; the superadmin's manual verification still works", async () => {
        const ip = nextIp();
        const email = "manual@example.test";
        await post("/v1/auth/register", { email, password: PASSWORD }, ip);
        expect((await post("/v1/auth/login", { email, password: PASSWORD }, ip)).body.code).toBe("EMAIL_NOT_VERIFIED");

        await db.collection("platform_config").insertOne({ _id: "global" as never, emailVerificationRequired: false, registrationOpen: true });
        expect((await post("/v1/auth/login", { email, password: PASSWORD }, ip)).status).toBe(200);
        await db.collection("platform_config").updateOne({ _id: "global" as never }, { $set: { emailVerificationRequired: true } });
        expect((await post("/v1/auth/login", { email, password: PASSWORD }, ip)).status).toBe(403);

        const admin = new ObjectId();
        await db.collection("users").insertOne({ _id: admin, email: "root@example.test", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["superadmin"], createdAt: new Date() });
        const adminToken = jwt.sign({ sub: admin.toHexString(), roles: ["superadmin"] }, ACCESS_SECRET, { expiresIn: "1h" });
        const userId = (await db.collection("users").findOne({ email }))!._id.toHexString();
        const marked = await request(app).patch(`/v1/admin/users/${userId}/profile`).set("Authorization", `Bearer ${adminToken}`).send({ emailVerified: true });
        expect(marked.status).toBe(200);
        expect((await post("/v1/auth/login", { email, password: PASSWORD }, ip)).status).toBe(200);
    });

    it("adopts the installation's earlier behaviour once, then the stored switch rules", async () => {
        const { MongoPlatformConfigRepository } = await import("../../../../infra/repositories/MongoPlatformConfigRepository");
        const repo = new MongoPlatformConfigRepository();
        // No document: nothing to adopt, the default (required) applies.
        expect(await repo.adoptEmailVerificationSwitch(false)).toBe(false);
        expect(await repo.get()).toBeNull();
        // A document written before SP1, with the inert value false, on an installation that required verification.
        await db.collection("platform_config").insertOne({ _id: "global" as never, emailVerificationRequired: false, registrationOpen: true });
        expect(await repo.adoptEmailVerificationSwitch(true)).toBe(true);
        expect((await repo.get())!.emailVerificationRequired).toBe(true);
        // Once only: the superadmin's later choice is never overwritten.
        await repo.upsert({ emailVerificationRequired: false });
        expect(await repo.adoptEmailVerificationSwitch(true)).toBe(false);
        expect((await repo.get())!.emailVerificationRequired).toBe(false);
    });

    it("creates the config on first save with the default switch on (no $set/$setOnInsert conflict)", async () => {
        const { MongoPlatformConfigRepository } = await import("../../../../infra/repositories/MongoPlatformConfigRepository");
        const repo = new MongoPlatformConfigRepository();
        expect((await repo.upsert({ registrationOpen: false })).emailVerificationRequired).toBe(true);
        await db.collection("platform_config").deleteMany({});
        expect((await repo.upsert({ emailVerificationRequired: false })).emailVerificationRequired).toBe(false);
    });

    it("asks for the current terms at sign-up only while enforced; existing accounts sign in as before (B4a)", async () => {
        const ip = nextIp();
        const TERMS = { termsVersion: "t-2026-12", termsUrl: "https://example.test/terms", privacyVersion: "p-2026-12", privacyUrl: "https://example.test/privacy" };

        // Off (no section): versions are not needed and nothing is recorded.
        expect((await post("/v1/auth/register", { email: "terms-off@example.test", password: PASSWORD }, ip)).status).toBe(202);
        const off = await db.collection("users").findOne({ email: "terms-off@example.test" });
        expect(off).not.toHaveProperty("termsAcceptedAt");

        // Switched on but incomplete (no privacy URL): still off, a half-filled section never blocks sign-up.
        await db.collection("platform_config").insertOne({ _id: "global" as never, registrationOpen: true, terms: { ...TERMS, required: true, privacyUrl: " " } });
        expect((await post("/v1/auth/register", { email: "terms-incomplete@example.test", password: PASSWORD }, ip)).status).toBe(202);
        await db.collection("platform_config").deleteMany({});

        // Enforced: an account that existed before is not blocked.
        await db.collection("platform_config").insertOne({ _id: "global" as never, registrationOpen: true, emailVerificationRequired: false, terms: { ...TERMS, required: true } });
        const existing = "terms-existing@example.test";
        await seedAccount(existing);
        expect((await post("/v1/auth/login", { email: existing, password: PASSWORD }, ip)).status).toBe(200);

        // No versions, an old version, or a known address without versions: the same refusal, nothing created or sent.
        for (const body of [
            { email: "terms-new@example.test", password: PASSWORD },
            { email: "terms-new@example.test", password: PASSWORD, termsVersion: "t-old", privacyVersion: TERMS.privacyVersion },
            { email: existing, password: PASSWORD },
        ]) {
            const refused = await post("/v1/auth/register", body, ip);
            expect(refused.status).toBe(400);
            expect(refused.body.code).toBe("TERMS_NOT_ACCEPTED");
        }
        // A filled honeypot gets the uniform answer, not the terms refusal, and nothing is created.
        expect((await post("/v1/auth/register", { email: "terms-bot@example.test", password: PASSWORD, hp: "x" }, ip)).status).toBe(202);
        expect(await db.collection("users").findOne({ email: "terms-bot@example.test" })).toBeNull();
        expect(await db.collection("users").findOne({ email: "terms-new@example.test" })).toBeNull();
        expect(await outboxFor("terms-new@example.test")).toHaveLength(0);
        expect((await outboxFor(existing)).filter((mail) => mail.type === "account_signup_existing")).toHaveLength(0);

        // The versions the form showed: the account records them and when.
        const accepted = await post("/v1/auth/register", { email: "terms-new@example.test", password: PASSWORD, termsVersion: TERMS.termsVersion, privacyVersion: TERMS.privacyVersion }, ip);
        expect(accepted.status).toBe(202);
        const created = await db.collection("users").findOne({ email: "terms-new@example.test" });
        expect(created).toMatchObject({ termsVersion: TERMS.termsVersion, privacyVersion: TERMS.privacyVersion });
        expect(created!.termsAcceptedAt).toBeInstanceOf(Date);
        expect(created!.privacyAcceptedAt).toEqual(created!.termsAcceptedAt);
    });

    it("never logs a token", async () => {
        const tokens = (await db.collection("email_outbox").find({ "message.text": /#t=/ }).toArray())
            .map((mail) => /#t=([A-Za-z0-9_-]+)/.exec(String(mail.message.text))?.[1])
            .filter((token): token is string => Boolean(token));
        for (const token of tokens) seenTokens.add(token);
        expect(seenTokens.size).toBeGreaterThan(3);
        for (const token of seenTokens) {
            expect(logged.some((line) => line.includes(token))).toBe(false);
        }
    });
});
