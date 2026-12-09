import { ObjectId, type Collection, type UpdateFilter } from "mongodb";
import type { KioskSkin, KioskStatus } from "@andy-code-cat/contracts";
import { getDb } from "../db/mongo";
import type { Kiosk } from "../../domain/entities/Kiosk";
import type { CreateKioskRecord, KioskRepository } from "../../domain/repositories/KioskRepository";
import { isPublicSlugTaken, isSiteSlugHeld } from "./publicSlugNamespace";
import { KIOSK_PROJECT, PROJECTS_COLLECTION } from "./projectKinds";

/**
 * A kiosk is a project of kind "kiosk" (docs/specs/KIOSK_MODE.md §12.4): the project's own fields
 * carry what every project has (owner, name = the kiosk's title, guide = `parentProjectId`), and
 * `kiosk` carries what only a kiosk has.
 */
interface KioskProjectDocument {
    _id: ObjectId;
    ownerUserId: ObjectId;
    name: string;
    createdAt: Date;
    parentProjectId?: string;
    kind: "kiosk";
    kiosk: {
        slug: string;
        itemIds: string[];
        status: KioskStatus;
        skin: KioskSkin;
        brand: "owner";
        updatedAt: Date;
    };
}

function toEntity(doc: KioskProjectDocument): Kiosk {
    return {
        id: doc._id.toHexString(),
        ownerUserId: doc.ownerUserId.toHexString(),
        slug: doc.kiosk.slug,
        title: doc.name,
        itemIds: [...(doc.kiosk.itemIds ?? [])],
        guideProjectId: doc.parentProjectId ?? null,
        status: doc.kiosk.status,
        skin: doc.kiosk.skin,
        brand: doc.kiosk.brand,
        createdAt: doc.createdAt,
        updatedAt: doc.kiosk.updatedAt,
    };
}

/** A kiosk id that is not a project id names no kiosk (also a link from before the move to projects). */
function kioskFilter(id: string, ownerUserId?: string): Record<string, unknown> | null {
    if (!ObjectId.isValid(id) || (ownerUserId !== undefined && !ObjectId.isValid(ownerUserId))) return null;
    return { _id: new ObjectId(id), ...KIOSK_PROJECT, ...(ownerUserId !== undefined ? { ownerUserId: new ObjectId(ownerUserId) } : {}) };
}

/** Carries statusCode and code the way the API's error handler reads them (infra imports no presentation). */
function slugTaken(): Error {
    return Object.assign(new Error("This address is already in use by a site or a kiosk"), { statusCode: 409, code: "KIOSK_SLUG_TAKEN" });
}

function rethrowSlugTaken(error: unknown): never {
    const e = error as { code?: number; keyPattern?: Record<string, unknown> };
    if (e?.code === 11000 && e.keyPattern && "kiosk.slug" in e.keyPattern) throw slugTaken();
    throw error;
}

export class MongoKioskRepository implements KioskRepository {
    private async col(): Promise<Collection<KioskProjectDocument>> {
        return (await getDb()).collection<KioskProjectDocument>(PROJECTS_COLLECTION);
    }

    /** Called once by the boot index step (infra/db/ensureDatabaseIndexes.ts). */
    async ensureIndexes(): Promise<void> {
        await (await this.col()).createIndex(
            { "kiosk.slug": 1 },
            { name: "projects_kiosk_slug_unique", unique: true, partialFilterExpression: KIOSK_PROJECT },
        );
    }

