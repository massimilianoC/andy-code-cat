/**
 * Account Hub, phases AH0 and AH1 (docs/specs/ACCOUNT_HUB_AND_PROJECT_TREE.md §9.1), real app
 * (createApp) and MongoMemoryServer, indexes ensured as at boot.
 *
 * - AH0: the interface language is saved on the account and read back; absent until chosen.
 * - AH1: the account project (lazy, idempotent, race-safe), its exclusion from every enumeration of
 *   projects, who may open which Account Hub, and the session revocation of Sicurezza.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
process.env.AUTH_BYPASS_EMAIL_VERIFICATION = "true";

const PASSWORD = "Str0ng!Passw0rd-xyz";

let mongod: MongoMemoryServer;
let app: Express;
let db: Db;
let ipCounter = 0;
/** A fresh client address for each request group, so per-IP limits of one case do not touch another. */
const nextIp = () => `198.51.100.${++ipCounter}`;

const bearer = (id: ObjectId, roles: string[] = ["user"]) => ({
    Authorization: `Bearer ${jwt.sign({ sub: id.toHexString(), roles }, ACCESS_SECRET, { expiresIn: "1h" })}`,
});

/** An account with a known password, inserted directly. */
async function seedAccount(email: string, extra: Record<string, unknown> = {}): Promise<ObjectId> {
    const { hashPassword } = await import("../../../../infra/security/password");
    const _id = new ObjectId();
    await db.collection("users").insertOne({
        _id, email, passwordHash: await hashPassword(PASSWORD), passwordPolicyVersion: 2,
        emailVerified: true, isBlocked: false, roles: ["user"], createdAt: new Date(), ...extra,
    });
    return _id;
}

beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongod.getUri();
    const { createApp } = await import("../../../../app");
    const { getDb } = await import("../../../../infra/db/mongo");
    const { ensureDatabaseIndexes } = await import("../../../../infra/db/ensureDatabaseIndexes");
    db = await getDb();
    await ensureDatabaseIndexes(db);
    app = createApp();
}, 60_000);

afterAll(async () => {
    const { closeDb } = await import("../../../../infra/db/mongo");
    await closeDb();
    await mongod?.stop();
});

describe("AH0: the interface language is saved on the account", () => {
    it("is absent until chosen, then read back on every device; another account keeps its own", async () => {
        const ada = await seedAccount("ada.lang@example.test");
        const bob = await seedAccount("bob.lang@example.test");

        const fresh = await request(app).get("/v1/users/me/preferences").set(bearer(ada));
        expect(fresh.status).toBe(200);
        expect(fresh.body.preferences.preferredLanguage).toBeUndefined();

        const saved = await request(app).put("/v1/users/me/preferences").set(bearer(ada)).send({ preferredLanguage: "en" });
        expect(saved.status, JSON.stringify(saved.body)).toBe(200);
        expect(saved.body.preferences.preferredLanguage).toBe("en");
        expect((await request(app).get("/v1/users/me/preferences").set(bearer(ada))).body.preferences.preferredLanguage).toBe("en");

        // The first save of an account that never read its preferences (an insert) works too.
        const first = await request(app).put("/v1/users/me/preferences").set(bearer(bob)).send({ preferredLanguage: "it" });
        expect(first.status, JSON.stringify(first.body)).toBe(200);
        expect((await request(app).get("/v1/users/me/preferences").set(bearer(bob))).body.preferences.preferredLanguage).toBe("it");
        expect((await request(app).get("/v1/users/me/preferences").set(bearer(ada))).body.preferences.preferredLanguage).toBe("en");

        // Changing it again replaces it; an invalid code is refused.
        expect((await request(app).put("/v1/users/me/preferences").set(bearer(ada)).send({ preferredLanguage: "it" })).body.preferences.preferredLanguage).toBe("it");
        expect((await request(app).put("/v1/users/me/preferences").set(bearer(ada)).send({ preferredLanguage: "not a language!" })).status).toBe(400);
    });
});

/** The caller's account project id, through the owner route (creating it on first call). */
async function openOwnAccount(id: ObjectId): Promise<string> {
    const opened = await request(app).get("/v1/users/me/account").set(bearer(id));
    expect(opened.status, JSON.stringify(opened.body)).toBe(200);
    return opened.body.account.project.id as string;
}

