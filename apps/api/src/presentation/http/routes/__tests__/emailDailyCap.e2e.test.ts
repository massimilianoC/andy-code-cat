/**
 * Daily cap of outgoing e-mail end to end (PROJECT_HUB_SPEC.md §6.1), against MongoMemoryServer:
 * the superadmin sets the cap through /v1/admin/config, the real outbox and day counter drain a
 * queue larger than the cap, two senders share it without overshooting, the next Europe/Rome day
 * sends what was held in priority order, and /v1/admin/emails/quota shows it all.
 * No kind is critical yet, so the test adds one to the contracts' list.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import jwt from "jsonwebtoken";
import { ObjectId } from "mongodb";
import type { Express } from "express";
import type { EmailType } from "@andy-code-cat/contracts";

vi.mock("@andy-code-cat/contracts", async (importOriginal) => {
    const original = await importOriginal<typeof import("@andy-code-cat/contracts")>();
    return {
        ...original,
        EMAIL_TYPES: [...original.EMAIL_TYPES, "test_security_code"],
        EMAIL_TYPE_PRIORITY: { ...original.EMAIL_TYPE_PRIORITY, test_security_code: "critical" },
    };
});

const ACCESS_SECRET = "test-access-secret-min-32-chars-!!xyz";
process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = ACCESS_SECRET;
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-min-32-chars-!!xy";
process.env.EXPORT_JWT_SECRET = "test-export-secret-min-32-chars-!!xyz";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/placeholder";

const sign = (userId: string, roles: string[] = ["user"]) => jwt.sign({ sub: userId, roles }, ACCESS_SECRET, { expiresIn: "1h" });

let mongod: MongoMemoryServer;
let app: Express;
const admin = new ObjectId();
const KIND = { critical: "test_security_code", transactional: "form_owner_notice", bulk: "cost_statement_closed" } as const;

type Drainer = import("../../../../application/email/EmailOutbox").EmailOutboxDrainer;
let outbox: import("../../../../infra/repositories/MongoEmailOutboxRepository").MongoEmailOutboxRepository;
let makeDrainer: (now: () => Date, sent: string[]) => Drainer;
let quotaAt: (now: Date) => Promise<import("@andy-code-cat/contracts").EmailDailyQuotaDto>;

describe("E-mail daily cap", () => {
    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        process.env.MONGODB_URI = mongod.getUri();
        const { createApp } = await import("../../../../app");
        const { getDb } = await import("../../../../infra/db/mongo");
        app = createApp();
        await (await getDb()).collection("users").insertOne({
            _id: admin, email: "admin@example.com", passwordHash: "x", emailVerified: true, isBlocked: false,
            roles: ["user", "superadmin"], createdAt: new Date("2026-11-01T10:00:00.000Z"),
        });
        const { EmailOutboxDrainer } = await import("../../../../application/email/EmailOutbox");
        const { emailSendingSettingsReader } = await import("../../../../application/email/emailDailyCap");
        const { MongoEmailOutboxRepository } = await import("../../../../infra/repositories/MongoEmailOutboxRepository");
        const { MongoEmailDailySendRepository } = await import("../../../../infra/repositories/MongoEmailDailySendRepository");
        const { MongoPlatformConfigRepository } = await import("../../../../infra/repositories/MongoPlatformConfigRepository");
        outbox = new MongoEmailOutboxRepository();
        const settings = emailSendingSettingsReader(new MongoPlatformConfigRepository());
        // As composeEmailDrainer wires it, with a fixed clock and a transport that records.
        makeDrainer = (now, sent) => new EmailOutboxDrainer({
            outbox: new MongoEmailOutboxRepository(),
            dailySends: new MongoEmailDailySendRepository(),
            dailyCap: async () => (await settings()).dailyCap,
            sender: { send: async (message) => { sent.push(message.subject); return { messageId: `<${message.subject}@test>` }; } },
            now,
        });
        // The superadmin view as the route composes it (composeEmailDailyQuota), at the test's clock.
        const { EmailDailyQuota } = await import("../../../../application/email/EmailDailyQuota");
        quotaAt = (now) => new EmailDailyQuota({
            outbox: new MongoEmailOutboxRepository(),
            dailySends: new MongoEmailDailySendRepository(),
            settings,
            now: () => now,
        }).read();
    });

    afterAll(async () => {
        const { closeDb } = await import("../../../../infra/db/mongo");
        await closeDb();
        await mongod?.stop();
    });

    const token = () => sign(admin.toHexString(), ["user", "superadmin"]);
    let order = 0;
    const enqueue = async (priority: keyof typeof KIND, name: string) => {
        order += 1;
        const at = new Date(Date.parse("2026-12-09T07:00:00.000Z") + order * 1000); // older first
        expect(await outbox.enqueue({
            type: KIND[priority] as EmailType, idempotencyKey: name, ownerUserId: "o",
            message: { to: "someone@example.com", subject: name, text: "t" },
        }, at)).toBe(true);
    };
    const drainAll = async (drainer: Drainer) => {
        for (let i = 0; i < 10 && (await drainer.tick()) > 0; i += 1) { /* until nothing fits */ }
    };

    it("is the default 90 until a superadmin saves one; 0 means the default; validated", async () => {
        const before = await request(app).get("/v1/admin/config").set("Authorization", `Bearer ${token()}`);
        expect(before.body.email).toEqual({ dailyCap: 90, source: "default" });
        const zero = await request(app).patch("/v1/admin/config").set("Authorization", `Bearer ${token()}`).send({ email: { dailyCap: 0 } });
        expect(zero.status).toBe(200);
        expect(zero.body.email).toEqual({ dailyCap: 90, source: "default" });
        expect((await request(app).patch("/v1/admin/config").set("Authorization", `Bearer ${token()}`).send({ email: { dailyCap: -1 } })).status).toBe(400);
        expect((await request(app).patch("/v1/admin/config").set("Authorization", `Bearer ${token()}`).send({ email: { dailyCap: 1.5 } })).status).toBe(400);
        const saved = await request(app).patch("/v1/admin/config").set("Authorization", `Bearer ${token()}`).send({ email: { dailyCap: 6 } });
        expect(saved.status).toBe(200);
        expect(saved.body.email).toEqual({ dailyCap: 6, source: "config" });
    });

    it("is shown to the superadmin only", async () => {
        expect((await request(app).get("/v1/admin/emails/quota")).status).toBe(401);
        expect((await request(app).get("/v1/admin/emails/quota").set("Authorization", `Bearer ${sign(new ObjectId().toHexString())}`)).status).toBe(403);
        const { emailCapDay } = await import("../../../../application/email/emailDailyCap");
        const view = await request(app).get("/v1/admin/emails/quota").set("Authorization", `Bearer ${token()}`);
        expect(view.status).toBe(200);
        expect(view.headers["cache-control"]).toBe("no-store");
        expect(view.body).toMatchObject({ day: emailCapDay(new Date()), timeZone: "Europe/Rome", cap: 6, capSource: "config", limits: { critical: 6, transactional: 5, bulk: 4 } });
    });

    it("drains a queue larger than the cap in priority order and keeps the rest queued", async () => {
        // Cap 6: bulk while fewer than 4 went out today, transactional fewer than 5, critical fewer than 6.
        for (const name of ["b1", "b2", "b3"]) await enqueue("bulk", name);
        for (const name of ["t1", "t2", "t3"]) await enqueue("transactional", name);
        for (const name of ["c1", "c2"]) await enqueue("critical", name);
        const sent: string[] = [];
        let now = new Date("2026-12-09T09:00:00.000Z");
        await drainAll(makeDrainer(() => now, sent));
        expect(sent).toEqual(["c1", "c2", "t1", "t2", "t3"]);

        let view = await quotaAt(now);
        expect(view).toMatchObject({
            day: "2026-12-09", timeZone: "Europe/Rome", cap: 6, capSource: "config",
            limits: { critical: 6, transactional: 5, bulk: 4 },
            sent: { total: 5, critical: 2, transactional: 3, bulk: 0 },
            queued: { critical: 0, transactional: 0, bulk: 3 },
            criticalHeld: 0, resetsAt: "2026-12-09T23:00:00.000Z",
        });

        // Held items are back in the queue untouched (no attempt spent on them).
        const { getDb } = await import("../../../../infra/db/mongo");
        const held = await (await getDb()).collection("email_outbox").find({ status: "queued" }).toArray();
        expect(held.map((doc) => [doc.idempotencyKey, doc.attempts])).toEqual([["b1", 0], ["b2", 0], ["b3", 0]]);

        // The reserve: one more critical fits, the next one is held and shown to the superadmin.
        const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
        await enqueue("transactional", "t4");
        await enqueue("critical", "c3");
        await enqueue("critical", "c4");
        now = new Date("2026-12-09T15:00:00.000Z");
        await drainAll(makeDrainer(() => now, sent));
        expect(sent.slice(5)).toEqual(["c3"]);
        expect(error).toHaveBeenCalledWith("[email] daily cap reached: critical e-mails held until the next day", expect.objectContaining({ held: 1, cap: 6 }));
        error.mockRestore();
        view = await quotaAt(now);
        expect(view).toMatchObject({
            sent: { total: 6, critical: 3, transactional: 3, bulk: 0 },
            queued: { critical: 1, transactional: 1, bulk: 3 },
            criticalHeld: 1,
        });
        expect(view.criticalHeldAt).toBe("2026-12-09T15:00:00.000Z");

        // Still 9 December in Rome: nothing more goes out.
        now = new Date("2026-12-09T22:59:59.000Z");
        vi.spyOn(console, "error").mockImplementation(() => undefined);
        expect(await makeDrainer(() => now, sent).tick()).toBe(0);
        vi.restoreAllMocks();

        // Midnight in Rome: the held critical first, then transactional, then bulk oldest first.
        now = new Date("2026-12-09T23:00:00.000Z");
        await drainAll(makeDrainer(() => now, sent));
        expect(sent.slice(6)).toEqual(["c4", "t4", "b1", "b2"]);
        // The route reads the real clock, so the new day's counter is read from the store.
        const counter = await (await getDb()).collection("email_daily_sends").findOne({ _id: "2026-12-10" as never });
        expect(counter).toMatchObject({ total: 4, critical: 1, transactional: 1, bulk: 2, criticalHeld: 0 });
        expect(await (await getDb()).collection("email_daily_sends").findOne({ _id: "2026-12-09" as never })).toMatchObject({ total: 6, criticalHeld: 1 });
    });

    it("is shared by two senders without overshooting", async () => {
        const { getDb } = await import("../../../../infra/db/mongo");
        await (await getDb()).collection("email_outbox").deleteMany({});
        for (let i = 1; i <= 12; i += 1) await enqueue("transactional", `p${i}`);
        const sent: string[] = [];
        const now = () => new Date("2026-12-11T09:00:00.000Z");
        await Promise.all([drainAll(makeDrainer(now, sent)), drainAll(makeDrainer(now, sent))]);
        expect(sent).toHaveLength(5); // transactional limit of a cap of 6
        expect(await (await getDb()).collection("email_daily_sends").findOne({ _id: "2026-12-11" as never })).toMatchObject({ total: 5, transactional: 5 });
        expect(await (await getDb()).collection("email_outbox").countDocuments({ status: "queued" })).toBe(7);
    });
});
