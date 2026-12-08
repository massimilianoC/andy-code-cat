import { randomUUID } from "crypto";
import type { Collection, UpdateFilter } from "mongodb";
import { getDb } from "../db/mongo";
import type { Kiosk } from "../../domain/entities/Kiosk";
import type { CreateKioskRecord, KioskRepository } from "../../domain/repositories/KioskRepository";
import { KIOSKS_COLLECTION, isPublicSlugTaken, isSiteSlugHeld } from "./publicSlugNamespace";

type KioskDocument = Omit<Kiosk, "id"> & { _id: string };

function toEntity(doc: KioskDocument): Kiosk {
    const { _id, ...rest } = doc;
    return { id: _id, ...rest, itemIds: [...(rest.itemIds ?? [])], guideProjectId: rest.guideProjectId ?? null };
}

/** Carries statusCode and code the way the API's error handler reads them (infra imports no presentation). */
function slugTaken(): Error {
    return Object.assign(new Error("This address is already in use by a site or a kiosk"), { statusCode: 409, code: "KIOSK_SLUG_TAKEN" });
}

function rethrowSlugTaken(error: unknown): never {
    const e = error as { code?: number; keyPattern?: Record<string, unknown> };
    if (e?.code === 11000 && e.keyPattern && "slug" in e.keyPattern) throw slugTaken();
    throw error;
}

export class MongoKioskRepository implements KioskRepository {
    private async col(): Promise<Collection<KioskDocument>> {
        return (await getDb()).collection<KioskDocument>(KIOSKS_COLLECTION);
    }

    /** Called once by the boot index step (infra/db/ensureDatabaseIndexes.ts). */
    async ensureIndexes(): Promise<void> {
        const col = await this.col();
        await Promise.all([
            col.createIndex({ slug: 1 }, { name: "kiosks_slug_unique", unique: true }),
            col.createIndex({ ownerUserId: 1, createdAt: -1 }, { name: "kiosks_owner" }),
        ]);
    }

    async create(input: CreateKioskRecord): Promise<Kiosk> {
        const db = await getDb();
        if (await isPublicSlugTaken(db, input.slug)) throw slugTaken();
        const col = await this.col();
        const now = new Date();
        const doc: KioskDocument = {
            _id: randomUUID(),
            ownerUserId: input.ownerUserId,
            slug: input.slug,
            title: input.title,
            itemIds: [],
            guideProjectId: null,
            status: "active",
            skin: "console",
            brand: "owner",
            createdAt: now,
            updatedAt: now,
        };
        await col.insertOne(doc).catch(rethrowSlugTaken);
        // A site that claimed the same name meanwhile keeps it: this kiosk backs off.
        if (await isSiteSlugHeld(db, input.slug)) {
            await col.deleteOne({ _id: doc._id });
            throw slugTaken();
        }
        return toEntity(doc);
    }

    async findById(id: string): Promise<Kiosk | null> {
        const doc = await (await this.col()).findOne({ _id: id });
        return doc ? toEntity(doc) : null;
    }

    async findByIdForOwner(id: string, ownerUserId: string): Promise<Kiosk | null> {
        const doc = await (await this.col()).findOne({ _id: id, ownerUserId });
        return doc ? toEntity(doc) : null;
    }

    async findBySlug(slug: string): Promise<Kiosk | null> {
        const doc = await (await this.col()).findOne({ slug });
        return doc ? toEntity(doc) : null;
    }

    async listByOwner(ownerUserId: string): Promise<Kiosk[]> {
        const docs = await (await this.col()).find({ ownerUserId }).sort({ createdAt: -1 }).toArray();
        return docs.map(toEntity);
    }

    async countByOwner(ownerUserId: string): Promise<number> {
        return (await this.col()).countDocuments({ ownerUserId });
    }

    async update(id: string, ownerUserId: string, patch: Partial<Pick<Kiosk, "title" | "slug" | "itemIds" | "guideProjectId" | "status">>): Promise<Kiosk | null> {
        const db = await getDb();
        const col = await this.col();
        if (patch.slug !== undefined && await isPublicSlugTaken(db, patch.slug, { kioskId: id })) throw slugTaken();
        const $set: Record<string, unknown> = { updatedAt: new Date() };
        for (const key of ["title", "slug", "itemIds", "guideProjectId", "status"] as const) {
            if (patch[key] !== undefined) $set[key] = patch[key];
        }
        const before = await col.findOneAndUpdate({ _id: id, ownerUserId }, { $set }, { returnDocument: "before" }).catch(rethrowSlugTaken);
        if (!before) return null;
        if (patch.slug !== undefined && patch.slug !== before.slug && await isSiteSlugHeld(db, patch.slug)) {
            await col.updateOne({ _id: id }, { $set: { slug: before.slug } });
            throw slugTaken();
        }
        const after = await col.findOne({ _id: id });
        return after ? toEntity(after) : null;
    }

    async appendItem(id: string, ownerUserId: string, projectId: string, maxItems: number): Promise<boolean> {
        const result = await (await this.col()).updateOne(
            { _id: id, ownerUserId, itemIds: { $ne: projectId }, $expr: { $lt: [{ $size: "$itemIds" }, maxItems] } },
            { $push: { itemIds: projectId }, $set: { updatedAt: new Date() } } as UpdateFilter<KioskDocument>,
        );
        return result.modifiedCount === 1;
    }

    async deleteById(id: string, ownerUserId: string): Promise<boolean> {
        return (await (await this.col()).deleteOne({ _id: id, ownerUserId })).deletedCount === 1;
    }

    async deleteByOwner(ownerUserId: string): Promise<number> {
        return (await (await this.col()).deleteMany({ ownerUserId })).deletedCount;
    }
}
