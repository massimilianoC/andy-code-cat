/**
 * Forms are active as soon as a version declares one (owner decision 2026-11-30): committing a
 * version with a service manifest on a project without form settings turns capture on, with the
 * account owner as controller, and the stored version is compiled with the platform form.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import jwt from "jsonwebtoken";
import { ObjectId } from "mongodb";
import type { Express } from "express";

const SECRET = "test-access-secret-min-32-chars-!!xyz";
process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = SECRET;
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-min-32-chars-!!xy";
process.env.EXPORT_JWT_SECRET = "test-export-secret-min-32-chars-!!xyz";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/placeholder";
process.env.CORS_ORIGIN = "https://app.example.test";

let mongod: MongoMemoryServer;
let app: Express;
const owner = new ObjectId();
const fresh = new ObjectId().toHexString();
const configured = new ObjectId().toHexString();
const token = jwt.sign({ sub: owner.toHexString(), roles: ["user"] }, SECRET, { expiresIn: "1h" });

const manifest = {
    version: "service-manifest-v1",
    forms: [{
        id: "ordine", kind: "contact", title: "Ordine", purposeKey: "contact-request", submitLabel: "Invia", successMessage: "Ordine ricevuto",
        privacyNoticeRef: "project-default",
        steps: [{ id: "uno", title: "Dati", fields: [{ id: "email", type: "email", label: "Email", required: true, dataCategory: "contact" }] }],
    }],
};
const mailto = {
    enabled: true, mode: "mailto", recipientEmail: "owner@example.test",
    privacyNotice: { version: "v1", url: "https://example.test/privacy", controllerName: "Forno SRL", contactEmail: "privacy@example.test" },
};

function commit(projectId: string, conversationId: string) {
    return request(app).post(`/v1/projects/${projectId}/preview-snapshots`)
        .set("Authorization", `Bearer ${token}`).set("x-project-id", projectId)
        .send({
            conversationId,
            artifacts: { html: "<main><h1>Forno</h1><div data-pf-form-id='ordine'></div></main>", css: "", js: "" },
            serviceManifest: manifest,
            activate: true,
        });
}

describe("forms are active as soon as a version declares one", () => {
    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        process.env.MONGODB_URI = mongod.getUri();
        const { createApp } = await import("../../../../app");
        const { getDb } = await import("../../../../infra/db/mongo");
        app = createApp();
        const db = await getDb();
        const now = new Date();
        await db.collection("users").insertOne({ _id: owner, email: "ada@example.test", firstName: "Ada", lastName: "Forni", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["user"], createdAt: now });
        await db.collection("projects").insertMany([
            { _id: new ObjectId(fresh), ownerUserId: owner, name: "Forno", presetId: "landing", createdAt: now },
            { _id: new ObjectId(configured), ownerUserId: owner, name: "Configurato", presetId: "landing", serviceConfig: { forms: mailto }, createdAt: now },
        ]);
        for (const [id, projectId] of [["conv-fresh", fresh], ["conv-conf", configured]] as const) {
            await db.collection("conversations").insertOne({ _id: id, projectId, userId: owner.toHexString(), title: "c", messages: [], totalTokens: 0, totalCost: 0, createdAt: now, updatedAt: now } as never);
        }
    });

    afterAll(async () => {
        const { closeDb } = await import("../../../../infra/db/mongo");
        await closeDb();
        await mongod?.stop();
    });

    it("turns capture on with the account owner as controller, and compiles the form without naming them", async () => {
        const res = await commit(fresh, "conv-fresh");
        expect(res.status).toBe(201);
        const settings = await request(app).get(`/v1/projects/${fresh}/services/forms`)
            .set("Authorization", `Bearer ${token}`).set("x-project-id", fresh);
        expect(settings.body.settings).toEqual({
            enabled: true,
            mode: "capture",
            privacyNotice: {
                version: "platform-forms-2026-12-01",
                url: "https://app.example.test/privacy/moduli",
                controllerName: "Ada Forni",
                contactEmail: "ada@example.test",
            },
        });
        // The platform policy names nobody (owner, 2026-12-01): "the operator of this site", linked
        // with the legal marker the delivery points at the site's own policy page.
        expect(res.body.snapshot.artifacts.html).toContain("trattati dal gestore di questo sito");
        expect(res.body.snapshot.artifacts.html).toContain("data-andy-legal='privacy'");
        expect(res.body.snapshot.artifacts.html).not.toContain("Ada Forni");
    });

    it("leaves settings the owner already chose untouched", async () => {
        expect((await commit(configured, "conv-conf")).status).toBe(201);
        const settings = await request(app).get(`/v1/projects/${configured}/services/forms`)
            .set("Authorization", `Bearer ${token}`).set("x-project-id", configured);
        expect(settings.body.settings).toEqual(mailto);
    });
});
