import { ObjectId, type Collection } from "mongodb";
import { getDb } from "../db/mongo";
import type { AccountProject } from "../../domain/entities/AccountProject";
import type { AccountProjectRepository } from "../../domain/repositories/AccountProjectRepository";
import { ACCOUNT_PROJECT, PROJECTS_COLLECTION } from "./projectKinds";

interface AccountProjectDocument {
    _id: ObjectId;
    ownerUserId: ObjectId;
    name: string;
    createdAt: Date;
    kind: "account";
}

function toEntity(doc: AccountProjectDocument): AccountProject {
    return { id: doc._id.toHexString(), ownerUserId: doc.ownerUserId.toHexString(), name: doc.name, createdAt: doc.createdAt };
}

/** An owner id that is not an ObjectId names no account (the driver would throw on it). */
function ownerFilter(ownerUserId: string): Record<string, unknown> | null {
    return ObjectId.isValid(ownerUserId) && /^[0-9a-f]{24}$/i.test(ownerUserId)
        ? { ...ACCOUNT_PROJECT, ownerUserId: new ObjectId(ownerUserId) }
        : null;
}

/**
 * The account project in the projects collection (projectKinds.ts), one per owner: the unique
 * partial index below is what makes the lazy creation race-safe, as for the default kiosk.
 */
export class MongoAccountProjectRepository implements AccountProjectRepository {
    private async col(): Promise<Collection<AccountProjectDocument>> {
        return (await getDb()).collection<AccountProjectDocument>(PROJECTS_COLLECTION);
    }

    /** Called once by the boot index step (infra/db/ensureDatabaseIndexes.ts). */
    async ensureIndexes(): Promise<void> {
        await (await this.col()).createIndex(
            { ownerUserId: 1 },
            { name: "projects_account_owner_unique", unique: true, partialFilterExpression: { ...ACCOUNT_PROJECT } },
        );
    }

    async ensureForOwner(ownerUserId: string, name: string): Promise<AccountProject> {
        const filter = ownerFilter(ownerUserId);
        if (!filter) throw Object.assign(new Error("Account not found"), { statusCode: 404, code: "ACCOUNT_NOT_FOUND" });
        const col = await this.col();
        const existing = await col.findOne(filter);
        if (existing) return toEntity(existing);
        try {
            await col.insertOne({ _id: new ObjectId(), ownerUserId: new ObjectId(ownerUserId), name, createdAt: new Date(), kind: "account" });
        } catch (error) {
            // A concurrent first open created it: read that one.
            if ((error as { code?: number })?.code !== 11000) throw error;
        }
        const created = await col.findOne(filter);
        if (!created) throw new Error("Account project not found after creation");
        return toEntity(created);
    }

    async findByOwner(ownerUserId: string): Promise<AccountProject | null> {
        const filter = ownerFilter(ownerUserId);
        const doc = filter ? await (await this.col()).findOne(filter) : null;
        return doc ? toEntity(doc) : null;
    }

    async rename(ownerUserId: string, name: string): Promise<AccountProject | null> {
        const filter = ownerFilter(ownerUserId);
        if (!filter) return null;
        const doc = await (await this.col()).findOneAndUpdate(filter, { $set: { name } }, { returnDocument: "after" });
        return doc ? toEntity(doc) : null;
    }

    async deleteByOwner(ownerUserId: string): Promise<number> {
        const filter = ownerFilter(ownerUserId);
        return filter ? (await (await this.col()).deleteMany(filter)).deletedCount : 0;
    }
}