describe("AH1: the account project, created lazily", () => {
    it("is created on the first open, named after the person, and the same one afterwards", async () => {
        const ada = await seedAccount("ada.lovelace@example.test", { firstName: "Ada", lastName: "Lovelace" });
        expect(await db.collection("projects").countDocuments({ kind: "account", ownerUserId: ada })).toBe(0);

        const first = await request(app).get("/v1/users/me/account").set(bearer(ada));
        expect(first.status).toBe(200);
        expect(first.body.account.project.name).toBe("Ada Lovelace");
        expect(first.body.account.user).toMatchObject({ id: ada.toHexString(), email: "ada.lovelace@example.test", firstName: "Ada", emailVerified: true, roles: ["user"] });
        expect(first.body.account.user.passwordHash).toBeUndefined();

        const again = await request(app).get("/v1/users/me/account").set(bearer(ada));
        expect(again.body.account.project.id).toBe(first.body.account.project.id);
        expect(await db.collection("projects").countDocuments({ kind: "account", ownerUserId: ada })).toBe(1);
    });

    it("concurrent first opens leave exactly one record, and all of them answer with it", async () => {
        const grace = await seedAccount("grace.hopper@example.test");
        const answers = await Promise.all(Array.from({ length: 8 }, () => request(app).get("/v1/users/me/account").set(bearer(grace))));
        expect(answers.map((answer) => answer.status)).toEqual(Array(8).fill(200));
        expect(new Set(answers.map((answer) => answer.body.account.project.id)).size).toBe(1);
        expect(answers[0]!.body.account.project.name).toBe("grace.hopper");
        expect(await db.collection("projects").countDocuments({ kind: "account", ownerUserId: grace })).toBe(1);
    });

    it("the repository alone is race-safe too (the unique index, not the route, decides)", async () => {
        const { MongoAccountProjectRepository } = await import("../../../../infra/repositories/MongoAccountProjectRepository");
        const owner = new ObjectId().toHexString();
        const repos = Array.from({ length: 6 }, () => new MongoAccountProjectRepository());
        const made = await Promise.all(repos.map((repo, i) => repo.ensureForOwner(owner, `Nome ${i}`)));
        expect(new Set(made.map((project) => project.id)).size).toBe(1);
        expect(await db.collection("projects").countDocuments({ kind: "account", ownerUserId: new ObjectId(owner) })).toBe(1);
    });

    it("the owner renames the space and edits their name; the e-mail and unknown fields are refused", async () => {
        const alan = await seedAccount("alan.turing@example.test");
        await openOwnAccount(alan);
        const renamed = await request(app).patch("/v1/users/me/account").set(bearer(alan)).send({ name: "Studio Turing", firstName: "Alan", lastName: "Turing" });
        expect(renamed.status, JSON.stringify(renamed.body)).toBe(200);
        expect(renamed.body.account.project.name).toBe("Studio Turing");
        expect(renamed.body.account.user).toMatchObject({ firstName: "Alan", lastName: "Turing", email: "alan.turing@example.test" });

        expect((await request(app).patch("/v1/users/me/account").set(bearer(alan)).send({ email: "other@example.test" })).status).toBe(400);
        expect((await request(app).patch("/v1/users/me/account").set(bearer(alan)).send({ roles: ["superadmin"] })).status).toBe(400);
        expect((await request(app).patch("/v1/users/me/account").set(bearer(alan)).send({})).status).toBe(400);
        expect((await request(app).patch("/v1/users/me/account").set(bearer(alan)).send({ name: "   " })).status).toBe(400);
        const user = await db.collection("users").findOne({ _id: alan });
        expect(user?.email).toBe("alan.turing@example.test");
        expect(user?.roles).toEqual(["user"]);
    });
});

