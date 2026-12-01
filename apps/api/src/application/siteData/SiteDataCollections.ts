import {
    SITE_DATA_LIMITS,
    collectionDefinitionFromDeclaration,
    collectionsOf,
    parseServiceManifest,
    recordCollectionDefinitionSchema,
    recordFieldFromDeclaration,
    recordFieldSchema,
    seedRecordData,
    storeTypesFor,
    type AndyDataRuntimeConfig,
    type ApproveSiteDataCollectionsInput,
    type RecordCollectionDefinition,
    type ServiceManifest,
    type SiteDataApprovalRequiredDto,
    type SiteDataApprovalResultDto,
    type SiteDataCollectionDeclaration,
    type SiteDataDataset,
    type SiteDataPendingCollectionDto,
    type SiteDataSchemaConflictDto,
    type SiteDataSeedIgnoredDto,
} from "@andy-code-cat/contracts";
import type { ProjectRecord, ProjectRecordsScope, RecordCollection } from "../../domain/entities/ProjectRecord";
import type { PreviewSnapshotRepository } from "../../domain/repositories/PreviewSnapshotRepository";
import type { ProjectRecordRepository } from "../../domain/repositories/ProjectRecordRepository";
import type { RecordCollectionRepository } from "../../domain/repositories/RecordCollectionRepository";
import type { ManageProjectRecords } from "../projectRecords/ManageProjectRecords";

/**
 * The owner's side of site data (D3b, PROMPT_PIPELINE_AND_CONTRACTS_REVIEW §8.3): what a version
 * declares against what the project holds. A version never writes project data; the owner approves
 * the collections at publish, and only then are they created (with their example records) or
 * widened. Publish is refused until then — with the collections to approve, or with the fields a
 * generation would retype, which the owner resolves in the data panel.
 */

export type SiteDataErrorCode = "DATA_COLLECTIONS_NOT_APPROVED" | "DATA_SCHEMA_CONFLICT" | "DATA_SNAPSHOT_NOT_FOUND" | "DATA_APPROVAL_INVALID";

const STATUS: Record<SiteDataErrorCode, number> = {
    DATA_COLLECTIONS_NOT_APPROVED: 409,
    DATA_SCHEMA_CONFLICT: 409,
    DATA_SNAPSHOT_NOT_FOUND: 404,
    DATA_APPROVAL_INVALID: 400,
};

export function siteDataError(code: SiteDataErrorCode, userMessage: string, details?: unknown): Error {
    return Object.assign(new Error(userMessage), { statusCode: STATUS[code], code, userMessage, ...(details !== undefined ? { details } : {}) });
}

interface Review {
    pending: SiteDataPendingCollectionDto[];
    conflicts: SiteDataSchemaConflictDto["conflicts"];
    seedIgnored: SiteDataSeedIgnoredDto[];
}

export interface SiteDataCollectionsDeps {
    collections: RecordCollectionRepository;
    records: ProjectRecordRepository;
    manage: Pick<ManageProjectRecords, "createCollections" | "updateCollection" | "createRecord">;
    snapshots: Pick<PreviewSnapshotRepository, "findById">;
}

function declaredFields(declaration: SiteDataCollectionDeclaration): SiteDataPendingCollectionDto["fields"] {
    return declaration.fields.map((field) => ({
        id: field.id,
        label: field.label,
        type: field.type,
        required: field.required,
        ...(field.collection ? { collection: field.collection } : {}),
    }));
}

/** The collections a stored manifest declares, read through the same parser as the model's output. */
function declaredCollections(manifest: unknown): SiteDataCollectionDeclaration[] {
    const parsed = parseServiceManifest(manifest);
    return parsed?.success ? collectionsOf(parsed.data) : [];
}

/** Declarations first after the ones their ref fields point to. */
function inRefOrder(declarations: readonly SiteDataCollectionDeclaration[]): SiteDataCollectionDeclaration[] {
    const byId = new Map(declarations.map((declaration) => [declaration.id, declaration]));
    const ordered: SiteDataCollectionDeclaration[] = [];
    const seen = new Set<string>();
    const visit = (declaration: SiteDataCollectionDeclaration) => {
        if (seen.has(declaration.id)) return;
        seen.add(declaration.id);
        for (const field of declaration.fields) {
            const target = field.type === "ref" ? byId.get(field.collection!) : undefined;
            if (target) visit(target);
        }
        ordered.push(declaration);
    };
    declarations.forEach(visit);
    return ordered;
}

