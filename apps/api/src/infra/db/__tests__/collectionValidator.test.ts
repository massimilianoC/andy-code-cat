import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import { MongoClient, type Db } from "mongodb";
import { ensureCollectionValidator, SCOPE_PROPERTIES } from "../collectionValidator";

let mongod: MongoMemoryServer;
let client: MongoClient;
let db: Db;

const schema = { bsonType: "object", required: ["ownerUserId", "projectId", "instanceId"], properties: { ...SCOPE_PROPERTIES } };

describe("ensureCollectionValidator", () => {
    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        client = await MongoClient.connect(mongod.getUri());
        db = client.db("validator-test");
    });

    afterAll(async () => {
        await client?.close();
        await mongod?.stop();
    });

    it("creates the collection with the validator, which refuses a document without its scope", async () => {
        await ensureCollectionValidator(db, "scoped", schema);
        await db.collection("scoped").insertOne({ ownerUserId: "o", projectId: "p", instanceId: "i" });
        await expect(db.collection("scoped").insertOne({ ownerUserId: "o", projectId: "p" })).rejects.toThrow(/validation/i);
        await expect(db.collection("scoped").insertOne({ ownerUserId: "", projectId: "p", instanceId: "i" })).rejects.toThrow(/validation/i);
    });

    it("changes an existing collection only when its validator differs (collMod needs more than readWrite)", async () => {
        const command = vi.spyOn(db, "command");
        await ensureCollectionValidator(db, "scoped", schema);
        expect(command).not.toHaveBeenCalled();
        await ensureCollectionValidator(db, "scoped", { ...schema, required: ["ownerUserId", "projectId"] });
        expect(command).toHaveBeenCalledTimes(1);
        command.mockRestore();
    });
});