describe("AH1: the account project is excluded from every enumeration of projects", () => {
    let owner: ObjectId;
    let accountId: string;
    let siteId: string;
    let kioskId: string;
    const as = (id: string) => ({ ...bearer(owner), "x-project-id": id });

    beforeAll(async () => {
        owner = await seedAccount("excluded.owner@example.test");
        siteId = new ObjectId().toHexString();
        await db.collection("projects").insertOne({ _id: new ObjectId(siteId), ownerUserId: owner, name: "Un sito", presetId: "landing", createdAt: new Date() });
        accountId = await openOwnAccount(owner);
        const kiosk = await request(app).post("/v1/users/me/kiosks").set(bearer(owner)).send({ slug: "sala-esclusioni", title: "Sala" });
        expect(kiosk.status).toBe(201);
        kioskId = kiosk.body.kiosk.id;
    });

    it("the repositories that enumerate projects never return it", async () => {
        const { MongoProjectRepository } = await import("../../../../infra/repositories/MongoProjectRepository");
        const { MongoKioskRepository } = await import("../../../../infra/repositories/MongoKioskRepository");
        const projects = new MongoProjectRepository();
        const ownerId = owner.toHexString();
        expect((await projects.listForUser(ownerId)).map((p) => p.id)).toEqual([siteId]);
        expect((await projects.listForUser(ownerId, { includeDeleted: true })).map((p) => p.id)).toEqual([siteId]);
        expect(await projects.findByIdForUser(accountId, ownerId)).toBeNull();
        expect(await projects.findById(accountId)).toBeNull();
        expect(await projects.findIdentityForUser(accountId, ownerId)).toBeNull();
        expect((await projects.listAllPaginated(1, 100, { ownerId })).projects.map((p) => p.id)).toEqual([siteId]);
        expect(await projects.isGuide(accountId, ownerId)).toBe(false);
        // Arcade's shelf and every kiosk library read kiosks or the owner's live projects.
        expect((await new MongoKioskRepository().listByOwner(ownerId)).map((k) => k.id)).toEqual([kioskId]);
        expect(await new MongoKioskRepository().findByIdForOwner(accountId, ownerId)).toBeNull();
    });

    it("the project list, the admin list, the usage figures and the platform's project count leave it out", async () => {
        const superadmin = await seedAccount("count.superadmin@example.test", { roles: ["superadmin"] });
        const stats = await request(app).get("/v1/admin/stats").set(bearer(superadmin, ["superadmin"]));
        expect(stats.status).toBe(200);
        const live = await db.collection("projects").countDocuments({ kind: { $exists: false }, deletedAt: { $exists: false } });
        expect(stats.body.totalProjects).toBe(live);

        const list = await request(app).get("/v1/projects").set(bearer(owner));
        expect(list.status).toBe(200);
        expect(JSON.stringify(list.body)).not.toContain(accountId);
        const admin = await request(app).get(`/v1/admin/projects?ownerId=${owner.toHexString()}`).set(bearer(superadmin, ["superadmin"]));
        expect(admin.status).toBe(200);
        expect(JSON.stringify(admin.body)).not.toContain(accountId);
        const usage = await request(app).get("/v1/users/me/usage").set(bearer(owner));
        expect(usage.status).toBe(200);
        expect(JSON.stringify(usage.body)).not.toContain(accountId);
    });

    it("no project route reaches it: artifact actions, publication, export and the Hub sections answer 403", async () => {
        const refused: Array<[string, () => request.Test]> = [
            ["read as project", () => request(app).get(`/v1/projects/${accountId}`).set(as(accountId))],
            ["rename as project", () => request(app).patch(`/v1/projects/${accountId}`).set(as(accountId)).send({ name: "no" })],
            ["workspace conversation", () => request(app).get(`/v1/projects/${accountId}/conversation`).set(as(accountId))],
            ["generate", () => request(app).post(`/v1/projects/${accountId}/llm/chat-preview`).set(as(accountId)).send({})],
            ["generate image", () => request(app).post(`/v1/projects/${accountId}/assets/generate-image`).set(as(accountId)).send({ prompt: "un gatto" })],
            ["publish", () => request(app).post(`/v1/projects/${accountId}/publish`).set(as(accountId)).send({})],
            ["export", () => request(app).post(`/v1/projects/${accountId}/export/layer1`).set(as(accountId)).send({})],
            ["duplicate", () => request(app).post(`/v1/projects/${accountId}/duplicate`).set(as(accountId)).send({})],
            ["moodboard", () => request(app).get(`/v1/projects/${accountId}/moodboard`).set(as(accountId))],
            ["brand assets", () => request(app).get(`/v1/projects/${accountId}/brand-assets`).set(as(accountId))],
            ["media", () => request(app).get(`/v1/projects/${accountId}/assets`).set(as(accountId))],
            ["cover", () => request(app).put(`/v1/projects/${accountId}/cover`).set(as(accountId)).send({ assetId: null })],
            ["analytics", () => request(app).get(`/v1/projects/${accountId}/analytics/visits`).set(as(accountId))],
            ["costs", () => request(app).get(`/v1/projects/${accountId}/cost`).set(as(accountId))],
        ];
        for (const [action, send] of refused) expect((await send()).status, action).toBe(403);
        expect(await db.collection("site_deployments").countDocuments({ projectId: accountId })).toBe(0);
    });

    it("it cannot be a guide, nor sit on a kiosk's shelf", async () => {
        const guide = await request(app).patch(`/v1/projects/${siteId}`).set(as(siteId)).send({ parentProjectId: accountId });
        expect(guide.status).toBe(404);
        expect(guide.body.code).toBe("GUIDE_NOT_FOUND");
        const created = await request(app).post("/v1/projects").set(bearer(owner)).send({ name: "Figlio", parentProjectId: accountId });
        expect(created.body.code).toBe("GUIDE_NOT_FOUND");
        const kioskGuide = await request(app).patch(`/v1/users/me/kiosks/${kioskId}`).set(bearer(owner)).send({ guideProjectId: accountId });
        expect(kioskGuide.status).toBeGreaterThanOrEqual(400);
        const shelf = await request(app).patch(`/v1/users/me/kiosks/${kioskId}`).set(bearer(owner)).send({ itemIds: [accountId] });
        expect(shelf.status).toBe(400);
        expect(shelf.body.code).toBe("KIOSK_ITEM_INVALID");
    });

    it("the account deletion removes it", async () => {
        const leaving = await seedAccount("leaving@example.test");
        await openOwnAccount(leaving);
        const superadmin = await seedAccount("delete.superadmin@example.test", { roles: ["superadmin"] });
        const deleted = await request(app).delete(`/v1/admin/users/${leaving.toHexString()}`).set(bearer(superadmin, ["superadmin"]));
        expect(deleted.status, JSON.stringify(deleted.body)).toBe(200);
        expect(await db.collection("projects").countDocuments({ ownerUserId: leaving })).toBe(0);
    });
});

