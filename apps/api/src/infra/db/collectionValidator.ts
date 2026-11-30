import type { Db, Document } from "mongodb";

/**
 * Puts a `$jsonSchema` validator on a collection (PROJECT_DATA_STORE.md §8.3: scope fields required
 * and typed on the new collections from day one). Run by the boot index step.
 *
 * A missing collection is created with the validator (`createCollection`, part of readWrite). An
 * existing one is changed only when its validator differs, because `collMod` needs more than
 * readWrite: on a least-privilege user (§8.4) an unchanged boot never asks for it.
 */
export async function ensureCollectionValidator(db: Db, collection: string, jsonSchema: Document): Promise<void> {
    const validator = { $jsonSchema: jsonSchema };
    const [existing] = await db.listCollections({ name: collection }).toArray() as Array<{ options?: { validator?: Document } }>;
    if (!existing) {
        try {
            await db.createCollection(collection, { validator, validationLevel: "strict", validationAction: "error" });
            return;
        } catch (error) {
            // Created concurrently by another process: fall through to the comparison below.
            if (!(error instanceof Error) || !/already exists/i.test(error.message)) throw error;
        }
    }
    const [current] = await db.listCollections({ name: collection }).toArray() as Array<{ options?: { validator?: Document } }>;
    if (JSON.stringify(current?.options?.validator ?? null) === JSON.stringify(validator)) return;
    await db.command({ collMod: collection, validator, validationLevel: "strict", validationAction: "error" });
}

/**
 * Runs the validator step and then the index step, so a validator that cannot be set (missing
 * privilege) never leaves the collection without its indexes; the validator's error is reported
 * after the indexes exist.
 */
export async function withCollectionValidator(db: Db, collection: string, jsonSchema: Document, createIndexes: () => Promise<unknown>): Promise<void> {
    const validatorError = await ensureCollectionValidator(db, collection, jsonSchema).then(() => null, (error: unknown) => error);
    await createIndexes();
    if (validatorError) throw validatorError;
}

/** The scope fields every capability document carries, as non-empty strings. */
export const SCOPE_PROPERTIES = {
    ownerUserId: { bsonType: "string", minLength: 1 },
    projectId: { bsonType: "string", minLength: 1 },
    instanceId: { bsonType: "string", minLength: 1 },
} as const;
