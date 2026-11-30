/**
 * E2E: project records (PROJECT_DATA_STORE.md phase D3a, owner side). Real app, real MongoDB.
 * Collections from a blueprint, records with references and unique slugs, the data panel view,
 * the export dump and the purge with the project.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import { ObjectId } from "mongodb";
import type { Express } from "express";
import jwt from "jsonwebtoken";

process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = "test-access-secret-min-32-chars-!!xyz";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-min-32-chars-!!xy";
process.env.EXPORT_JWT_SECRET = "test-export-secret-min-32-chars-!!xyz";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/placeholder";
process.env.STORAGE_ADAPTER = "local";

let mongod: MongoMemoryServer;
let app: Express;

const owner = new ObjectId();
const stranger = new ObjectId();
const site = new ObjectId().toHexString();
const otherSite = new ObjectId().toHexString();
const strangersSite = new ObjectId().toHexString();
const imageAsset = "asset-cover-1";

const tokenFor = (id: ObjectId) => jwt.sign({ sub: id.toHexString(), roles: ["user"] }, process.env.JWT_ACCESS_SECRET!, { expiresIn: "1h" });

function as(id: ObjectId, projectId: string) {
    const headers = { Authorization: `Bearer ${tokenFor(id)}`, "x-project-id": projectId };
    const base = `/v1/projects/${projectId}/records`;
    const records = (collectionId: string) => `${base}/collections/${collectionId}/records`;
    return {
        overview: () => request(app).get(base).set(headers),
        createCollections: (body: unknown) => request(app).post(`${base}/collections`).set(headers).send(body as object),
        updateCollection: (collectionId: string, body: unknown) => request(app).put(`${base}/collections/${collectionId}`).set(headers).send(body as object),
        deleteCollection: (collectionId: string, confirm: string) => request(app).delete(`${base}/collections/${collectionId}?confirm=${encodeURIComponent(confirm)}`).set(headers),
        list: (collectionId: string, query = "") => request(app).get(`${records(collectionId)}${query}`).set(headers),
        create: (collectionId: string, body: unknown) => request(app).post(records(collectionId)).set(headers).send(body as object),
        get: (collectionId: string, recordId: string) => request(app).get(`${records(collectionId)}/${recordId}`).set(headers),
        update: (collectionId: string, recordId: string, body: unknown) => request(app).put(`${records(collectionId)}/${recordId}`).set(headers).send(body as object),
        remove: (collectionId: string, recordId: string) => request(app).delete(`${records(collectionId)}/${recordId}`).set(headers),
        data: (path: string) => request(app).get(`/v1/projects/${projectId}/data${path}`).set(headers),
        dataDelete: (recordId: string) => request(app).delete(`/v1/projects/${projectId}/data/records/records/${recordId}`).set(headers),
        dataClear: (body: unknown) => request(app).post(`/v1/projects/${projectId}/data/records/clear`).set(headers).send(body as object),
    };
}

describe("Project records (D3a)", () => {
    let categoryId = "";
    let productId = "";

    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        process.env.MONGODB_URI = mongod.getUri();
        const { createApp } = await import("../../../../app");
        const { getDb } = await import("../../../../infra/db/mongo");
        const { ensureDatabaseIndexes } = await import("../../../../infra/db/ensureDatabaseIndexes");
        app = createApp();
        const db = await getDb();
        await ensureDatabaseIndexes(db);
        const now = new Date();
        await db.collection("users").insertMany([
            { _id: owner, email: "owner@example.test", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["user"], createdAt: now },
            { _id: stranger, email: "stranger@example.test", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["user"], createdAt: now },
        ]);
        await db.collection("projects").insertMany([
            { _id: new ObjectId(site), ownerUserId: owner, name: "Bakery", presetId: "website", createdAt: now },
            { _id: new ObjectId(otherSite), ownerUserId: owner, name: "Other", presetId: "website", createdAt: now },
            { _id: new ObjectId(strangersSite), ownerUserId: stranger, name: "Not yours", presetId: "website", createdAt: now },
        ]);
        await db.collection("project_assets").insertOne({
            _id: imageAsset as unknown as ObjectId, projectId: site, userId: owner.toHexString(), scope: "project", originalName: "cover.jpg",
            storedFilename: "asset-cover-1-cover.jpg", mimeType: "image/jpeg", fileSize: 10, source: "user_upload", createdAt: now,
        });
    });

    afterAll(async () => {
        const { closeDb } = await import("../../../../infra/db/mongo");
        await closeDb();
        await mongod?.stop();
    });

    it("creates a blueprint's collections once, with their relation", async () => {
        const owner_ = as(owner, site);
        const created = await owner_.createCollections({ blueprint: "catalogue" });
        expect(created.status).toBe(201);
        expect(created.body.collections.map((c: { definition: { id: string } }) => c.definition.id)).toEqual(["product-categories", "products"]);
        const again = await owner_.createCollections({ blueprint: "catalogue" });
        expect(again.status).toBe(409);
        expect(again.body.code).toBe("PROJECT_RECORDS_COLLECTION_EXISTS");
        const overview = await owner_.overview();
        expect(overview.body.usage).toEqual({ collections: 2, records: 0, bytes: 0 });
    });

    it("refuses a collection that points to a collection the project does not have", async () => {
        const res = await as(owner, site).createCollections({
            collection: { id: "orphans", label: "Orphans", titleField: "name", fields: [
                { key: "name", label: "Name", type: "text", required: true },
                { key: "owner", label: "Owner", type: "ref", refCollection: "people" },
            ] },
        });
        expect(res.status).toBe(400);
        expect(res.body.code).toBe("PROJECT_RECORDS_INVALID");
    });

    it("stores records with a valid reference, an existing image and a unique slug", async () => {
        const owner_ = as(owner, site);
        const category = await owner_.create("product-categories", { data: { name: "Torte", slug: "torte" }, status: "published" });
        expect(category.status).toBe(201);
        expect(category.body).toMatchObject({ status: "published", revision: 1, schemaVersion: 1, data: { name: "Torte", slug: "torte" } });
        expect(category.body.publishedAt).toBeTruthy();
        categoryId = category.body.id;

        const product = await owner_.create("products", { data: { name: "Sacher", slug: "sacher", price: 24, category: categoryId, image: imageAsset } });
        expect(product.status).toBe(201);
        expect(product.body.status).toBe("draft");
        productId = product.body.id;

        const badRef = await owner_.create("products", { data: { name: "X", slug: "x", category: "no-such-record" } });
        expect(badRef.status).toBe(400);
        expect(badRef.body.details.issues).toEqual([{ field: "category", code: "invalid_reference" }]);
        const badImage = await owner_.create("products", { data: { name: "Y", slug: "y", image: "someone-elses-asset" } });
        expect(badImage.body.details.issues).toEqual([{ field: "image", code: "invalid_reference" }]);
        const duplicate = await owner_.create("products", { data: { name: "Sacher bis", slug: "SACHER" } });
        expect(duplicate.status).toBe(409);
        expect(duplicate.body).toMatchObject({ code: "PROJECT_RECORD_DUPLICATE", details: { field: "slug" } });
        const invalid = await owner_.create("products", { data: { slug: "z", price: -3, colour: "red" } });
        expect(invalid.body.details.issues.map((issue: { field: string }) => issue.field).sort()).toEqual(["colour", "name", "price"]);
    });

    it("updates with the revision read, and publishes once", async () => {
        const owner_ = as(owner, site);
        const updated = await owner_.update("products", productId, { data: { name: "Sacher", slug: "sacher", price: 26, category: categoryId }, status: "published", revision: 1 });
        expect(updated.status).toBe(200);
        expect(updated.body).toMatchObject({ revision: 2, status: "published", data: { price: 26 } });
        expect(updated.body.data.image).toBeUndefined();
        const stale = await owner_.update("products", productId, { data: { name: "Old", slug: "sacher" }, revision: 1 });
        expect(stale.status).toBe(409);
        expect(stale.body.code).toBe("PROJECT_RECORD_STALE");
        const noRevision = await owner_.update("products", productId, { data: { name: "Old", slug: "sacher" } });
        expect(noRevision.body.code).toBe("PROJECT_RECORDS_INVALID");
        expect((await owner_.list("products", "?status=published")).body.total).toBe(1);
        expect((await owner_.list("products", "?status=draft")).body.total).toBe(0);
        expect((await owner_.list("products", "?search=sach")).body.items[0].id).toBe(productId);
    });

    it("refuses to delete what another record points to, in the editor and in the data panel", async () => {
        const owner_ = as(owner, site);
        const editor = await owner_.remove("product-categories", categoryId);
        expect(editor.status).toBe(409);
        expect(editor.body.code).toBe("PROJECT_RECORD_REFERENCED");
        const panel = await owner_.dataDelete(categoryId);
        expect(panel.status).toBe(409);
        const clear = await owner_.dataClear({ groupId: "product-categories", confirm: "records" });
        expect(clear.status).toBe(409);
        const collection = await owner_.deleteCollection("product-categories", "product-categories");
        expect(collection.status).toBe(409);
        expect(collection.body.code).toBe("PROJECT_RECORDS_COLLECTION_REFERENCED");
        expect((await owner_.get("product-categories", categoryId)).status).toBe(200);
    });

    it("shows records in the data panel, one group per collection", async () => {
        const summary = await as(owner, site).data("");
        const records = summary.body.capabilities.find((c: { id: string }) => c.id === "records");
        expect(records.records).toBe(2);
        expect(records.groups.map((g: { id: string; records: number }) => [g.id, g.records])).toEqual([["product-categories", 1], ["products", 1]]);
        const page = await as(owner, site).data("/records/records?groupId=products");
        expect(page.body.items[0].data).toMatchObject({ status: "published", fields: { name: "Sacher" } });
    });

    it("never lets another project or account reach the records", async () => {
        expect((await as(owner, otherSite).list("products")).body.code).toBe("PROJECT_RECORDS_COLLECTION_NOT_FOUND");
        expect((await as(owner, otherSite).overview()).body.collections).toEqual([]);
        expect((await as(stranger, site).list("products")).status).toBe(403);
        const mismatched = await request(app).get(`/v1/projects/${site}/records`)
            .set({ Authorization: `Bearer ${tokenFor(stranger)}`, "x-project-id": strangersSite });
        expect(mismatched.status).toBe(403);
        expect((await as(owner, site).get("products", "bad%20id%24")).body.code).toBe("PROJECT_RECORDS_INVALID");
        expect((await as(owner, site).get("Products%24", productId)).body.code).toBe("PROJECT_RECORDS_INVALID");
    });

    it("raises the schema version on a breaking change, and refuses a unique field that is held twice", async () => {
        const owner_ = as(owner, site);
        const overview = await owner_.overview();
        const products = overview.body.collections.find((c: { definition: { id: string } }) => c.definition.id === "products");
        const definition = products.definition;

        const added = await owner_.updateCollection("products", { definition: { ...definition, fields: [...definition.fields, { key: "notes", label: "Note", type: "longtext" }] } });
        expect(added.status).toBe(200);
        expect(added.body.schemaVersion).toBe(1);

        const removed = await owner_.updateCollection("products", { definition: { ...definition, fields: definition.fields.filter((f: { key: string }) => f.key !== "available") } });
        expect(removed.body.schemaVersion).toBe(2);

        await owner_.create("products", { data: { name: "Sacher", slug: "sacher-2" } });
        const uniqueName = await owner_.updateCollection("products", { definition: { ...definition, fields: definition.fields.map((f: { key: string }) => f.key === "name" ? { ...f, indexed: true, unique: true } : f) } });
        expect(uniqueName.status).toBe(409);
        expect(uniqueName.body).toMatchObject({ code: "PROJECT_RECORD_DUPLICATE", details: { field: "name" } });

        const kind = await owner_.updateCollection("products", { definition: { ...definition, kind: "table", access: "owner_only" } });
        expect(kind.body.code).toBe("PROJECT_RECORDS_KIND_CHANGE");
    });

    it("dumps records and collection definitions for the export, and purges both with the project", async () => {
        const { composeProjectDataRegistry } = await import("../../../../composition/composeProjectData");
        const { buildProjectDataDump } = await import("../../../../application/projectData/projectDataDump");
        const registry = composeProjectDataRegistry();
        const scope = { ownerUserId: owner.toHexString(), projectId: site };

        const dump = await buildProjectDataDump(registry, scope, { exportedAt: new Date("2026-11-30T12:00:00Z"), noticeVersion: "test" });
        const lines = dump.files["data/records.json"]!.trim().split("\n").map((line) => JSON.parse(line));
        expect(lines).toHaveLength(3);
        expect(lines.find((line) => line._id === productId)).toMatchObject({ groupId: "products", data: { status: "published", fields: { category: categoryId } } });
        const definitions = dump.files["data/records.definitions.json"]!.trim().split("\n").map((line) => JSON.parse(line));
        expect(definitions.map((d) => d._id)).toEqual(["product-categories", "products"]);
        expect(dump.entries.find((e) => e.capability === "records")?.definitions).toEqual({ file: "data/records.definitions.json", collection: "records_definitions", count: 2 });
        expect(dump.files["data/README.md"]).toContain("records_definitions");

        const removed = await registry.purgeProject(scope);
        expect(removed.records).toBe(3);
        expect((await as(owner, site).overview()).body).toMatchObject({ collections: [], usage: { records: 0 } });
    });
});