describe("AH1: who opens which Account Hub", () => {
    it("the owner routes read only the caller: two accounts see two different spaces", async () => {
        const ada = await seedAccount("ada.own@example.test");
        const bob = await seedAccount("bob.own@example.test");
        const adaProject = await openOwnAccount(ada);
        const bobAnswer = await request(app).get("/v1/users/me/account").set(bearer(bob));
        expect(bobAnswer.body.account.user.id).toBe(bob.toHexString());
        expect(bobAnswer.body.account.project.id).not.toBe(adaProject);
        // No route takes another account's id outside /admin.
        expect((await request(app).get(`/v1/users/${ada.toHexString()}/account`).set(bearer(bob))).status).toBeGreaterThanOrEqual(400);
        expect((await request(app).get("/v1/users/me/account")).status).toBe(401);
    });

    it("a user and an admin get 403 on any account's Hub; the superadmin opens it, the same record the owner has", async () => {
        const target = await seedAccount("target@example.test", { firstName: "Tina" });
        const user = await seedAccount("plain@example.test");
        const admin = await seedAccount("admin.only@example.test", { roles: ["admin"] });
        const superadmin = await seedAccount("super@example.test", { roles: ["superadmin"] });
        const path = `/v1/admin/users/${target.toHexString()}/account`;

        expect((await request(app).get(path).set(bearer(user))).status).toBe(403);
        expect((await request(app).get(path).set(bearer(admin, ["admin"]))).status).toBe(403);
        expect((await request(app).post(`/v1/admin/users/${target.toHexString()}/sessions/revoke`).set(bearer(admin, ["admin"]))).status).toBe(403);

        const opened = await request(app).get(path).set(bearer(superadmin, ["superadmin"]));
        expect(opened.status).toBe(200);
        expect(opened.body.account.user).toMatchObject({ id: target.toHexString(), email: "target@example.test" });
        expect(opened.body.account.project.name).toBe("Tina");
        expect(await openOwnAccount(target)).toBe(opened.body.account.project.id);

        expect((await request(app).get(`/v1/admin/users/${new ObjectId().toHexString()}/account`).set(bearer(superadmin, ["superadmin"]))).status).toBe(404);
        expect((await request(app).get("/v1/admin/users/not-an-id/account").set(bearer(superadmin, ["superadmin"]))).status).toBe(404);
    });
});

