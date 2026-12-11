/**
 * Account Hub, phases AH0 and AH1 (docs/specs/ACCOUNT_HUB_AND_PROJECT_TREE.md §9.1), real app
 * (createApp) and MongoMemoryServer, indexes ensured as at boot.
 *
 * - AH0: the interface language is saved on the account and read back; absent until chosen.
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
