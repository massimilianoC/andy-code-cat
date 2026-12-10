/**
 * Spend mode and service credits over HTTP (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9.7), on
 * MongoMemoryServer: superadmin-only management, idempotent grants, the customer's own view.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import jwt from "jsonwebtoken";
import { ObjectId } from "mongodb";
import type { Express } from "express";

const ACCESS_SECRET = "test-access-secret-min-32-chars-!!xyz";
process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = ACCESS_SECRET;
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-min-32-chars-!!xy";
process.env.EXPORT_JWT_SECRET = "test-export-secret-min-32-chars-!!xyz";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/placeholder";

const token = (userId: string, roles: string[]) => jwt.sign({ sub: userId, roles }, ACCESS_SECRET, { expiresIn: "1h" });

let mongod: MongoMemoryServer;
let app: Express;
let closeDb: () => Promise<void>;
let userId: string;
let userToken: string;
let adminToken: string;

describe("credits routes", () => {
    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        process.env.MONGODB_URI = mongod.getUri();
        const { createApp } = await import("../../../../app");
        const mongo = await import("../../../../infra/db/mongo");
        closeDb = mongo.closeDb;
        app = createApp();
        const user = new ObjectId();
        const admin = new ObjectId();
        await (await mongo.getDb()).collection("users").insertMany([
            { _id: user, email: "customer@example.com", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["user"], createdAt: new Date() },
            { _id: admin, email: "admin@example.com", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["user", "superadmin"], createdAt: new Date() },
        ]);
        userId = user.toHexString();
        userToken = token(userId, ["user"]);
        adminToken = token(admin.toHexString(), ["user", "superadmin"]);
    });

    afterAll(async () => {
        await closeDb();
        await mongod.stop();
    });

    it("an account without a record is unlimited and sees only its mode", async () => {
        const mine = await request(app).get("/v1/users/me/credits").set("Authorization", `Bearer ${userToken}`);
        expect(mine.status).toBe(200);
        expect(mine.body).toEqual({ mode: "unlimited" });
    });

    it("refuses the management routes to a customer", async () => {
        const view = await request(app).get(`/v1/admin/users/${userId}/credits`).set("Authorization", `Bearer ${userToken}`);
        const mode = await request(app).patch(`/v1/admin/users/${userId}/spend-mode`).set("Authorization", `Bearer ${userToken}`).send({ mode: "unlimited" });
        expect(view.status).toBe(403);
        expect(mode.status).toBe(403);
    });

    it("refuses an unknown spend mode and an unknown account", async () => {
        const bad = await request(app).patch(`/v1/admin/users/${userId}/spend-mode`).set("Authorization", `Bearer ${adminToken}`).send({ mode: "free" });
        expect(bad.status).toBe(400);
        const ghost = await request(app).get(`/v1/admin/users/${new ObjectId().toHexString()}/credits`).set("Authorization", `Bearer ${adminToken}`);
        expect(ghost.status).toBe(404);
        // A malformed id names no account: 404, never a driver error (500).
        for (const bad of ["not-an-id", "123", "zzzzzzzzzzzzzzzzzzzzzzzz"]) {
            const auth = { Authorization: `Bearer ${adminToken}` };
            expect((await request(app).get(`/v1/admin/users/${bad}/credits`).set(auth)).status, bad).toBe(404);
            expect((await request(app).patch(`/v1/admin/users/${bad}/spend-mode`).set(auth).send({ mode: "blocked" })).status, bad).toBe(404);
            expect((await request(app).post(`/v1/admin/users/${bad}/credits`).set(auth)
                .send({ movementId: "grant-bad-0001", amount: { unit: "eur", value: "1" }, kind: "gift" })).status, bad).toBe(404);
        }
    });

    it("sets prepaid, grants 2 € once for one key, and the customer sees 200 credits", async () => {
        const auth = { Authorization: `Bearer ${adminToken}` };
        const mode = await request(app).patch(`/v1/admin/users/${userId}/spend-mode`).set(auth).send({ mode: "prepaid" });
        expect(mode.status).toBe(200);
        expect(mode.body).toMatchObject({ storedMode: "prepaid", effectiveMode: "prepaid", balanceMicroCredits: "0" });

        const grant = { movementId: "grant-e2e-0001", amount: { unit: "eur", value: "2" }, kind: "gift", note: "Benvenuto" };
        const first = await request(app).post(`/v1/admin/users/${userId}/credits`).set(auth).send(grant);
        const again = await request(app).post(`/v1/admin/users/${userId}/credits`).set(auth).send(grant);
        expect(first.status).toBe(201);
        expect(again.status).toBe(200);
        expect(again.body).toMatchObject({ created: false, balanceMicroCredits: "200000000" });

        const reused = await request(app).post(`/v1/admin/users/${userId}/credits`).set(auth).send({ ...grant, amount: { unit: "eur", value: "3" } });
        expect(reused.status).toBe(409);
        expect(reused.body.error?.code ?? reused.body.code).toBe("IDEMPOTENCY_KEY_REUSED");

        const mine = await request(app).get("/v1/users/me/credits").set("Authorization", `Bearer ${userToken}`);
        expect(mine.body).toMatchObject({ mode: "prepaid", balanceMicroCredits: "200000000" });
        expect(mine.body.movements).toHaveLength(1);
        expect(mine.body.movements[0]).not.toHaveProperty("note");
    });

    it("refuses a reversal as a manual grant", async () => {
        const res = await request(app).post(`/v1/admin/users/${userId}/credits`).set("Authorization", `Bearer ${adminToken}`)
            .send({ movementId: "grant-e2e-0002", amount: { unit: "credits", value: "-5" }, kind: "reversal" });
        expect(res.status).toBe(400);
    });

    it("cancels and restores a grant: idempotent per cycle, refused out of order, visible to both sides", async () => {
        const auth = { Authorization: `Bearer ${adminToken}` };
        const { MongoCreditMovementRepository } = await import("../../../../infra/repositories/MongoCreditMovementRepository");
        await new MongoCreditMovementRepository().ensureIndexes();
        const base = `/v1/admin/users/${userId}/credits`;
        expect((await request(app).post(base).set(auth).send({ movementId: "grant-cancel-0001", amount: { unit: "eur", value: "1" }, kind: "gift" })).status).toBe(201);
        const before = BigInt((await request(app).get(base).set(auth)).body.balanceMicroCredits);

        // A double click: one movement.
        const [a, b] = await Promise.all([
            request(app).post(`${base}/grant-cancel-0001/cancel`).set(auth).send({ cycle: 1 }),
            request(app).post(`${base}/grant-cancel-0001/cancel`).set(auth).send({ cycle: 1 }),
        ]);
        expect([a.status, b.status].sort()).toEqual([200, 201]);
        expect(BigInt(a.body.balanceMicroCredits)).toBe(before - 100_000_000n);

        expect((await request(app).post(`${base}/grant-cancel-0001/cancel`).set(auth).send({ cycle: 2 })).status).toBe(409);
        const restored = await request(app).post(`${base}/grant-cancel-0001/restore`).set(auth).send({ cycle: 1 });
        expect(restored.status).toBe(201);
        expect(BigInt(restored.body.balanceMicroCredits)).toBe(before);
        expect((await request(app).post(`${base}/grant-cancel-0001/cancel`).set(auth).send({ cycle: 2, scope: "full", note: "Doppio accredito" })).status).toBe(201);

        const view = (await request(app).get(base).set(auth)).body;
        expect(view.movements.find((m: { movementId: string }) => m.movementId === "grant-cancel-0001").grant).toMatchObject({ state: "cancelled", cancels: 2, restores: 1 });
        const mine = (await request(app).get("/v1/users/me/credits").set("Authorization", `Bearer ${userToken}`)).body;
        expect(mine.movements.find((m: { movementId: string }) => m.movementId === "grant-cancel-0001")).toMatchObject({ grantState: "cancelled" });
        expect(JSON.stringify(mine)).not.toContain("Doppio accredito");

        // Bad input: an unknown grant, a malformed id, a missing cycle.
        expect((await request(app).post(`${base}/grant-none-0001/cancel`).set(auth).send({ cycle: 1 })).status).toBe(404);
        expect((await request(app).post(`${base}/bad%20id/cancel`).set(auth).send({ cycle: 1 })).status).toBe(404);
        expect((await request(app).post(`${base}/grant-cancel-0001/restore`).set(auth).send({})).status).toBe(400);
        // Customers cannot.
        expect((await request(app).post(`${base}/grant-cancel-0001/restore`).set("Authorization", `Bearer ${userToken}`).send({ cycle: 2 })).status).toBe(403);
    });

    it("the superadmin's installation default applies to accounts without a record, at once", async () => {
        const auth = { Authorization: `Bearer ${adminToken}` };
        const other = new ObjectId();
        const { getDb } = await import("../../../../infra/db/mongo");
        await (await getDb()).collection("users").insertOne({ _id: other, email: "other@example.com", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["user"], createdAt: new Date() });
        const otherId = other.toHexString();
        const otherAuth = { Authorization: `Bearer ${token(otherId, ["user"])}` };

        // Warm the cache with the built-in default first: the change must still apply at once.
        expect((await request(app).get("/v1/users/me/credits").set(otherAuth)).body).toEqual({ mode: "unlimited" });

        expect((await request(app).patch("/v1/admin/config").set(auth).send({ billing: { defaultSpendMode: "blocked" } })).status).toBe(400);
        const set = await request(app).patch("/v1/admin/config").set(auth).send({ billing: { defaultSpendMode: "prepaid" } });
        expect(set.status).toBe(200);
        expect(set.body.billing).toEqual({ defaultSpendMode: "prepaid", effectiveDefaultSpendMode: "prepaid", source: "admin" });

        const view = await request(app).get(`/v1/admin/users/${otherId}/credits`).set(auth);
        expect(view.body).toMatchObject({ storedMode: null, effectiveMode: "prepaid", modeSource: "installation", installationDefaultMode: "prepaid", installationDefaultSource: "admin" });
        expect((await request(app).get("/v1/users/me/credits").set(otherAuth)).body).toMatchObject({ mode: "prepaid", balanceMicroCredits: "0" });
        // The account with a record of its own keeps it.
        expect((await request(app).get(`/v1/admin/users/${userId}/credits`).set(auth)).body).toMatchObject({ effectiveMode: "prepaid", modeSource: "account" });

        const cleared = await request(app).patch("/v1/admin/config").set(auth).send({ billing: { defaultSpendMode: null } });
        expect(cleared.body.billing).toMatchObject({ defaultSpendMode: null, effectiveDefaultSpendMode: "unlimited" });
        expect((await request(app).get("/v1/users/me/credits").set(otherAuth)).body).toEqual({ mode: "unlimited" });
    });
});
