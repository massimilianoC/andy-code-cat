import type { Collection } from "mongodb";
import { getDb } from "../db/mongo";
import type { KioskEditorGrant, KioskRunKind } from "../../domain/entities/Kiosk";
import type { KioskEditorRepository } from "../../domain/repositories/KioskEditorRepository";

const COLLECTION = "kiosk_editors";

/** One grant per (owner, editor): the id itself is the uniqueness. */
type KioskEditorDocument = KioskEditorGrant & { _id: string };

function idOf(ownerUserId: string, editorUserId: string): string {
    return `${ownerUserId}:${editorUserId}`;
}

function toEntity(doc: KioskEditorDocument): KioskEditorGrant {
    const { _id: _id, ...rest } = doc;
    return { ...rest, usage: { ...rest.usage } };
}

const LIMIT_FIELD: Record<KioskRunKind, "monthlyCreations" | "monthlyImprovements"> = {
    creations: "monthlyCreations",
    improvements: "monthlyImprovements",
};

export class MongoKioskEditorRepository implements KioskEditorRepository {
    private async col(): Promise<Collection<KioskEditorDocument>> {
        return (await getDb()).collection<KioskEditorDocument>(COLLECTION);
    }

    /** Called once by the boot index step (infra/db/ensureDatabaseIndexes.ts). */
    async ensureIndexes(): Promise<void> {
        const col = await this.col();
        await Promise.all([
            col.createIndex({ ownerUserId: 1, createdAt: 1 }, { name: "kiosk_editors_owner" }),
            col.createIndex({ editorUserId: 1 }, { name: "kiosk_editors_editor" }),
        ]);
    }

    async create(input: { ownerUserId: string; editorUserId: string; monthlyCreations: number; monthlyImprovements: number }): Promise<KioskEditorGrant> {
        const now = new Date();
        const doc: KioskEditorDocument = {
            _id: idOf(input.ownerUserId, input.editorUserId),
            ownerUserId: input.ownerUserId,
            editorUserId: input.editorUserId,
            monthlyCreations: input.monthlyCreations,
            monthlyImprovements: input.monthlyImprovements,
            usage: { month: "", creations: 0, improvements: 0 },
            createdAt: now,
            updatedAt: now,
        };
        await (await this.col()).insertOne(doc).catch((error: { code?: number }) => {
            if (error?.code === 11000) throw Object.assign(new Error("This account is already an editor"), { statusCode: 409, code: "KIOSK_EDITOR_EXISTS" });
            throw error;
        });
        return toEntity(doc);
    }

    async find(ownerUserId: string, editorUserId: string): Promise<KioskEditorGrant | null> {
        const doc = await (await this.col()).findOne({ _id: idOf(ownerUserId, editorUserId) });
        return doc ? toEntity(doc) : null;
    }

    async listByOwner(ownerUserId: string): Promise<KioskEditorGrant[]> {
        return (await (await this.col()).find({ ownerUserId }).sort({ createdAt: 1 }).toArray()).map(toEntity);
    }

    async countByOwner(ownerUserId: string): Promise<number> {
        return (await this.col()).countDocuments({ ownerUserId });
    }

    async updateLimits(ownerUserId: string, editorUserId: string, limits: { monthlyCreations: number; monthlyImprovements: number }): Promise<KioskEditorGrant | null> {
        const doc = await (await this.col()).findOneAndUpdate(
            { _id: idOf(ownerUserId, editorUserId) },
            { $set: { monthlyCreations: limits.monthlyCreations, monthlyImprovements: limits.monthlyImprovements, updatedAt: new Date() } },
            { returnDocument: "after" },
        );
        return doc ? toEntity(doc) : null;
    }

    async reserve(ownerUserId: string, editorUserId: string, kind: KioskRunKind, month: string): Promise<boolean> {
        const col = await this.col();
        const _id = idOf(ownerUserId, editorUserId);
        // A new month starts from zero. Only a grant still on another month is reset, so a reset
        // can never undo a unit taken in this month.
        await col.updateOne({ _id, "usage.month": { $ne: month } }, { $set: { usage: { month, creations: 0, improvements: 0 } } });
        const result = await col.updateOne(
            { _id, "usage.month": month, $expr: { $lt: [`$usage.${kind}`, `$${LIMIT_FIELD[kind]}`] } },
            { $inc: { [`usage.${kind}`]: 1 }, $set: { updatedAt: new Date() } },
        );
        return result.modifiedCount === 1;
    }

    async release(ownerUserId: string, editorUserId: string, kind: KioskRunKind, month: string): Promise<void> {
        await (await this.col()).updateOne(
            { _id: idOf(ownerUserId, editorUserId), "usage.month": month, [`usage.${kind}`]: { $gt: 0 } },
            { $inc: { [`usage.${kind}`]: -1 } },
        );
    }

    async remove(ownerUserId: string, editorUserId: string): Promise<boolean> {
        return (await (await this.col()).deleteOne({ _id: idOf(ownerUserId, editorUserId) })).deletedCount === 1;
    }

    async deleteByUser(userId: string): Promise<number> {
        return (await (await this.col()).deleteMany({ $or: [{ ownerUserId: userId }, { editorUserId: userId }] })).deletedCount;
    }
}
