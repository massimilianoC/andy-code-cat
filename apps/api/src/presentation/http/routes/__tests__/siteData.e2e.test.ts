/**
 * E2E: site data (D3b, PROMPT_PIPELINE_AND_CONTRACTS_REVIEW §8). Real app, MongoMemoryServer, real
 * published files in a temporary DATA_DIR.
 *
 * A version declares collections; publish waits for the owner's approval; approval creates the
 * collections and imports the example records; the published site reads published records and
 * public fields only, of the collections its deployed version declares, of its own project. The
 * public route and the in-memory query of the preview and export kit agree on one query table.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import fs from "fs";
import os from "os";
import path from "path";
import { randomUUID } from "crypto";
import { ObjectId } from "mongodb";
import type { Express } from "express";
import jwt from "jsonwebtoken";
import { ANDY_DATA_QUERY_SOURCE, type SiteDataDataset } from "@andy-code-cat/contracts";

const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "andy-site-data-"));

process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = "test-access-secret-min-32-chars-!!xyz";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-min-32-chars-!!xy";
process.env.EXPORT_JWT_SECRET = "test-export-secret-min-32-chars-!!xyz";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/placeholder";
process.env.DATA_DIR = DATA_DIR;
process.env.STORAGE_ADAPTER = "local";

let mongod: MongoMemoryServer;
let app: Express;

const owner = new ObjectId();
const neighbour = new ObjectId();
const projA = new ObjectId().toHexString();
const projB = new ObjectId().toHexString();

const field = (id: string, type: string, extra: Record<string, unknown> = {}) =>
    ({ id, type, label: id, required: false, indexed: false, options: null, collection: null, ...extra });

const CATEGORIES = {
    id: "categories",
    label: "Categorie",
    fields: [field("name", "text", { required: true }), field("position", "number", { indexed: true })],
    seed: [
        { key: "escursioni", values: [{ field: "name", value: "Escursioni" }, { field: "position", value: 1 }] },
        { key: "corsi", values: [{ field: "name", value: "Corsi" }, { field: "position", value: 2 }] },
    ],
};
const EVENTS = {
    id: "events",
    label: "Eventi",
    fields: [
        field("title", "text", { required: true }),
        field("date", "date", { required: true, indexed: true }),
        field("category", "ref", { indexed: true, collection: "categories" }),
        field("seats", "number"),
    ],
    seed: [
        { key: "monte-cucco", values: [{ field: "title", value: "Monte Cucco" }, { field: "date", value: "2026-12-10" }, { field: "category", value: "escursioni" }, { field: "seats", value: 12 }] },
        { key: "nodi", values: [{ field: "title", value: "Corso di nodi" }, { field: "date", value: "2026-12-03" }, { field: "category", value: "corsi" }, { field: "seats", value: 8 }] },
        { key: "gola", values: [{ field: "title", value: "Gola del Furlo" }, { field: "date", value: "2026-12-03" }, { field: "category", value: "escursioni" }] },
        { key: "orfano", values: [{ field: "title", value: "Orfano" }, { field: "date", value: "2026-12-20" }, { field: "category", value: "inesistente" }] },
    ],
};
const manifestOf = (...collections: unknown[]) => ({ version: "service-manifest-v2", collections });

const HTML = "<main><div data-andy-list='events' data-andy-sort='date'><template><h3 data-andy-field='title'></h3></template></div></main>";

const tokenFor = (id: ObjectId) => jwt.sign({ sub: id.toHexString(), roles: ["user"] }, process.env.JWT_ACCESS_SECRET!, { expiresIn: "1h" });

function as(id: ObjectId, projectId: string) {
    const headers = { Authorization: `Bearer ${tokenFor(id)}`, "x-project-id": projectId };
    return {
        get: (p: string) => request(app).get(p).set(headers),
        post: (p: string, body: unknown) => request(app).post(p).set(headers).send(body as object),
    };
}

let ip = 10;
const publicRead = (publishId: string, rest: string) => request(app).get(`/p/${publishId}/_pf/data/${rest}`).set("X-Forwarded-For", `198.51.100.${ip++ % 250}`);

async function db() {
    const { getDb } = await import("../../../../infra/db/mongo");
    return getDb();
}

async function seedSnapshot(projectId: string, manifest: unknown, active = true): Promise<string> {
    const id = randomUUID();
    const snapshots = (await db()).collection<Record<string, unknown> & { _id: string }>("preview_snapshots");
    if (active) await snapshots.updateMany({ projectId }, { $set: { isActive: false } });
    await snapshots.insertOne({
        _id: id, projectId, conversationId: "conv", isActive: active,
        artifacts: { html: HTML, css: "main{}", js: "" }, serviceManifest: manifest, createdAt: new Date(),
    });
    return id;
}

describe("site data — approval, publish gate, public read", () => {
    let publishA = "";
    let snapshotA = "";

    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        process.env.MONGODB_URI = mongod.getUri();
        const { createApp } = await import("../../../../app");
        const { ensureDatabaseIndexes } = await import("../../../../infra/db/ensureDatabaseIndexes");
        app = createApp();
        const database = await db();
        await ensureDatabaseIndexes(database);
        const now = new Date();
        await database.collection("users").insertMany([
            { _id: owner, email: "owner@example.test", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["user"], createdAt: now },
            { _id: neighbour, email: "neighbour@example.test", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["user"], createdAt: now },
        ]);
        await database.collection("projects").insertMany([
            { _id: new ObjectId(projA), ownerUserId: owner, name: "Escursioni", presetId: "website-multipage", createdAt: now },
            { _id: new ObjectId(projB), ownerUserId: neighbour, name: "Altro", presetId: "website-multipage", createdAt: now },
        ]);
        snapshotA = await seedSnapshot(projA, manifestOf(CATEGORIES, EVENTS));
    });

    afterAll(async () => {
        const { closeDb } = await import("../../../../infra/db/mongo");
        await closeDb();
        await mongod?.stop();
        fs.rmSync(DATA_DIR, { recursive: true, force: true });
    });

    it("previews the version's examples, then refuses to publish until the owner approves", async () => {
        const preview = await as(owner, projA).get(`/v1/projects/${projA}/data/preview?snapshotId=${snapshotA}`);
        expect(preview.status, JSON.stringify(preview.body)).toBe(200);
        const dataset = preview.body.data.dataset as SiteDataDataset;
        expect(preview.body.data.collections).toEqual(["categories", "events"]);
        expect(dataset.collections.events!.source).toBe("seed");
        expect(dataset.collections.events!.records[0]).toEqual({ key: "monte-cucco", title: "Monte Cucco", date: "2026-12-10", category: "escursioni", seats: 12 });

        const refused = await as(owner, projA).post(`/v1/projects/${projA}/publish`, {});
        expect(refused.status).toBe(409);
        expect(refused.body.code).toBe("DATA_COLLECTIONS_NOT_APPROVED");
        expect(refused.body.details.snapshotId).toBe(snapshotA);
        expect(refused.body.details.collections.map((c: { id: string; change: string; seedCount: number }) => [c.id, c.change, c.seedCount]))
            .toEqual([["categories", "new", 2], ["events", "new", 4]]);
        expect(await (await db()).collection("project_capabilities").countDocuments({ projectId: projA })).toBe(0);
    });

    it("refuses to approve a collection whose ref target is neither approved nor in the project", async () => {
        const response = await as(owner, projA).post(`/v1/projects/${projA}/data/collections/approve`, {
            snapshotId: snapshotA, collections: [{ id: "events", publicFields: ["title"], importSeed: true }],
        });
        expect(response.status).toBe(409);
        expect(response.body.code).toBe("DATA_COLLECTIONS_NOT_APPROVED");
    });

    it("creates the approved collections in ref order, imports the examples, and is idempotent", async () => {
        const approval = {
            snapshotId: snapshotA,
            collections: [
                { id: "events", publicFields: ["title", "date", "category"], importSeed: true },
                { id: "categories", publicFields: ["name", "position"], importSeed: true },
            ],
        };
        const first = await as(owner, projA).post(`/v1/projects/${projA}/data/collections/approve`, approval);
        expect(first.status, JSON.stringify(first.body)).toBe(200);
        expect(first.body.collections).toEqual([
            { id: "categories", outcome: "created", imported: 2 },
            { id: "events", outcome: "created", imported: 3 },
        ]);
        expect(first.body.skipped).toEqual([{ collectionId: "events", key: "orfano", reason: "reference" }]);

        const again = await as(owner, projA).post(`/v1/projects/${projA}/data/collections/approve`, approval);
        expect(again.body.collections).toEqual([
            { id: "categories", outcome: "unchanged", imported: 0 },
            { id: "events", outcome: "unchanged", imported: 0 },
        ]);
        expect(await (await db()).collection("project_records").countDocuments({ projectId: projA })).toBe(5);
    });

    it("publishes, says which examples were not imported, and serves a data config with the read path", async () => {
        const published = await as(owner, projA).post(`/v1/projects/${projA}/publish`, {});
        expect(published.status, JSON.stringify(published.body)).toBe(201);
        publishA = published.body.publishId;
        expect(published.body.seedIgnored).toEqual([{ id: "events", existingRecords: 3, ignoredSeedRecords: 1 }]);
        const { readAndyRuntimeConfig } = await import("@andy-code-cat/contracts");
        const html = fs.readFileSync(path.join(DATA_DIR, "www", publishA, "index.html"), "utf8");
        expect(readAndyRuntimeConfig(html)?.data).toEqual({ collections: ["categories", "events"], base: `/p/${publishA}/_pf/data` });
    });

    it("reads published records and public fields only, refs as keys or expanded", async () => {
        // A draft and a non-public value written by the owner afterwards.
        const records = `/v1/projects/${projA}/records/collections/events/records`;
        const categories = await as(owner, projA).get(`/v1/projects/${projA}/records/collections/categories/records`);
        const corsi = categories.body.items.find((item: { key: string }) => item.key === "corsi").id;
        const draft = await as(owner, projA).post(records, { data: { title: "Bozza segreta", date: "2026-12-01", category: corsi }, status: "draft" });
        expect(draft.status, JSON.stringify(draft.body)).toBe(201);
        expect(draft.body.key).toBe("bozza-segreta");

        const list = await publicRead(publishA, "events?sort=date&expand=category");
        expect(list.status, JSON.stringify(list.body)).toBe(200);
        expect(list.headers["cache-control"]).toBe("no-store");
        expect(list.body).toEqual({
            items: [
                { key: "nodi", title: "Corso di nodi", date: "2026-12-03", category: { key: "corsi", name: "Corsi", position: 2 } },
                { key: "gola", title: "Gola del Furlo", date: "2026-12-03", category: { key: "escursioni", name: "Escursioni", position: 1 } },
                { key: "monte-cucco", title: "Monte Cucco", date: "2026-12-10", category: { key: "escursioni", name: "Escursioni", position: 1 } },
            ],
            next: null,
        });
        expect(JSON.stringify(list.body)).not.toMatch(/seats|Bozza|ownerUserId|"id"/);

        const filtered = await publicRead(publishA, "events?where.category=escursioni&limit=1");
        expect(filtered.body).toEqual({ items: [{ key: "monte-cucco", title: "Monte Cucco", date: "2026-12-10", category: "escursioni" }], next: "c1" });
        expect((await publicRead(publishA, "events?where.category=escursioni&limit=1&cursor=c1")).body.items.map((item: { key: string }) => item.key)).toEqual(["gola"]);
        expect((await publicRead(publishA, "events?where.category=nessuna")).body).toEqual({ items: [], next: null });

        expect((await publicRead(publishA, "events/nodi?expand=category")).body).toEqual({ key: "nodi", title: "Corso di nodi", date: "2026-12-03", category: { key: "corsi", name: "Corsi", position: 2 } });
        expect((await publicRead(publishA, "events/bozza-segreta")).status).toBe(404);
        expect((await publicRead(publishA, "events/bozza-segreta")).body.code).toBe("DATA_RECORD_NOT_FOUND");
    });

    it("refuses invalid queries and fields that are not public", async () => {
        for (const query of ["events?where.title=x", "events?sort=seats", "events?where.seats=8", "events?limit=99", "events?expand=title", "events?cursor=zz", "events?unknown=1"]) {
            const response = await publicRead(publishA, query);
            expect([query, response.status, response.body.code]).toEqual([query, 400, "DATA_QUERY_INVALID"]);
        }
    });

    it("serves only collections the deployed version declares, of its own project", async () => {
        // A public collection of the same project that the deployed version does not declare.
        const created = await as(owner, projA).post(`/v1/projects/${projA}/records/collections`, {
            collection: { id: "secret", label: "Secret", kind: "content", access: "public_read", titleField: "name", fields: [{ key: "name", label: "Name", type: "text", required: true, public: true }] },
        });
        expect(created.status, JSON.stringify(created.body)).toBe(201);
        expect((await publicRead(publishA, "secret")).status).toBe(404);

        // The neighbour's project has its own "events": reading through publishA never reaches it,
        // and the neighbour's site never reaches publishA's.
        const snapshotB = await seedSnapshot(projB, manifestOf(CATEGORIES, EVENTS));
        const approveB = await as(neighbour, projB).post(`/v1/projects/${projB}/data/collections/approve`, {
            snapshotId: snapshotB, collections: [{ id: "categories", publicFields: ["name"], importSeed: false }, { id: "events", publicFields: ["title"], importSeed: false }],
        });
        expect(approveB.status).toBe(200);
        const publishedB = await as(neighbour, projB).post(`/v1/projects/${projB}/publish`, {});
        expect(publishedB.status, JSON.stringify(publishedB.body)).toBe(201);
        expect((await publicRead(publishedB.body.publishId, "events")).body).toEqual({ items: [], next: null });
        expect((await publicRead(publishA, "events")).body.items).toHaveLength(3);

        // The owner route of one project cannot approve or preview another's version.
        expect((await as(owner, projB).post(`/v1/projects/${projB}/data/collections/approve`, { snapshotId: snapshotB, collections: [{ id: "events", publicFields: [], importSeed: false }] })).status).toBe(403);
        expect((await as(owner, projA).get(`/v1/projects/${projA}/data/preview?snapshotId=${snapshotB}`)).status).toBe(404);
    });

    it("refuses a version that retypes a stored field", async () => {
        const retyped = { ...EVENTS, fields: EVENTS.fields.map((item) => (item.id === "date" ? { ...item, type: "text" } : item)) };
        await seedSnapshot(projA, manifestOf(CATEGORIES, retyped));
        const refused = await as(owner, projA).post(`/v1/projects/${projA}/publish`, {});
        expect(refused.status).toBe(409);
        expect(refused.body.code).toBe("DATA_SCHEMA_CONFLICT");
        expect(refused.body.details.conflicts).toEqual([{ collectionId: "events", field: "date", declared: "text", stored: "date" }]);
        // Back to a valid version for what follows.
        snapshotA = await seedSnapshot(projA, manifestOf(CATEGORIES, EVENTS));
    });

    it("previews the project's records once the collection exists, drafts marked, public fields only", async () => {
        const preview = await as(owner, projA).get(`/v1/projects/${projA}/data/preview?snapshotId=${snapshotA}`);
        const events = (preview.body.data.dataset as SiteDataDataset).collections.events!;
        expect(events.source).toBe("project");
        expect(events.fields.map((item) => item.id)).toEqual(["title", "date", "category"]);
        expect(events.records.map((record) => [record.key, record.__draft ?? false])).toEqual([
            ["monte-cucco", false], ["nodi", false], ["gola", false], ["bozza-segreta", true],
        ]);
    });

    it("answers the same as the in-memory query of the preview and export kit", async () => {
        const all = (await publicRead(publishA, "events?limit=50")).body.items as Array<Record<string, unknown>>;
        const categories = (await publicRead(publishA, "categories?limit=50")).body.items as Array<Record<string, unknown>>;
        const dataset: SiteDataDataset = {
            collections: {
                categories: { fields: [{ id: "name", type: "text", indexed: false }, { id: "position", type: "number", indexed: true }], records: categories as SiteDataDataset["collections"][string]["records"] },
                events: {
                    fields: [{ id: "title", type: "text", indexed: false }, { id: "date", type: "date", indexed: true }, { id: "category", type: "ref", indexed: true, collection: "categories" }],
                    records: all as SiteDataDataset["collections"][string]["records"],
                },
            },
        };
        const local = new Function(`${ANDY_DATA_QUERY_SOURCE}; return andyDataQuery;`)() as (d: SiteDataDataset, n: string, q?: unknown, k?: string) => { items?: unknown[]; next?: string | null };
        const table: Array<[string, Record<string, unknown>]> = [
            ["", {}],
            ["sort=date", { sort: "date" }],
            ["sort=-date", { sort: "-date" }],
            ["sort=-date&limit=2", { sort: "-date", limit: 2 }],
            ["sort=-date&limit=2&cursor=c2", { sort: "-date", limit: 2, cursor: "c2" }],
            ["where.category=escursioni&sort=-date", { where: { category: "escursioni" }, sort: "-date" }],
            ["where.date=2026-12-03", { where: { date: "2026-12-03" } }],
            ["expand=category&sort=date", { expand: ["category"], sort: "date" }],
        ];
        for (const [qs, query] of table) {
            const remote = (await publicRead(publishA, `events?${qs}`)).body;
            const { items, next } = local(dataset, "events", query) as { items: unknown[]; next: string | null };
            expect([qs, remote]).toEqual([qs, { items, next }]);
        }
        expect((await publicRead(publishA, "categories?sort=-position")).body.items.map((item: { key: string }) => item.key))
            .toEqual((local(dataset, "categories", { sort: "-position" }).items as Array<{ key: string }>).map((item) => item.key));
    });
});
