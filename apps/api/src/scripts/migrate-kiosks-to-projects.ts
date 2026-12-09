/**
 * migrate-kiosks-to-projects.ts
 *
 * A kiosk is a project of kind "kiosk" (docs/specs/KIOSK_MODE.md §12.4). This moves every record of
 * the old `kiosks` collection into `projects`:
 *
 *   title          → the project's `name`
 *   guideProjectId → the project's `parentProjectId`
 *   slug, itemIds, status, skin, brand, updatedAt → `kiosk`
 *
 * and gives the new project id to the rows that named the old kiosk id: ledger rows (`kioskId`),
 * runs (`origin.kioskId`) and scores (`source.kioskId`).
 *
 * Idempotent: the project keeps the old record's id (`kiosk.legacyId`), so a kiosk already moved is
 * found by it, renamed or not, and only its references are rewritten. A slug that someone else holds
 * by now (another kiosk or a live site) is never taken: the kiosk moves without an address and the
 * owner gives it a new one. Run it with the API and the worker stopped, after the deploy and before
 * they start, so nothing claims an old slug in between. Nothing is deleted: the `kiosks` collection stays as it
 * is, unread, until the owner decides to drop it.
 *
 * Dry run by default: it reports what it would change and writes nothing. `--apply` writes.
 *
 * Run from the monorepo root, against a database you mean to change:
 *   npx tsx apps/api/src/scripts/migrate-kiosks-to-projects.ts            # dry run
 *   npx tsx apps/api/src/scripts/migrate-kiosks-to-projects.ts --apply    # writes
 * or, in the API container: node apps/api/dist/scripts/migrate-kiosks-to-projects.js [--apply]
 */

import path from "path";
import { config as loadEnv } from "dotenv";
import { MongoClient, ObjectId, type Db } from "mongodb";
import { isPublicSlugTaken } from "../infra/repositories/publicSlugNamespace";

/** The fields of an old kiosk record the migration reads. */
export interface LegacyKiosk {
    _id: string;
    ownerUserId: string;
    slug: string;
    title: string;
    itemIds?: string[];
    guideProjectId?: string | null;
    status: string;
    skin: string;
    brand: string;
    createdAt: Date;
    updatedAt: Date;
}

/** The rows that name a kiosk by id, by collection and field. */
export const KIOSK_REFERENCES: ReadonlyArray<{ collection: string; field: string }> = [
    { collection: "cost_transactions", field: "kioskId" },
    { collection: "background_runs", field: "origin.kioskId" },
    { collection: "leaderboard_scores", field: "source.kioskId" },
];

export function toKioskProject(legacy: LegacyKiosk, id: ObjectId, options: { keepSlug: boolean } = { keepSlug: true }): Record<string, unknown> {
    return {
        _id: id,
        ownerUserId: new ObjectId(legacy.ownerUserId),
        name: legacy.title,
        createdAt: legacy.createdAt,
        ...(legacy.guideProjectId ? { parentProjectId: legacy.guideProjectId } : {}),
        kind: "kiosk",
        kiosk: {
            legacyId: String(legacy._id),
            ...(options.keepSlug ? { slug: legacy.slug } : {}),
            itemIds: [...(legacy.itemIds ?? [])],
            status: legacy.status,
            skin: legacy.skin,
            brand: legacy.brand,
            updatedAt: legacy.updatedAt,
        },
    };
}

export interface MigrationReport {
    kiosks: number;
    inserted: number;
    alreadyMoved: number;
    /** Moved without an address: the old slug is someone else's by now. */
    slugConflicts: number;
    skippedInvalidOwner: number;
    references: Record<string, number>;
}

export async function migrateKiosksToProjects(db: Db, options: { apply: boolean }): Promise<MigrationReport> {
    const projects = db.collection("projects");
    const report: MigrationReport = { kiosks: 0, inserted: 0, alreadyMoved: 0, slugConflicts: 0, skippedInvalidOwner: 0, references: {} };
    for (const ref of KIOSK_REFERENCES) report.references[`${ref.collection}.${ref.field}`] = 0;

    for await (const legacy of db.collection<LegacyKiosk>("kiosks").find({})) {
        report.kiosks += 1;
        if (!ObjectId.isValid(legacy.ownerUserId)) {
            report.skippedInvalidOwner += 1;
            continue;
        }
        const existing = await projects.findOne({ kind: "kiosk", "kiosk.legacyId": String(legacy._id) }, { projection: { _id: 1 } });
        const id = existing?._id instanceof ObjectId ? existing._id : new ObjectId();
        if (existing) report.alreadyMoved += 1;
        else {
            report.inserted += 1;
            const keepSlug = !(await isPublicSlugTaken(db, legacy.slug));
            if (!keepSlug) report.slugConflicts += 1;
            if (options.apply) await projects.insertOne(toKioskProject(legacy, id, { keepSlug }));
        }
        for (const ref of KIOSK_REFERENCES) {
            const filter = { [ref.field]: legacy._id };
            const key = `${ref.collection}.${ref.field}`;
            if (options.apply) {
                const result = await db.collection(ref.collection).updateMany(filter, { $set: { [ref.field]: id.toHexString() } });
                report.references[key]! += result.modifiedCount;
            } else {
                report.references[key]! += await db.collection(ref.collection).countDocuments(filter);
            }
        }
    }
    return report;
}

async function main(): Promise<void> {
    loadEnv({ path: path.resolve(__dirname, "../../../.env") });
    loadEnv({ path: path.resolve(__dirname, "../../../../.env.docker") });
    const uri = process.env.MONGODB_URI;
    const dbName = process.env.MONGODB_DB_NAME ?? "andy-code-cat";
    if (!uri) {
        console.error("MONGODB_URI is not set. Make sure .env or .env.docker is present.");
        process.exit(1);
    }
    const apply = process.argv.includes("--apply");
    const client = new MongoClient(uri);
    await client.connect();
    try {
        const report = await migrateKiosksToProjects(client.db(dbName), { apply });
        console.log(apply ? "[migrate-kiosks-to-projects] applied" : "[migrate-kiosks-to-projects] DRY RUN — nothing written (pass --apply to write)");
        console.log(JSON.stringify(report, null, 2));
    } finally {
        await client.close();
    }
}

if (require.main === module) {
    main().catch((error: unknown) => {
        console.error("[migrate-kiosks-to-projects] failed:", error);
        process.exit(1);
    });
}
