/**
 * E2E: the owner's Kiosk Hub (docs/specs/KIOSK_MODE.md §12.6 K2). Real app, real MongoDB.
 *
 * - The approval queue: approve moves a guest creation to the end of the shelf in one write,
 *   within KIOSK_MAX_ITEMS; reject takes it off the queue and leaves the project to its owner.
 * - Ownership: another account, a deleted project, an id that is not queued are refused.
 * - The address: Arcade is published by giving it a slug, and any address can be taken away.
 * - Settings: the generator copy is validated (it must parse, at most six reels).
 * - The project list carries the beta address next to the public one (QR ▾ on the cards).
 */
import fs from "fs";
import os from "os";
import path from "path";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import type { Express } from "express";
import { ObjectId } from "mongodb";
import jwt from "jsonwebtoken";
import { KIOSK_MAX_ITEMS } from "@andy-code-cat/contracts";

const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "andy-kiosk-hub-"));
process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = "test-access-secret-min-32-chars-!!xyz";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-min-32-chars-!!xy";
process.env.EXPORT_JWT_SECRET = "test-export-secret-min-32-chars-!!xyz";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/placeholder";
process.env.STORAGE_ADAPTER = "local";
process.env.DATA_DIR = DATA_DIR;
process.env.CORS_ORIGIN = "https://app.example.test";

let mongod: MongoMemoryServer;
let app: Express;

const owner = new ObjectId();
const stranger = new ObjectId();
const guestGame = new ObjectId().toHexString();     // a guest creation waiting for approval
const secondGame = new ObjectId().toHexString();    // another one, rejected
const deletedGame = new ObjectId().toHexString();   // queued, then deleted by the owner
const strangersGame = new ObjectId().toHexString();

const auth = (id: ObjectId) => ({ Authorization: `Bearer ${jwt.sign({ sub: id.toHexString(), roles: ["user"] }, process.env.JWT_ACCESS_SECRET!, { expiresIn: "1h" })}` });

async function db() {
    const { getDb } = await import("../../../../infra/db/mongo");
    return getDb();
}

/** The guest side appends to the queue; here the queue is written as stored data. */
async function queue(kioskId: string, ids: string[]) {
    await (await db()).collection("projects").updateOne({ _id: new ObjectId(kioskId) }, { $set: { "kiosk.pendingItemIds": ids } });
}

const wheel = (key: string) => ({ key, label: { it: key, en: key }, role: "content", options: [{ id: "a", label: { it: "a", en: "a" }, prompt: "a" }] });
const generator = (wheels: number) => ({
    id: "site-default", version: 1, kind: "site",
    wheels: Array.from({ length: wheels }, (_, i) => wheel(`w${i}`)),
    template: { lines: ["Create {w0}."], surpriseLine: "" },
});

