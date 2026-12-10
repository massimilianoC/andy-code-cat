/**
 * E2E: the physical totem (docs/specs/KIOSK_MODE.md §6 step B). Real app, real MongoDB.
 *
 * - Third-level address: in subdomain mode `{slug}.{publicDomain}` of an active kiosk answers its
 *   root with a redirect to `/k/{slug}` on the app's https origin, and nothing else; a site's label
 *   never leads to a kiosk, a kiosk's never serves a site; reserved labels, path mode, a paused
 *   kiosk and unknown labels give no address. The owner's DTO carries the address when it exists.
 * - Totem settings: patched as a whole, validated, returned to guests; a kiosk stored before them
 *   reads as off.
 */
import fs from "fs";
import os from "os";
import path from "path";
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import type { Express } from "express";
import { ObjectId } from "mongodb";
import jwt from "jsonwebtoken";

const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "andy-kiosk-totem-"));
process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = "test-access-secret-min-32-chars-!!xyz";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-min-32-chars-!!xy";
process.env.EXPORT_JWT_SECRET = "test-export-secret-min-32-chars-!!xyz";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/placeholder";
process.env.STORAGE_ADAPTER = "local";
process.env.DATA_DIR = DATA_DIR;
process.env.CORS_ORIGIN = "https://app.example.test";

const DOMAIN = "sites.example.test";
let mongod: MongoMemoryServer;
let app: Express;
const owner = new ObjectId();
const auth = { Authorization: `Bearer ${jwt.sign({ sub: owner.toHexString(), roles: ["user"] }, "test-access-secret-min-32-chars-!!xyz", { expiresIn: "1h" })}` };

async function db() {
    const { getDb } = await import("../../../../infra/db/mongo");
    return getDb();
}

async function publicSites(value: Record<string, unknown>) {
    const { MongoPlatformConfigRepository } = await import("../../../../infra/repositories/MongoPlatformConfigRepository");
    await new MongoPlatformConfigRepository().upsert({ publicSites: value as never });
}

const onHost = (label: string, urlPath = "/") => request(app).get(urlPath).set("Host", `${label}.${DOMAIN}`);