/** Keys of `ids` records, per target collection: the public face of a stored ref. */
export async function refKeysOf(records: ProjectRecordRepository, scope: ProjectRecordsScope, definition: RecordCollectionDefinition, items: readonly ProjectRecord[]): Promise<Map<string, string>> {
    const keys = new Map<string, string>();
    for (const field of definition.fields) {
        if (field.type !== "ref") continue;
        const ids = [...new Set(items.map((item) => item.data[field.key]).filter((value): value is string => typeof value === "string"))];
        if (ids.length === 0) continue;
        for (const target of await records.findByIds({ ...scope, collectionId: field.refCollection! }, ids)) keys.set(target.id, target.key);
    }
    return keys;
}

export class SiteDataCollections {
    constructor(private readonly deps: SiteDataCollectionsDeps) { }

    /** Declared collections against the project: what waits for approval, what conflicts, which seeds are not imported. */
    async review(scope: ProjectRecordsScope, manifest: ServiceManifest | undefined): Promise<Review> {
        const review: Review = { pending: [], conflicts: [], seedIgnored: [] };
        const declarations = declaredCollections(manifest);
        if (declarations.length === 0) return review;
        const instances = new Map((await this.deps.collections.list(scope)).map((collection) => [collection.id, collection]));
        const counts = new Map((await this.deps.records.countsByCollection(scope)).map((count) => [count.collectionId, count.records]));

        for (const declaration of declarations) {
            const instance = instances.get(declaration.id);
            const base = { id: declaration.id, label: declaration.label, fields: declaredFields(declaration), seedCount: declaration.seed.length };
            if (!instance) {
                review.pending.push({ ...base, change: "new" });
                continue;
            }
            const stored = new Map(instance.definition.fields.map((field) => [field.key, field]));
            const added: string[] = [];
            for (const field of declaration.fields) {
                const current = stored.get(field.id);
                if (!current) { added.push(field.id); continue; }
                const retyped = !storeTypesFor(field.type).includes(current.type) || (field.type === "ref" && current.refCollection !== field.collection);
                if (retyped) review.conflicts.push({ collectionId: declaration.id, field: field.id, declared: field.type, stored: current.type });
                else if (field.indexed && !current.indexed) added.push(field.id);
            }
            if (instance.definition.kind === "table") {
                review.conflicts.push({ collectionId: declaration.id, field: "*", declared: "text", stored: "table" });
                continue;
            }
            if (added.length > 0) review.pending.push({ ...base, change: "fields_added", addedFields: added });
            else if (instance.definition.access !== "public_read") review.pending.push({ ...base, change: "made_public" });

            if (declaration.seed.length > 0) {
                const present = await this.deps.records.findByKeys({ ...scope, collectionId: declaration.id }, declaration.seed.map((record) => record.key));
                const ignored = declaration.seed.length - present.length;
                if (ignored > 0) review.seedIgnored.push({ id: declaration.id, existingRecords: counts.get(declaration.id) ?? 0, ignoredSeedRecords: ignored });
            }
        }
        return review;
    }

    /** What a version waits for before it can be published: the collections to approve, or null. */
    async pendingApproval(scope: ProjectRecordsScope, snapshotId: string): Promise<SiteDataApprovalRequiredDto | null> {
        const snapshot = await this.deps.snapshots.findById(scope.projectId, snapshotId);
        if (!snapshot) throw siteDataError("DATA_SNAPSHOT_NOT_FOUND", "This version does not exist.");
        const review = await this.review(scope, snapshot.serviceManifest);
        return review.pending.length > 0 ? { code: "DATA_COLLECTIONS_NOT_APPROVED", snapshotId, collections: review.pending } : null;
    }

    /**
     * The publish gate: refuses with `DATA_SCHEMA_CONFLICT` or `DATA_COLLECTIONS_NOT_APPROVED`, or
     * returns the seeds that will not be imported (said in the publish response, never silent).
     */
    async assertPublishable(scope: ProjectRecordsScope, manifest: ServiceManifest | undefined, snapshotId: string): Promise<SiteDataSeedIgnoredDto[]> {
        const review = await this.review(scope, manifest);
        if (review.conflicts.length > 0) {
            const details: SiteDataSchemaConflictDto = { code: "DATA_SCHEMA_CONFLICT", conflicts: review.conflicts };
            throw siteDataError("DATA_SCHEMA_CONFLICT", "This version gives a different type to a field of a collection that already holds records. Change the collection in the data panel, or ask for a version that keeps the field as it is.", details);
        }
        if (review.pending.length > 0) {
            const details: SiteDataApprovalRequiredDto = { code: "DATA_COLLECTIONS_NOT_APPROVED", snapshotId, collections: review.pending };
            throw siteDataError("DATA_COLLECTIONS_NOT_APPROVED", "This site reads data collections that you have not approved yet: approve them, then publish again.", details);
        }
        return review.seedIgnored;
    }