describe("Kiosk Hub (owner)", () => {
    let kioskId: string;

    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        process.env.MONGODB_URI = mongod.getUri();
        const { createApp } = await import("../../../../app");
        app = createApp();
        const database = await db();
        const now = new Date();
        await database.collection("users").insertMany([
            { _id: owner, email: "owner@example.test", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["user"], createdAt: now },
            { _id: stranger, email: "stranger@example.test", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["user"], createdAt: now },
        ]);
        await database.collection("projects").insertMany([
            { _id: new ObjectId(guestGame), ownerUserId: owner, name: "Gatto astronauta", presetId: "videogame", createdAt: now },
            { _id: new ObjectId(secondGame), ownerUserId: owner, name: "Quiz dei pianeti", presetId: "videogame", createdAt: now },
            { _id: new ObjectId(deletedGame), ownerUserId: owner, name: "Gone", presetId: "videogame", createdAt: now, deletedAt: now },
            { _id: new ObjectId(strangersGame), ownerUserId: stranger, name: "Not yours", presetId: "videogame", createdAt: now },
        ]);
        const created = await request(app).post("/v1/users/me/kiosks").set(auth(owner)).send({ slug: "sala-biblioteca", title: "Sala giochi Biblioteca" });
        expect(created.status).toBe(201);
        kioskId = created.body.kiosk.id;
    }, 60_000);

    afterAll(async () => {
        const { closeDb } = await import("../../../../infra/db/mongo");
        await closeDb();
        await mongod?.stop();
        fs.rmSync(DATA_DIR, { recursive: true, force: true });
    });

    const pending = (id: string, projectId: string, action: "approve" | "reject") => `/v1/users/me/kiosks/${id}/pending/${projectId}/${action}`;

    describe("approval queue", () => {
        it("approves a queued creation onto the end of the shelf, once", async () => {
            await request(app).patch(`/v1/users/me/kiosks/${kioskId}`).set(auth(owner)).send({ itemIds: [secondGame] });
            await queue(kioskId, [guestGame, deletedGame]);
            const approved = await request(app).post(pending(kioskId, guestGame, "approve")).set(auth(owner));
            expect(approved.status).toBe(200);
            expect(approved.body.kiosk).toMatchObject({ itemIds: [secondGame, guestGame], pendingItemIds: [deletedGame] });
            const again = await request(app).post(pending(kioskId, guestGame, "approve")).set(auth(owner));
            expect(again.status).toBe(404);
            expect(again.body.code).toBe("KIOSK_PENDING_NOT_FOUND");
        });

        it("refuses a project that is no longer the owner's, and an id that is not queued", async () => {
            const gone = await request(app).post(pending(kioskId, deletedGame, "approve")).set(auth(owner));
            expect(gone.status).toBe(400);
            expect(gone.body.code).toBe("KIOSK_ITEM_INVALID");
            expect((await request(app).get(`/v1/users/me/kiosks/${kioskId}`).set(auth(owner))).body.kiosk.itemIds).toEqual([secondGame, guestGame]);
            for (const id of [strangersGame, "not-an-id"]) {
                const res = await request(app).post(pending(kioskId, id, "approve")).set(auth(owner));
                expect(res.status, id).toBe(404);
                expect(res.body.code, id).toBe("KIOSK_PENDING_NOT_FOUND");
            }
        });

        it("rejects: off the queue, the project stays the owner's; a deleted one can be rejected too", async () => {
            await queue(kioskId, [deletedGame, secondGame]);
            const rejected = await request(app).post(pending(kioskId, deletedGame, "reject")).set(auth(owner));
            expect(rejected.status).toBe(200);
            expect(rejected.body.kiosk.pendingItemIds).toEqual([secondGame]);
            expect(await (await db()).collection("projects").countDocuments({ _id: new ObjectId(deletedGame) })).toBe(1);
            expect((await request(app).post(pending(kioskId, deletedGame, "reject")).set(auth(owner))).body.code).toBe("KIOSK_PENDING_NOT_FOUND");
        });

        it("is the owner's only: another account and no account are refused, nothing moves", async () => {
            expect((await request(app).post(pending(kioskId, secondGame, "approve")).set(auth(stranger))).status).toBe(404);
            expect((await request(app).post(pending(kioskId, secondGame, "reject")).set(auth(stranger))).status).toBe(404);
            expect((await request(app).post(pending(kioskId, secondGame, "approve"))).status).toBe(401);
            expect((await request(app).get(`/v1/users/me/kiosks/${kioskId}`).set(auth(owner))).body.kiosk.pendingItemIds).toEqual([secondGame]);
        });

        it("keeps the shelf within its limit", async () => {
            const database = await db();
            const now = new Date();
            const fillers = Array.from({ length: KIOSK_MAX_ITEMS }, () => new ObjectId());
            await database.collection("projects").insertMany(fillers.map((_id, i) => ({ _id, ownerUserId: owner, name: `Filler ${i}`, createdAt: now })));
            await database.collection("projects").updateOne({ _id: new ObjectId(kioskId) }, { $set: { "kiosk.itemIds": fillers.map((id) => id.toHexString()) } });
            const full = await request(app).post(pending(kioskId, secondGame, "approve")).set(auth(owner));
            expect(full.status).toBe(409);
            expect(full.body.code).toBe("KIOSK_SHELF_FULL");
            const kiosk = (await request(app).get(`/v1/users/me/kiosks/${kioskId}`).set(auth(owner))).body.kiosk;
            expect(kiosk.itemIds).toHaveLength(KIOSK_MAX_ITEMS);
            expect(kiosk.pendingItemIds).toEqual([secondGame]);
        });
    });

    describe("address", () => {
        it("publishes Arcade by giving it a slug, and takes any address away with null", async () => {
            const arcade = (await request(app).get("/v1/users/me/kiosks/default").set(auth(owner))).body.kiosk;
            expect(arcade.slug).toBeNull();
            const published = await request(app).patch(`/v1/users/me/kiosks/${arcade.id}`).set(auth(owner)).send({ slug: "arcade-di-casa" });
            expect(published.status).toBe(200);
            expect(published.body.kiosk).toMatchObject({ isDefault: true, slug: "arcade-di-casa", path: "/k/arcade-di-casa" });
            // The namespace is shared: another kiosk cannot take it.
            expect((await request(app).patch(`/v1/users/me/kiosks/${kioskId}`).set(auth(owner)).send({ slug: "arcade-di-casa" })).body.code).toBe("KIOSK_SLUG_TAKEN");

            const removed = await request(app).patch(`/v1/users/me/kiosks/${arcade.id}`).set(auth(owner)).send({ slug: null });
            expect(removed.status).toBe(200);
            expect(removed.body.kiosk).toMatchObject({ slug: null, path: null });
            expect((await request(app).get("/v1/kiosks/arcade-di-casa")).status).toBe(404);
            expect((await request(app).get("/v1/publish/check-slug?slug=arcade-di-casa")).body.available).toBe(true);
            // Arcade stays undeletable, with or without an address.
            expect((await request(app).delete(`/v1/users/me/kiosks/${arcade.id}`).set(auth(owner))).body.code).toBe("KIOSK_DEFAULT_UNDELETABLE");
        });
    });

    describe("settings", () => {
        it("saves a generator copy of at most six reels and refuses one that does not parse", async () => {
            const ok = await request(app).patch(`/v1/users/me/kiosks/${kioskId}`).set(auth(owner)).send({ settings: { generator: generator(6), functions: ["create", "surprise"], createLabel: "Crea il tuo sito" } });
            expect(ok.status).toBe(200);
            expect(ok.body.kiosk.settings.generator.wheels).toHaveLength(6);
            expect(ok.body.kiosk.settings).toMatchObject({ functions: ["create", "surprise"], createLabel: "Crea il tuo sito" });

            const tooMany = await request(app).patch(`/v1/users/me/kiosks/${kioskId}`).set(auth(owner)).send({ settings: { generator: generator(7) } });
            expect(tooMany.status).toBe(400);
            const broken = { ...generator(2), template: { lines: ["Create {nope}."], surpriseLine: "" } };
            expect((await request(app).patch(`/v1/users/me/kiosks/${kioskId}`).set(auth(owner)).send({ settings: { generator: broken } })).status).toBe(400);
            expect((await request(app).patch(`/v1/users/me/kiosks/${kioskId}`).set(auth(owner)).send({ settings: { guestMonthlySpendCapEur: 5000 } })).status).toBe(400);
            expect((await request(app).get(`/v1/users/me/kiosks/${kioskId}`).set(auth(owner))).body.kiosk.settings.generator.wheels).toHaveLength(6);
        });
    });

    describe("project list", () => {
        it("carries the beta address beside the public one, in subdomain mode only", async () => {
            const database = await db();
            const now = new Date();
            await database.collection("site_deployments").insertOne({
                _id: "dep-hub" as never, publishId: "ab12cd34", customSlug: "gatto", projectId: guestGame, userId: owner.toHexString(),
                snapshotId: "s", status: "live", url: "/p/ab12cd34", filesDeployed: ["index.html"], createdAt: now, updatedAt: now,
            });
            const byId = async () => {
                const list = await request(app).get("/v1/projects").set(auth(owner));
                return (list.body.projects as Array<{ id: string; publishedUrl: string | null; betaUrl: string | null }>).find((p) => p.id === guestGame)!;
            };
            expect(await byId()).toMatchObject({ publishedUrl: "/gatto/", betaUrl: null });

            const { MongoPlatformConfigRepository } = await import("../../../../infra/repositories/MongoPlatformConfigRepository");
            const config = new MongoPlatformConfigRepository();
            await config.upsert({ publicSites: { urlMode: "subdomain", publicDomain: "sites.example.test", sitesOrigin: "https://beta.example.test" } });
            try {
                expect(await byId()).toMatchObject({ publishedUrl: "https://gatto.sites.example.test", betaUrl: "https://beta.example.test/gatto/" });
            } finally {
                await config.upsert({ publicSites: { urlMode: "path", publicDomain: "", sitesOrigin: "" } });
            }
        });
    });
});