describe("AH1: Sicurezza ends sessions", () => {
    /** Two live sessions of one account (two devices), through the real login. */
    async function twoSessions(email: string): Promise<Array<{ accessToken: string; refreshToken: string }>> {
        const sessions = [];
        for (let i = 0; i < 2; i += 1) {
            const login = await request(app).post("/v1/auth/login").set("X-Forwarded-For", nextIp()).send({ email, password: PASSWORD });
            expect(login.status, JSON.stringify(login.body)).toBe(200);
            sessions.push({ accessToken: login.body.accessToken as string, refreshToken: login.body.refreshToken as string });
        }
        return sessions;
    }

    async function expectRevoked(sessions: Array<{ accessToken: string; refreshToken: string }>) {
        for (const session of sessions) {
            const access = await request(app).get("/v1/users/me/account").set({ Authorization: `Bearer ${session.accessToken}` });
            expect(access.status).toBe(401);
            expect(access.body.code).toBe("SESSION_REVOKED");
            const refresh = await request(app).post("/v1/auth/refresh").set("X-Forwarded-For", nextIp()).send({ refreshToken: session.refreshToken });
            expect(refresh.status).toBe(401);
            expect(refresh.body.accessToken).toBeUndefined();
        }
    }

    it("'Esci da tutti i dispositivi' refuses every token issued before, on every device", async () => {
        const email = "logout.all@example.test";
        const id = await seedAccount(email);
        const sessions = await twoSessions(email);
        const revoked = await request(app).post("/v1/users/me/sessions/revoke").set({ Authorization: `Bearer ${sessions[0]!.accessToken}` });
        expect(revoked.status).toBe(200);
        expect(revoked.body).toEqual({ revoked: true, reauthRequired: true });
        await expectRevoked(sessions);
        expect(await db.collection("sessions").countDocuments({ userId: id.toHexString() })).toBe(0);
        // Signing in again works.
        expect((await request(app).post("/v1/auth/login").set("X-Forwarded-For", nextIp()).send({ email, password: PASSWORD })).status).toBe(200);
    });

    it("the voluntary password change ends every session too", async () => {
        const email = "change.pw@example.test";
        await seedAccount(email);
        const sessions = await twoSessions(email);
        const changed = await request(app).post("/v1/auth/change-password").set("X-Forwarded-For", nextIp())
            .set({ Authorization: `Bearer ${sessions[1]!.accessToken}` }).send({ currentPassword: PASSWORD, newPassword: "N3w!Passw0rd-from-the-hub" });
        expect(changed.status, JSON.stringify(changed.body)).toBe(200);
        expect(changed.body.reauthRequired).toBe(true);
        await expectRevoked(sessions);
    });

    it("the superadmin ends another account's sessions and keeps their own", async () => {
        const email = "revoked.by.admin@example.test";
        await seedAccount(email);
        const sessions = await twoSessions(email);
        const superEmail = "revoker@example.test";
        await seedAccount(superEmail, { roles: ["superadmin"] });
        const [own] = await twoSessions(superEmail);
        const target = (await db.collection("users").findOne({ email }))!._id.toHexString();
        const revoked = await request(app).post(`/v1/admin/users/${target}/sessions/revoke`).set({ Authorization: `Bearer ${own!.accessToken}` });
        expect(revoked.status).toBe(200);
        expect(revoked.body).toEqual({ revoked: true, reauthRequired: false });
        await expectRevoked(sessions);
        expect((await request(app).get("/v1/users/me/account").set({ Authorization: `Bearer ${own!.accessToken}` })).status).toBe(200);
    });
});