    /**
     * Creates or widens the approved collections of a version, in ref order, and imports the
     * example records of the ones it creates. Idempotent: a second approval finds the collections
     * and changes nothing; an existing record is never overwritten.
     */
    async approve(scope: ProjectRecordsScope, input: ApproveSiteDataCollectionsInput): Promise<SiteDataApprovalResultDto> {
        const snapshot = await this.deps.snapshots.findById(scope.projectId, input.snapshotId);
        if (!snapshot) throw siteDataError("DATA_SNAPSHOT_NOT_FOUND", "This version does not exist.");
        const declarations = declaredCollections(snapshot.serviceManifest);
        const requested = new Map(input.collections.map((item) => [item.id, item]));
        for (const id of requested.keys()) {
            if (!declarations.some((declaration) => declaration.id === id)) {
                throw siteDataError("DATA_APPROVAL_INVALID", `This version does not declare "${id}".`, { collectionId: id });
            }
        }
        const review = await this.review(scope, snapshot.serviceManifest);
        if (review.conflicts.length > 0) {
            throw siteDataError("DATA_SCHEMA_CONFLICT", "A field would change type: resolve it in the data panel first.", { code: "DATA_SCHEMA_CONFLICT", conflicts: review.conflicts });
        }
        const instances = new Map((await this.deps.collections.list(scope)).map((collection) => [collection.id, collection]));
        // A ref needs its target: approved now, or already in the project.
        for (const declaration of declarations.filter((item) => requested.has(item.id))) {
            for (const field of declaration.fields) {
                if (field.type === "ref" && !requested.has(field.collection!) && !instances.has(field.collection!)) {
                    const missing = review.pending.filter((pending) => pending.id === field.collection);
                    throw siteDataError("DATA_COLLECTIONS_NOT_APPROVED", `"${declaration.label}" points to "${field.collection}": approve both.`, { code: "DATA_COLLECTIONS_NOT_APPROVED", snapshotId: input.snapshotId, collections: missing });
                }
            }
        }

        const result: SiteDataApprovalResultDto = { collections: [], skipped: [] };
        for (const declaration of inRefOrder(declarations).filter((item) => requested.has(item.id))) {
            const choice = requested.get(declaration.id)!;
            const publicFields = choice.publicFields.filter((id) => declaration.fields.some((field) => field.id === id));
            const instance = instances.get(declaration.id);
            if (!instance) {
                await this.deps.manage.createCollections(scope, { collection: recordCollectionDefinitionSchema.parse(collectionDefinitionFromDeclaration(declaration, publicFields)) });
                const imported = choice.importSeed ? await this.importSeed(scope, declaration, result) : 0;
                result.collections.push({ id: declaration.id, outcome: "created", imported });
                continue;
            }
            const widened = this.widened(instance, declaration, publicFields);
            if (widened) await this.deps.manage.updateCollection(scope, declaration.id, widened);
            result.collections.push({ id: declaration.id, outcome: widened ? "widened" : "unchanged", imported: 0 });
        }
        return result;
    }

    /** The instance with the declaration's missing fields (optional: stored records lack them), indexes, public flags and public access; null when nothing changes. */
    private widened(instance: RecordCollection, declaration: SiteDataCollectionDeclaration, publicFields: readonly string[]): RecordCollectionDefinition | null {
        const definition = instance.definition;
        const declared = new Map(declaration.fields.map((field) => [field.id, field]));
        let changed = definition.access !== "public_read";
        const fields = definition.fields.map((field) => {
            const wanted = declared.get(field.key);
            if (!wanted) return field;
            const isPublic = publicFields.includes(field.key);
            const indexed = field.indexed || wanted.indexed;
            if (isPublic !== field.public || indexed !== field.indexed) changed = true;
            return { ...field, public: isPublic, indexed };
        });
        for (const field of declaration.fields) {
            if (definition.fields.some((existing) => existing.key === field.id)) continue;
            changed = true;
            fields.push(recordFieldSchema.parse({ ...recordFieldFromDeclaration(field, false, publicFields.includes(field.id)), required: false }));
        }
        if (!changed) return null;
        if (fields.filter((field) => field.indexed).length > SITE_DATA_LIMITS.indexedPerCollection) {
            throw siteDataError("DATA_SCHEMA_CONFLICT", `"${definition.label}" would have more than ${SITE_DATA_LIMITS.indexedPerCollection} indexed fields.`, { code: "DATA_SCHEMA_CONFLICT", conflicts: [] });
        }
        return recordCollectionDefinitionSchema.parse({ ...definition, access: "public_read", fields });
    }

