import { ObjectId, type Collection, type UpdateFilter } from "mongodb";
import { ARCADE_KIOSK_SETTINGS, DEFAULT_KIOSK_SETTINGS, kioskSettingsOf, type KioskSettings, type KioskSkin, type KioskStatus } from "@andy-code-cat/contracts";
import { getDb } from "../db/mongo";
import { KIOSK_MAX_REJECTED_ITEMS, type Kiosk } from "../../domain/entities/Kiosk";
import type { CreateKioskRecord, KioskApprovalOutcome, KioskPatch, KioskRepository } from "../../domain/repositories/KioskRepository";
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
    /** The cover, as on every project (set by PUT /v1/projects/:id/cover, kiosk-aware). */
    coverAssetId?: string;
    kind: "kiosk";
    kiosk: {
        /** Absent until the kiosk has an address (Arcade starts without one). */
        slug?: string;
        isDefault?: boolean;
        /** Stored as written; read through kioskSettingsOf, so missing or stale fields read as defaults. */
        settings?: Partial<KioskSettings>;
        itemIds: string[];
        pendingItemIds?: string[];
        /** Rejected guest creations, newest last, bounded (absent on kiosks stored before: none). */
        rejectedItemIds?: string[];
        /** The id of the old `kiosks` record it was moved from (migration only). */
        legacyId?: string;
        /** Guest creations taken in `month` (UTC "YYYY-MM"); another month reads as zero. */
        guestUsage?: { month: string; creations: number; proposals?: number };
        /** Draft projects of guests' proposals, kept until a run takes them or they expire. */
        guestDrafts?: Array<{ projectId: string; expiresAt: Date }>;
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
        slug: doc.kiosk.slug ?? null,
        isDefault: doc.kiosk.isDefault === true,
        settings: kioskSettingsOf(doc.kiosk.settings, doc.kiosk.isDefault ? ARCADE_KIOSK_SETTINGS : DEFAULT_KIOSK_SETTINGS),
        title: doc.name,
        itemIds: [...(doc.kiosk.itemIds ?? [])],
        pendingItemIds: [...(doc.kiosk.pendingItemIds ?? [])],
        rejectedItemIds: [...(doc.kiosk.rejectedItemIds ?? [])],
        guideProjectId: doc.parentProjectId ?? null,
        ...(doc.coverAssetId ? { coverAssetId: doc.coverAssetId } : {}),
        ...(doc.kiosk.guestUsage ? { guestUsage: { ...doc.kiosk.guestUsage } } : {}),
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
        const col = await this.col();
        // Only kiosks with an address hold a slug: a kiosk without one (Arcade) indexes nothing.
        await col.createIndex(
            { "kiosk.slug": 1 },
            { name: "projects_kiosk_slug_unique", unique: true, partialFilterExpression: { ...KIOSK_PROJECT, "kiosk.slug": { $type: "string" } } },
        );
        await col.createIndex(
            { ownerUserId: 1 },
            { name: "projects_kiosk_default_unique", unique: true, partialFilterExpression: { ...KIOSK_PROJECT, "kiosk.isDefault": true } },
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
            kiosk: { slug: input.slug, settings: { ...DEFAULT_KIOSK_SETTINGS }, itemIds: [], status: "active", skin: "console", brand: "owner", updatedAt: now },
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

    async ensureDefault(ownerUserId: string, title: string): Promise<Kiosk> {
        const owner = new ObjectId(ownerUserId);
        const col = await this.col();
        const filter = { ...KIOSK_PROJECT, ownerUserId: owner, "kiosk.isDefault": true };
        const existing = await col.findOne(filter);
        if (existing) return toEntity(existing);
        const now = new Date();
        try {
            await col.insertOne({
                _id: new ObjectId(),
                ownerUserId: owner,
                name: title,
                createdAt: now,
                kind: "kiosk",
                kiosk: { isDefault: true, settings: { ...ARCADE_KIOSK_SETTINGS }, itemIds: [], status: "active", skin: "console", brand: "owner", updatedAt: now },
            });
        } catch (error) {
            // A concurrent first call created it: read that one.
            if ((error as { code?: number })?.code !== 11000) throw error;
        }
        const created = await col.findOne(filter);
        if (!created) throw new Error("Default kiosk not found after creation");
        return toEntity(created);
    }

    async countByOwner(ownerUserId: string): Promise<number> {
        if (!ObjectId.isValid(ownerUserId)) return 0;
        return (await this.col()).countDocuments({ ...KIOSK_PROJECT, ownerUserId: new ObjectId(ownerUserId) });
    }

    async update(id: string, ownerUserId: string, patch: KioskPatch): Promise<Kiosk | null> {
        const filter = kioskFilter(id, ownerUserId);
        if (!filter) return null;
        const db = await getDb();
        const col = await this.col();
        if (typeof patch.slug === "string" && await isPublicSlugTaken(db, patch.slug, { kioskId: id })) throw slugTaken();
        const $set: Record<string, unknown> = { "kiosk.updatedAt": new Date() };
        const $unset: Record<string, ""> = {};
        if (patch.title !== undefined) $set.name = patch.title;
        if (typeof patch.slug === "string") $set["kiosk.slug"] = patch.slug;
        else if (patch.slug === null) $unset["kiosk.slug"] = "";
        for (const [key, value] of Object.entries(patch.settings ?? {})) {
            if (value !== undefined) $set[`kiosk.settings.${key}`] = value;
        }
        if (patch.itemIds !== undefined) $set["kiosk.itemIds"] = patch.itemIds;
        if (patch.status !== undefined) $set["kiosk.status"] = patch.status;
        if (patch.guideProjectId !== undefined) {
            if (patch.guideProjectId) $set.parentProjectId = patch.guideProjectId;
            else $unset.parentProjectId = "";
        }
        const update = Object.keys($unset).length > 0 ? { $set, $unset } : { $set };
        // The shelf the client edited must still be the stored one (exact array, order included).
        const guarded = patch.itemIds !== undefined && patch.itemIdsBase !== undefined ? { ...filter, "kiosk.itemIds": patch.itemIdsBase } : filter;
        const before = await col.findOneAndUpdate(guarded, update, { returnDocument: "before" }).catch(rethrowSlugTaken);
        if (!before) return null;
        if (typeof patch.slug === "string" && patch.slug !== before.kiosk.slug && await isSiteSlugHeld(db, patch.slug)) {
            await col.updateOne({ _id: before._id }, before.kiosk.slug ? { $set: { "kiosk.slug": before.kiosk.slug } } : { $unset: { "kiosk.slug": "" } });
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

    // ── Approval (owner side) ──
    async approvePending(id: string, ownerUserId: string, projectId: string, maxItems: number, shelve: boolean): Promise<KioskApprovalOutcome> {
        const filter = kioskFilter(id, ownerUserId);
        if (!filter) return "notPending";
        const col = await this.col();
        if (!shelve) {
            // An automatic shelf: off the queue only; the shelf's size is not this kiosk's list.
            const result = await col.updateOne(
                { ...filter, "kiosk.pendingItemIds": projectId },
                { $pull: { "kiosk.pendingItemIds": projectId, "kiosk.rejectedItemIds": projectId }, $set: { "kiosk.updatedAt": new Date() } } as UpdateFilter<KioskProjectDocument>,
            );
            return result.modifiedCount === 1 ? "approved" : "notPending";
        }
        // One write: still queued, and room on the shelf. $addToSet never doubles an item.
        const result = await col.updateOne(
            { ...filter, "kiosk.pendingItemIds": projectId, $expr: { $lt: [{ $size: { $ifNull: ["$kiosk.itemIds", []] } }, maxItems] } },
            {
                $pull: { "kiosk.pendingItemIds": projectId, "kiosk.rejectedItemIds": projectId },
                $addToSet: { "kiosk.itemIds": projectId },
                $set: { "kiosk.updatedAt": new Date() },
            } as UpdateFilter<KioskProjectDocument>,
        );
        if (result.modifiedCount === 1) return "approved";
        // Why not: read after the refused write (a concurrent approval reads as not pending).
        const queued = await col.countDocuments({ ...filter, "kiosk.pendingItemIds": projectId });
        return queued > 0 ? "shelfFull" : "notPending";
    }

    async rejectPending(id: string, ownerUserId: string, projectId: string): Promise<boolean> {
        const filter = kioskFilter(id, ownerUserId);
        if (!filter) return false;
        // Off the queue and onto the bounded list of rejections, in one write: what the guest's run
        // reads as "rejected" (KioskGuestCreation.state). $slice keeps the newest.
        const result = await (await this.col()).updateOne(
            { ...filter, "kiosk.pendingItemIds": projectId },
            {
                $pull: { "kiosk.pendingItemIds": projectId },
                $push: { "kiosk.rejectedItemIds": { $each: [projectId], $slice: -KIOSK_MAX_REJECTED_ITEMS } },
                $set: { "kiosk.updatedAt": new Date() },
            } as UpdateFilter<KioskProjectDocument>,
        );
        return result.modifiedCount === 1;
    }

    // ── Guest creation ────────────────────────────────────────────────────────────────────────

    async reserveGuestCreation(kioskId: string, month: string, limit: number): Promise<boolean> {
        const filter = kioskFilter(kioskId);
        if (!filter || limit <= 0) return false;
        const col = await this.col();
        // A new month starts from zero. Only a usage still on another month is reset, so a reset can
        // never undo a unit taken in this month.
        await col.updateOne({ ...filter, "kiosk.guestUsage.month": { $ne: month } }, { $set: { "kiosk.guestUsage": { month, creations: 0 } } });
        const result = await col.updateOne(
            { ...filter, "kiosk.guestUsage.month": month, "kiosk.guestUsage.creations": { $lt: limit } },
            { $inc: { "kiosk.guestUsage.creations": 1 } },
        );
        return result.modifiedCount === 1;
    }

    async releaseGuestCreation(kioskId: string, month: string): Promise<void> {
        const filter = kioskFilter(kioskId);
        if (!filter) return;
        await (await this.col()).updateOne(
            { ...filter, "kiosk.guestUsage.month": month, "kiosk.guestUsage.creations": { $gt: 0 } },
            { $inc: { "kiosk.guestUsage.creations": -1 } },
        );
    }

    async countGuestProposal(kioskId: string, month: string): Promise<void> {
        const filter = kioskFilter(kioskId);
        if (!filter) return;
        const col = await this.col();
        // As reserveGuestCreation: a usage still on another month starts this one from zero.
        await col.updateOne({ ...filter, "kiosk.guestUsage.month": { $ne: month } }, { $set: { "kiosk.guestUsage": { month, creations: 0, proposals: 0 } } });
        await col.updateOne({ ...filter, "kiosk.guestUsage.month": month }, { $inc: { "kiosk.guestUsage.proposals": 1 } });
    }

    async appendPendingItem(id: string, ownerUserId: string, projectId: string, maxItems: number): Promise<boolean> {
        const filter = kioskFilter(id, ownerUserId);
        if (!filter) return false;
        const result = await (await this.col()).updateOne(
            {
                ...filter,
                "kiosk.pendingItemIds": { $ne: projectId },
                $expr: { $lt: [{ $size: { $ifNull: ["$kiosk.pendingItemIds", []] } }, maxItems] },
            },
            { $push: { "kiosk.pendingItemIds": projectId }, $set: { "kiosk.updatedAt": new Date() } } as UpdateFilter<KioskProjectDocument>,
        );
        return result.modifiedCount === 1;
    }

    async withdrawItem(id: string, ownerUserId: string, projectId: string): Promise<void> {
        const filter = kioskFilter(id, ownerUserId);
        if (!filter) return;
        await (await this.col()).updateOne(
            filter,
            { $pull: { "kiosk.itemIds": projectId, "kiosk.pendingItemIds": projectId }, $set: { "kiosk.updatedAt": new Date() } } as UpdateFilter<KioskProjectDocument>,
        );
    }

    async addGuestDraft(kioskId: string, projectId: string, expiresAt: Date): Promise<void> {
        const filter = kioskFilter(kioskId);
        if (!filter) return;
        await (await this.col()).updateOne(filter, { $push: { "kiosk.guestDrafts": { projectId, expiresAt } } } as UpdateFilter<KioskProjectDocument>);
    }

    async takeGuestDraft(kioskId: string, projectId: string, now: Date): Promise<boolean> {
        const filter = kioskFilter(kioskId);
        if (!filter) return false;
        const result = await (await this.col()).updateOne(
            { ...filter, "kiosk.guestDrafts": { $elemMatch: { projectId, expiresAt: { $gt: now } } } },
            { $pull: { "kiosk.guestDrafts": { projectId } } } as UpdateFilter<KioskProjectDocument>,
        );
        return result.modifiedCount === 1;
    }

    async takeExpiredGuestDrafts(kioskId: string, now: Date): Promise<string[]> {
        const filter = kioskFilter(kioskId);
        if (!filter) return [];
        const col = await this.col();
        const doc = await col.findOne(filter, { projection: { "kiosk.guestDrafts": 1 } });
        const expired = (doc?.kiosk.guestDrafts ?? []).filter((draft) => draft.expiresAt <= now).map((draft) => draft.projectId);
        const taken: string[] = [];
        // One pull per draft: a concurrent sweep that took it first leaves nothing to pull here.
        for (const projectId of new Set(expired)) {
            const result = await col.updateOne(
                { ...filter, "kiosk.guestDrafts": { $elemMatch: { projectId, expiresAt: { $lte: now } } } },
                { $pull: { "kiosk.guestDrafts": { projectId } } } as UpdateFilter<KioskProjectDocument>,
            );
            if (result.modifiedCount === 1) taken.push(projectId);
        }
        return taken;
    }
}