describe("Kiosk totem (§6 step B)", () => {
    let kioskId: string;

    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        process.env.MONGODB_URI = mongod.getUri();
        const { createApp } = await import("../../../../app");
        app = createApp();
        const database = await db();
        const now = new Date();
        await database.collection("users").insertOne({ _id: owner, email: "owner@example.test", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["user"], createdAt: now });
        await database.collection("site_deployments").insertOne({
            _id: "dep-sito" as never, publishId: "ab12cd34", customSlug: "sito", projectId: new ObjectId().toHexString(), userId: owner.toHexString(),
            snapshotId: "s", status: "live", url: "/p/ab12cd34", filesDeployed: ["index.html"], createdAt: now, updatedAt: now,
        });
        const created = await request(app).post("/v1/users/me/kiosks").set(auth).send({ slug: "fiera", title: "Fiera 2026" });
        expect(created.status).toBe(201);
        kioskId = created.body.kiosk.id;
    }, 60_000);

    afterEach(async () => {
        await publicSites({ urlMode: "path", publicDomain: "", sitesOrigin: "" });
    });

    afterAll(async () => {
        const { closeDb } = await import("../../../../infra/db/mongo");
        await closeDb();
        await mongod?.stop();
        fs.rmSync(DATA_DIR, { recursive: true, force: true });
    });

    describe("third-level address", () => {
        it("path mode: no third-level address, /k/{slug} only", async () => {
            const kiosk = (await request(app).get(`/v1/users/me/kiosks/${kioskId}`).set(auth)).body.kiosk;
            expect(kiosk).toMatchObject({ path: "/k/fiera", publicUrl: null });
            expect((await onHost("fiera")).status).not.toBe(302);
        });

        it("subdomain mode: the DTO carries the address, and its root leads to /k/{slug} on the app origin", async () => {
            await publicSites({ urlMode: "subdomain", publicDomain: DOMAIN, sitesOrigin: "" });
            const kiosk = (await request(app).get(`/v1/users/me/kiosks/${kioskId}`).set(auth)).body.kiosk;
            expect(kiosk).toMatchObject({ path: "/k/fiera", publicUrl: `https://fiera.${DOMAIN}` });
            const list = (await request(app).get("/v1/users/me/kiosks").set(auth)).body.kiosks as Array<{ id: string; publicUrl: string | null }>;
            expect(list.find((entry) => entry.id === kioskId)?.publicUrl).toBe(`https://fiera.${DOMAIN}`);

            const root = await onHost("fiera");
            expect(root.status).toBe(302);
            expect(root.headers.location).toBe("https://app.example.test/k/fiera");
            expect(root.headers["cache-control"]).toBe("no-store");
            // Nothing of the request shapes the target.
            const withQuery = await onHost("fiera", "/?next=https://evil.example");
            expect(withQuery.headers.location).toBe("https://app.example.test/k/fiera");
        });

        it("subdomain mode: the port of the addresses is kept", async () => {
            await publicSites({ urlMode: "subdomain", publicDomain: DOMAIN, publicPort: 8443, sitesOrigin: "" });
            const kiosk = (await request(app).get(`/v1/users/me/kiosks/${kioskId}`).set(auth)).body.kiosk;
            expect(kiosk.publicUrl).toBe(`https://fiera.${DOMAIN}:8443`);
        });

        it("answers nothing else on the kiosk's host: other paths and /v1 are 404", async () => {
            await publicSites({ urlMode: "subdomain", publicDomain: DOMAIN, sitesOrigin: "" });
            expect((await onHost("fiera", "/index.html")).status).toBe(404);
            expect((await onHost("fiera", "/manifest.webmanifest")).status).toBe(404);
            expect((await onHost("fiera", "/v1/kiosks/fiera")).status).toBe(404);
            expect((await onHost("fiera", "/k/fiera")).status).toBe(404);
        });

        it("a site's label never leads to a kiosk; unknown and publishId labels neither", async () => {
            await publicSites({ urlMode: "subdomain", publicDomain: DOMAIN, sitesOrigin: "" });
            const site = await onHost("sito");
            expect(site.status).not.toBe(302);
            expect(String(site.headers.location ?? "")).not.toContain("/k/");
            expect((await onHost("nessuno")).status).toBe(404);
            const byPublishId = await onHost("ab12cd34");
            expect(String(byPublishId.headers.location ?? "")).not.toContain("/k/");
        });

        it("a reserved label gives no address and no redirect", async () => {
            await publicSites({ urlMode: "subdomain", publicDomain: DOMAIN, sitesOrigin: "", reservedLabels: ["fiera"] });
            const kiosk = (await request(app).get(`/v1/users/me/kiosks/${kioskId}`).set(auth)).body.kiosk;
            expect(kiosk.publicUrl).toBeNull();
            expect((await onHost("fiera")).status).toBe(404);
        });

        it("a paused kiosk has no live address", async () => {
            await publicSites({ urlMode: "subdomain", publicDomain: DOMAIN, sitesOrigin: "" });
            await request(app).patch(`/v1/users/me/kiosks/${kioskId}`).set(auth).send({ status: "paused" });
            try {
                expect((await onHost("fiera")).status).toBe(404);
            } finally {
                await request(app).patch(`/v1/users/me/kiosks/${kioskId}`).set(auth).send({ status: "active" });
            }
            expect((await onHost("fiera")).status).toBe(302);
        });

        it("a kiosk named arcade (a name no site may hold) is answered on its own host", async () => {
            const created = await request(app).post("/v1/users/me/kiosks").set(auth).send({ slug: "arcade", title: "Arcade" });
            expect(created.status).toBe(201);
            try {
                await publicSites({ urlMode: "subdomain", publicDomain: DOMAIN, sitesOrigin: "" });
                const kiosk = (await request(app).get(`/v1/users/me/kiosks/${created.body.kiosk.id}`).set(auth)).body.kiosk;
                expect(kiosk.publicUrl).toBe(`https://arcade.${DOMAIN}`);
                const root = await onHost("arcade");
                expect(root.status).toBe(302);
                expect(root.headers.location).toBe("https://app.example.test/k/arcade");
                // A site cannot take the name.
                const check = await request(app).get("/v1/publish/check-slug").query({ slug: "arcade" });
                expect(check.body).toMatchObject({ available: false, reason: "reserved" });
            } finally {
                await request(app).delete(`/v1/users/me/kiosks/${created.body.kiosk.id}`).set(auth);
            }
        });

        it("the slug stays one namespace: a kiosk cannot take a site's slug", async () => {
            const taken = await request(app).post("/v1/users/me/kiosks").set(auth).send({ slug: "sito", title: "Copia" });
            expect(taken.status).toBe(409);
            expect(taken.body.code).toBe("KIOSK_SLUG_TAKEN");
        });
    });

    describe("totem settings", () => {
        it("are off for a new kiosk and for one stored before them, and guests read them", async () => {
            await (await db()).collection("projects").updateOne({ _id: new ObjectId(kioskId) }, { $unset: { "kiosk.settings.totem": "" } });
            const kiosk = (await request(app).get(`/v1/users/me/kiosks/${kioskId}`).set(auth)).body.kiosk;
            expect(kiosk.settings.totem).toEqual({ enabled: false, attractAfterSec: 60, resetAfterMin: 3, wakeLock: true });
            const guest = await request(app).get("/v1/kiosks/fiera");
            expect(guest.status).toBe(200);
            expect(guest.body.kiosk.experience.totem.enabled).toBe(false);
        });

        it("are saved as a whole and reach the guest view", async () => {
            const totem = { enabled: true, attractAfterSec: 45, resetAfterMin: 2, wakeLock: false };
            const saved = await request(app).patch(`/v1/users/me/kiosks/${kioskId}`).set(auth).send({ settings: { totem } });
            expect(saved.status, JSON.stringify(saved.body)).toBe(200);
            expect(saved.body.kiosk.settings.totem).toEqual(totem);
            expect((await request(app).get("/v1/kiosks/fiera")).body.kiosk.experience.totem).toEqual(totem);
        });

        it("refuses timings out of bounds and partial objects", async () => {
            const send = (totem: unknown) => request(app).patch(`/v1/users/me/kiosks/${kioskId}`).set(auth).send({ settings: { totem } });
            expect((await send({ enabled: true, attractAfterSec: 5, resetAfterMin: 3, wakeLock: true })).status).toBe(400);
            expect((await send({ enabled: true, attractAfterSec: 60, resetAfterMin: 90, wakeLock: true })).status).toBe(400);
            expect((await send({ enabled: true })).status).toBe(400);
        });
    });
});
