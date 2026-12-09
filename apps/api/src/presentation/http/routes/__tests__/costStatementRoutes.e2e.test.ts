/**
 * Monthly cost statements over HTTP (MONTHLY_BILLING_SPEC.md B1), against MongoMemoryServer: the
 * account sees only its own statements, the superadmin every account; a statement closed by the
 * closer is served unchanged; CSV and Excel exports.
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

const sign = (userId: string, roles: string[] = ["user"]) => jwt.sign({ sub: userId, roles }, ACCESS_SECRET, { expiresIn: "1h" });

let mongod: MongoMemoryServer;
let app: Express;
const owner = new ObjectId();
const other = new ObjectId();
const admin = new ObjectId();
const project = new ObjectId();
const deletedProject = new ObjectId();

function ledgerRow(txId: string, userId: ObjectId, projectId: ObjectId, createdAt: string, totalEur: number, extra: Record<string, unknown> = {}) {
    return {
        _id: txId, txId, userId: userId.toHexString(), actorUserId: userId.toHexString(), projectId: projectId.toHexString(),
        resourceType: "llm.chat", resourceSubtype: "moonshotai/Kimi-K3",
        providerCostUsd: 0, providerCostEur: totalEur * 0.8, infraCostEur: totalEur * 0.05, platformMarkupEur: totalEur * 0.15, totalEur,
        costBasis: "provider", ratesSnapshot: { usdToEurRate: 0.92, platformMarkupPct: 0.1, infraCostPct: 0.05 },
        units: { totalTokens: 100 }, sourceRef: {}, meta: {}, status: "settled", createdAt: new Date(createdAt), ...extra,
    };
}

describe("Cost statement routes", () => {
    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        process.env.MONGODB_URI = mongod.getUri();
        const { createApp } = await import("../../../../app");
        const { getDb } = await import("../../../../infra/db/mongo");
        app = createApp();
        const db = await getDb();
        const createdAt = new Date("2026-11-15T10:00:00.000Z");
        await db.collection("users").insertMany([
            { _id: owner, email: "owner@example.com", firstName: "Ada", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["user"], createdAt },
            { _id: other, email: "other@example.com", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["user"], createdAt },
            { _id: admin, email: "admin@example.com", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["user", "superadmin"], createdAt },
        ]);
        await db.collection("projects").insertMany([
            { _id: project, ownerUserId: owner, name: "Sito pizzeria", createdAt },
            { _id: deletedProject, ownerUserId: owner, name: "Vecchio sito", createdAt, deletedAt: new Date("2026-12-20T10:00:00.000Z") },
        ]);
        await db.collection("cost_transactions").insertMany([
            ledgerRow("TX-1", owner, project, "2026-12-02T10:00:00.000Z", 1.5) as never,
            ledgerRow("TX-2", owner, deletedProject, "2026-12-03T10:00:00.000Z", 0.25) as never,
            ledgerRow("TX-3", owner, project, "2026-12-04T10:00:00.000Z", 3, { status: "voided" }) as never,
            ledgerRow("TX-4", other, project, "2026-12-05T10:00:00.000Z", 7) as never,
        ]);

        // Close December as the worker would on 3 January (Mongo repositories, fixed clock).
        const { CostStatements } = await import("../../../../application/cost/statements/CostStatements");
        const { CloseCostStatements } = await import("../../../../application/cost/statements/CloseCostStatements");
        const { MongoCostTransactionRepository } = await import("../../../../infra/repositories/MongoCostTransactionRepository");
        const { MongoCostMonthlyStatementRepository } = await import("../../../../infra/repositories/MongoCostMonthlyStatementRepository");
        const { MongoUserRepository } = await import("../../../../infra/repositories/MongoUserRepository");
        const { MongoProjectNameDirectory } = await import("../../../../infra/repositories/MongoProjectNameDirectory");
        const closeNow = () => new Date("2027-01-03T06:00:00.000Z");
        const deps = { ledger: new MongoCostTransactionRepository(), statements: new MongoCostMonthlyStatementRepository(), users: new MongoUserRepository(), names: new MongoProjectNameDirectory() };
        const closer = new CloseCostStatements({
            statementsUseCase: new CostStatements({ ...deps, now: closeNow }),
            ledger: deps.ledger,
            statements: deps.statements,
            settings: async () => ({ emailOnClose: false }),
            now: closeNow,
        });
        expect(await closer.tick()).toMatchObject({ closed: 3, failed: 0 });
        expect(await closer.tick()).toMatchObject({ closed: 0, failed: 0 });
    });

    afterAll(async () => {
        const { closeDb } = await import("../../../../infra/db/mongo");
        await closeDb();
        await mongod?.stop();
    });

    it("requires a session", async () => {
        expect((await request(app).get("/v1/users/me/cost-statements")).status).toBe(401);
        expect((await request(app).get("/v1/admin/cost-statements")).status).toBe(401);
    });

    it("serves the account's own closed statement, canonical and unchanged", async () => {
        const res = await request(app).get("/v1/users/me/cost-statements/2026-12").set("Authorization", `Bearer ${sign(owner.toHexString())}`);
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ status: "closed", version: 1, accountId: owner.toHexString(), period: "2026-12" });
        expect(res.body.totals).toMatchObject({ totalMicroEur: 1_750_000, chargeCents: 175, voidedRowsExcluded: 1 });
        expect(res.body.byProject.map((line: { name: string; deleted: boolean }) => [line.name, line.deleted])).toEqual([["Sito pizzeria", false], ["Vecchio sito", true]]);
        // Keys are sorted at every level: the body is its own canonical JSON.
        const { canonicalJson } = await import("@andy-code-cat/contracts");
        expect(res.text).toBe(canonicalJson(res.body));
        const again = await request(app).get("/v1/users/me/cost-statements/2026-12").set("Authorization", `Bearer ${sign(owner.toHexString())}`);
        expect(again.text).toBe(res.text);

        const list = await request(app).get("/v1/users/me/cost-statements").set("Authorization", `Bearer ${sign(owner.toHexString())}`);
        expect(list.status).toBe(200);
        expect(list.body.statements.find((item: { period: string }) => item.period === "2026-12")).toMatchObject({ status: "closed", totalMicroEur: 1_750_000, contentHash: res.body.contentHash });
    });

    it("never shows another account's figures on the account routes", async () => {
        const res = await request(app).get("/v1/users/me/cost-statements/2026-12").set("Authorization", `Bearer ${sign(other.toHexString())}`);
        expect(res.body.accountId).toBe(other.toHexString());
        expect(res.body.totals.totalMicroEur).toBe(7_000_000);
        expect(res.body.rows.map((row: { txId: string }) => row.txId)).toEqual(["TX-4"]);
    });

    it("refuses malformed and unavailable periods", async () => {
        const token = sign(owner.toHexString());
        const bad = await request(app).get("/v1/users/me/cost-statements/2026-13").set("Authorization", `Bearer ${token}`);
        expect(bad.status).toBe(400);
        expect(bad.body.code).toBe("INVALID_PERIOD");
        const early = await request(app).get("/v1/users/me/cost-statements/2026-11").set("Authorization", `Bearer ${token}`);
        expect(early.status).toBe(404);
        expect(early.body.code).toBe("COST_STATEMENT_PERIOD_UNAVAILABLE");
    });

    it("exports CSV and Excel files", async () => {
        const token = sign(owner.toHexString());
        const csv = await request(app).get("/v1/users/me/cost-statements/2026-12/export.csv").set("Authorization", `Bearer ${token}`);
        expect(csv.status).toBe(200);
        expect(csv.headers["content-type"]).toContain("text/csv");
        expect(csv.headers["content-disposition"]).toMatch(/attachment; filename="andy-costi-2026-12-[0-9a-f]{8}-v1\.csv"/);
        expect(csv.text).toContain("Vecchio sito (eliminato)");
        const xlsx = await request(app).get("/v1/users/me/cost-statements/2026-12/export.xlsx").set("Authorization", `Bearer ${token}`)
            .buffer(true).parse((res, done) => {
                const chunks: Buffer[] = [];
                res.on("data", (chunk: Buffer) => chunks.push(chunk));
                res.on("end", () => done(null, Buffer.concat(chunks)));
            });
        expect(xlsx.status).toBe(200);
        expect(xlsx.headers["content-type"]).toContain("spreadsheetml");
        expect((xlsx.body as Buffer).subarray(0, 2).toString("latin1")).toBe("PK");
    });

    it("keeps the superadmin routes to superadmins", async () => {
        const token = sign(owner.toHexString());
        expect((await request(app).get("/v1/admin/cost-statements?period=2026-12").set("Authorization", `Bearer ${token}`)).status).toBe(403);
        expect((await request(app).get(`/v1/admin/cost-statements/${other.toHexString()}/2026-12`).set("Authorization", `Bearer ${token}`)).status).toBe(403);
        expect((await request(app).get(`/v1/admin/cost-statements/${other.toHexString()}/2026-12/export.csv`).set("Authorization", `Bearer ${token}`)).status).toBe(403);
    });

    it("gives the superadmin every account and any account's statement", async () => {
        const token = sign(admin.toHexString(), ["user", "superadmin"]);
        const list = await request(app).get("/v1/admin/cost-statements?period=2026-12").set("Authorization", `Bearer ${token}`);
        expect(list.status).toBe(200);
        expect(list.body.accounts.map((account: { email: string; totalMicroEur: number; status: string }) => [account.email, account.totalMicroEur, account.status])).toEqual([
            ["other@example.com", 7_000_000, "closed"],
            ["owner@example.com", 1_750_000, "closed"],
            ["admin@example.com", 0, "closed"],
        ]);
        const one = await request(app).get(`/v1/admin/cost-statements/${owner.toHexString()}/2026-12`).set("Authorization", `Bearer ${token}`);
        expect(one.status).toBe(200);
        expect(one.body.accountId).toBe(owner.toHexString());
        const csv = await request(app).get(`/v1/admin/cost-statements/${owner.toHexString()}/2026-12/export.csv`).set("Authorization", `Bearer ${token}`);
        expect(csv.status).toBe(200);
        expect((await request(app).get("/v1/admin/cost-statements/not-an-id/2026-12").set("Authorization", `Bearer ${token}`)).status).toBe(400);
    });

    it("saves the e-mail setting, off by default", async () => {
        const token = sign(admin.toHexString(), ["user", "superadmin"]);
        const before = await request(app).get("/v1/admin/config").set("Authorization", `Bearer ${token}`);
        expect(before.body.costStatements).toEqual({ emailOnClose: false });
        const saved = await request(app).patch("/v1/admin/config").set("Authorization", `Bearer ${token}`).send({ costStatements: { emailOnClose: true } });
        expect(saved.status).toBe(200);
        expect(saved.body.costStatements).toEqual({ emailOnClose: true });
    });
});