    async create(input: CreateKioskRecord): Promise<Kiosk> {
        const db = await getDb();
        if (await isPublicSlugTaken(db, input.slug)) throw slugTaken();
        const col = await this.col();
        const now = new Date();
        const doc: KioskProjectDocument = {
            _id: new ObjectId(),
            ownerUserId: new ObjectId(input.ownerUserId),
            name: input.title,
            createdAt: now,
            kind: "kiosk",
            kiosk: { slug: input.slug, itemIds: [], status: "active", skin: "console", brand: "owner", updatedAt: now },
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
        const filter = kioskFilter(id);
        const doc = filter ? await (await this.col()).findOne(filter) : null;
        return doc ? toEntity(doc) : null;
    }

    async findByIdForOwner(id: string, ownerUserId: string): Promise<Kiosk | null> {
        const filter = kioskFilter(id, ownerUserId);
        const doc = filter ? await (await this.col()).findOne(filter) : null;
        return doc ? toEntity(doc) : null;
    }

    async findBySlug(slug: string): Promise<Kiosk | null> {
        const doc = await (await this.col()).findOne({ ...KIOSK_PROJECT, "kiosk.slug": slug });
        return doc ? toEntity(doc) : null;
    }

    async listByOwner(ownerUserId: string): Promise<Kiosk[]> {
        if (!ObjectId.isValid(ownerUserId)) return [];
        const docs = await (await this.col()).find({ ...KIOSK_PROJECT, ownerUserId: new ObjectId(ownerUserId) }).sort({ createdAt: -1 }).toArray();
        return docs.map(toEntity);
    }

    async countByOwner(ownerUserId: string): Promise<number> {
        if (!ObjectId.isValid(ownerUserId)) return 0;
        return (await this.col()).countDocuments({ ...KIOSK_PROJECT, ownerUserId: new ObjectId(ownerUserId) });
    }

    async update(id: string, ownerUserId: string, patch: Partial<Pick<Kiosk, "title" | "slug" | "itemIds" | "guideProjectId" | "status">>): Promise<Kiosk | null> {
        const filter = kioskFilter(id, ownerUserId);
        if (!filter) return null;
        const db = await getDb();
        const col = await this.col();
        if (patch.slug !== undefined && await isPublicSlugTaken(db, patch.slug, { kioskId: id })) throw slugTaken();
        const $set: Record<string, unknown> = { "kiosk.updatedAt": new Date() };
        const $unset: Record<string, ""> = {};
        if (patch.title !== undefined) $set.name = patch.title;
        if (patch.slug !== undefined) $set["kiosk.slug"] = patch.slug;
        if (patch.itemIds !== undefined) $set["kiosk.itemIds"] = patch.itemIds;
        if (patch.status !== undefined) $set["kiosk.status"] = patch.status;
        if (patch.guideProjectId !== undefined) {
            if (patch.guideProjectId) $set.parentProjectId = patch.guideProjectId;
            else $unset.parentProjectId = "";
        }
        const update = Object.keys($unset).length > 0 ? { $set, $unset } : { $set };
        const before = await col.findOneAndUpdate(filter, update, { returnDocument: "before" }).catch(rethrowSlugTaken);
        if (!before) return null;
        if (patch.slug !== undefined && patch.slug !== before.kiosk.slug && await isSiteSlugHeld(db, patch.slug)) {
            await col.updateOne({ _id: before._id }, { $set: { "kiosk.slug": before.kiosk.slug } });
            throw slugTaken();
        }
        const after = await col.findOne({ _id: before._id });
        return after ? toEntity(after) : null;
    }

    async appendItem(id: string, ownerUserId: string, projectId: string, maxItems: number): Promise<boolean> {
        const filter = kioskFilter(id, ownerUserId);
        if (!filter) return false;
        const result = await (await this.col()).updateOne(
            { ...filter, "kiosk.itemIds": { $ne: projectId }, $expr: { $lt: [{ $size: "$kiosk.itemIds" }, maxItems] } },
            { $push: { "kiosk.itemIds": projectId }, $set: { "kiosk.updatedAt": new Date() } } as UpdateFilter<KioskProjectDocument>,
        );
        return result.modifiedCount === 1;
    }

    async deleteById(id: string, ownerUserId: string): Promise<boolean> {
        const filter = kioskFilter(id, ownerUserId);
        return filter ? (await (await this.col()).deleteOne(filter)).deletedCount === 1 : false;
    }

    async deleteByOwner(ownerUserId: string): Promise<number> {
        if (!ObjectId.isValid(ownerUserId)) return 0;
        return (await (await this.col()).deleteMany({ ...KIOSK_PROJECT, ownerUserId: new ObjectId(ownerUserId) })).deletedCount;
    }
}
