import { ObjectId } from "mongodb";
import { getDb } from "../db/mongo";
import type { ProjectNameDirectory, ProjectNameEntry } from "../../domain/repositories/ProjectNameDirectory";
import { PROJECTS_COLLECTION } from "./projectKinds";

interface NameDocument {
    _id: ObjectId;
    name?: string;
    kind?: "kiosk";
    deletedAt?: Date;
}

/**
 * Reads names straight from the projects collection, both kinds (artifact projects and kiosks,
 * projectKinds.ts) and deleted projects too: the one read of a project that ignores the soft delete,
 * because a cost already spent on a deleted project still needs its name (owner, 2026-12-07).
 */
export class MongoProjectNameDirectory implements ProjectNameDirectory {
    async namesByIds(ids: readonly string[]): Promise<Record<string, ProjectNameEntry>> {
        const objectIds = [...new Set(ids)].filter((id) => ObjectId.isValid(id) && /^[0-9a-f]{24}$/i.test(id)).map((id) => new ObjectId(id));
        if (objectIds.length === 0) return {};
        const db = await getDb();
        const docs = await db.collection<NameDocument>(PROJECTS_COLLECTION)
            .find({ _id: { $in: objectIds } }, { projection: { name: 1, kind: 1, deletedAt: 1 } })
            .toArray();
        const result: Record<string, ProjectNameEntry> = {};
        for (const doc of docs) {
            result[doc._id.toHexString()] = {
                name: typeof doc.name === "string" ? doc.name : "",
                deleted: doc.deletedAt instanceof Date,
                kind: doc.kind === "kiosk" ? "kiosk" : "project",
            };
        }
        return result;
    }
}