    private async importSeed(scope: ProjectRecordsScope, declaration: SiteDataCollectionDeclaration, result: SiteDataApprovalResultDto): Promise<number> {
        const refs = declaration.fields.filter((field) => field.type === "ref");
        let imported = 0;
        for (const seed of declaration.seed) {
            const { key, data } = seedRecordData(seed);
            const [existing] = await this.deps.records.findByKeys({ ...scope, collectionId: declaration.id }, [key]);
            if (existing) { result.skipped.push({ collectionId: declaration.id, key, reason: "exists" }); continue; }
            let missingRef = false;
            for (const field of refs) {
                const value = data[field.id];
                if (typeof value !== "string") continue;
                const [target] = await this.deps.records.findByKeys({ ...scope, collectionId: field.collection! }, [value]);
                if (!target) { missingRef = true; break; }
                data[field.id] = target.id;
            }
            if (missingRef) { result.skipped.push({ collectionId: declaration.id, key, reason: "reference" }); continue; }
            try {
                await this.deps.manage.createRecord(scope, declaration.id, { data, key, status: "published" }, scope.ownerUserId);
                imported += 1;
            } catch (error) {
                const code = (error as { code?: unknown }).code;
                if (code === "PROJECT_RECORDS_INVALID" || code === "PROJECT_RECORD_TOO_LARGE" || code === "PROJECT_RECORD_DUPLICATE") {
                    result.skipped.push({ collectionId: declaration.id, key, reason: "invalid" });
                    continue;
                }
                throw error;
            }
        }
        return imported;
    }

    /**
     * The workspace preview's data: for each declared collection, the project's records when the
     * collection exists (published and drafts, drafts marked, public fields), else the version's
     * seed, marked as such. Ref values are keys, as on the published site.
     */
    async previewData(scope: ProjectRecordsScope, snapshotId: string): Promise<AndyDataRuntimeConfig | null> {
        const snapshot = await this.deps.snapshots.findById(scope.projectId, snapshotId);
        if (!snapshot) throw siteDataError("DATA_SNAPSHOT_NOT_FOUND", "This version does not exist.");
        const declarations = declaredCollections(snapshot.serviceManifest);
        if (declarations.length === 0) return null;
        const instances = new Map((await this.deps.collections.list(scope)).map((collection) => [collection.id, collection]));
        const dataset: SiteDataDataset = { collections: {} };
        for (const declaration of declarations) {
            const instance = instances.get(declaration.id);
            if (!instance) {
                dataset.collections[declaration.id] = {
                    source: "seed",
                    fields: declaration.fields.map((field) => ({ id: field.id, type: field.type, indexed: field.indexed, ...(field.collection ? { collection: field.collection } : {}) })),
                    records: declaration.seed.map((seed) => { const { key, data } = seedRecordData(seed); return { ...data, key }; }),
                };
                continue;
            }
            const fields = instance.definition.fields.filter((field) => field.public);
            const { items } = await this.deps.records.list(scope, { collectionId: declaration.id, skip: 0, limit: SITE_DATA_LIMITS.previewRecordsPerCollection });
            items.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1));
            const refKeys = await refKeysOf(this.deps.records, scope, instance.definition, items);
            dataset.collections[declaration.id] = {
                source: "project",
                fields: fields.map((field) => ({ id: field.key, type: field.type === "longtext" ? "text" : field.type, indexed: field.indexed, ...(field.refCollection ? { collection: field.refCollection } : {}) })),
                records: items.map((item) => {
                    const record: SiteDataDataset["collections"][string]["records"][number] = { key: item.key };
                    for (const field of fields) {
                        const value = item.data[field.key];
                        if (value === undefined) continue;
                        record[field.key] = field.type === "ref" ? refKeys.get(String(value)) ?? null : value;
                    }
                    if (item.status !== "published") record.__draft = true;
                    return record;
                }),
            };
        }
        return { collections: declarations.map((declaration) => declaration.id), dataset };
    }
}
