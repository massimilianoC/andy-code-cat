import {
    PROJECT_RECORDS_LIMITS,
    RECORD_BLUEPRINTS,
    isBreakingRecordSchemaChange,
    recordKeyFrom,
    recordCollectionDefinitionSchema,
    recordDataBytes,
    validateRecordData,
    type CreateRecordCollectionsInput,
    type ListProjectRecordsQuery,
    type ProjectRecordDto,
    type ProjectRecordPageDto,
    type ProjectRecordsErrorCode,
    type ProjectRecordsOverviewDto,
    type RecordCollectionDefinition,
    type RecordCollectionDto,
    type RecordValue,
    type WriteProjectRecordInput,
} from "@andy-code-cat/contracts";
import {
    recordRef,
    uniqueKey,
    type ProjectRecord,
    type ProjectRecordWrite,
    type ProjectRecordsScope,
    type RecordCollection,
    type RecordIndexEntry,
} from "../../domain/entities/ProjectRecord";
import type { ProjectRecordRepository } from "../../domain/repositories/ProjectRecordRepository";
import type { RecordCollectionRepository } from "../../domain/repositories/RecordCollectionRepository";

/** Whether an asset id names an asset of the project (image fields). */
export interface RecordAssetLookup {
    exists(scope: ProjectRecordsScope, assetId: string): Promise<boolean>;
}

export type ProjectRecordsLimits = Record<"collectionsPerProject" | "recordsPerProject" | "bytesPerProject" | "recordBytes", number>;

const STATUS: Record<ProjectRecordsErrorCode, number> = {
    PROJECT_RECORDS_INVALID: 400,
    PROJECT_RECORDS_COLLECTION_NOT_FOUND: 404,
    PROJECT_RECORDS_COLLECTION_EXISTS: 409,
    PROJECT_RECORDS_COLLECTION_REFERENCED: 409,
    PROJECT_RECORDS_KIND_CHANGE: 409,
    PROJECT_RECORD_NOT_FOUND: 404,
    PROJECT_RECORD_STALE: 409,
    PROJECT_RECORD_REFERENCED: 409,
    PROJECT_RECORD_DUPLICATE: 409,
    PROJECT_RECORD_TOO_LARGE: 413,
    PROJECT_DATA_QUOTA_EXCEEDED: 409,
    PROJECT_DATA_CONFIRMATION_MISMATCH: 400,
};

export function projectRecordsError(code: ProjectRecordsErrorCode, userMessage: string, details?: unknown): Error {
    return Object.assign(new Error(userMessage), { statusCode: STATUS[code], code, userMessage, ...(details !== undefined ? { details } : {}) });
}

export function toRecordDto(record: ProjectRecord): ProjectRecordDto {
    return {
        id: record.id,
        key: record.key,
        collectionId: record.collectionId,
        status: record.status,
        schemaVersion: record.schemaVersion,
        revision: record.revision,
        data: record.data,
        sizeBytes: record.sizeBytes,
        createdAt: record.createdAt.toISOString(),
        updatedAt: record.updatedAt.toISOString(),
        ...(record.publishedAt ? { publishedAt: record.publishedAt.toISOString() } : {}),
    };
}

/** Index value of a field: dates sort as dates, everything else as stored. */
function indexValue(field: RecordCollectionDefinition["fields"][number], value: RecordValue): RecordIndexEntry["v"] {
    if (field.type === "date" && typeof value === "string") return new Date(value.length === 10 ? `${value}T00:00:00.000Z` : value);
    return value;
}

/** The derived parts of a stored record: index entries, unique keys, references, search text. */
export function deriveRecordWrite(
    collection: Pick<RecordCollection, "definition" | "schemaVersion">,
    data: Record<string, RecordValue>,
    status: ProjectRecordWrite["status"],
    publishedAt: Date | null,
): ProjectRecordWrite {
    const idx: RecordIndexEntry[] = [];
    const uniq: string[] = [];
    const refs: string[] = [];
    const text: string[] = [];
    for (const field of collection.definition.fields) {
        const value = data[field.key];
        if (value === undefined) continue;
        if (field.indexed) idx.push({ k: field.key, v: indexValue(field, value) });
        if (field.unique && typeof value === "string") uniq.push(uniqueKey(field.key, value));
        if (field.type === "ref" && typeof value === "string") refs.push(recordRef(field.refCollection!, value));
        if (typeof value === "string" && field.type !== "ref" && field.type !== "image") text.push(value);
    }
    return {
        schemaVersion: collection.schemaVersion,
        status,
        data,
        idx,
        uniq,
        refs,
        searchText: text.join("\n").toLowerCase().slice(0, 4000),
        sizeBytes: recordDataBytes(data),
        publishedAt,
    };
}

/**
 * The owner's records (PROJECT_DATA_STORE.md phase D3a): collections defined from blueprints or by
 * hand, and their records, edited in the data panel. Every rule that a stored record must satisfy
 * is checked here — field types and limits, references inside the project, unique values, quotas —
 * so a write that breaks one is refused with a stable code, never stored and repaired later.
 */
export class ManageProjectRecords {
    constructor(
        private readonly collections: RecordCollectionRepository,
        private readonly records: ProjectRecordRepository,
        private readonly assets: RecordAssetLookup,
        private readonly limits: ProjectRecordsLimits = PROJECT_RECORDS_LIMITS,
    ) { }

    // ── Collections ──────────────────────────────────────────────────────────────────────────────

    async overview(scope: ProjectRecordsScope): Promise<ProjectRecordsOverviewDto> {
        const [collections, counts, usage] = await Promise.all([
            this.collections.list(scope),
            this.records.countsByCollection(scope),
            this.records.usage(scope),
        ]);
        return {
            collections: collections.map((collection) => this.toCollectionDto(collection, counts.find((count) => count.collectionId === collection.id))),
            usage: { collections: collections.length, records: usage.records, bytes: usage.bytes },
            limits: { ...PROJECT_RECORDS_LIMITS, ...this.limits },
        };
    }

    async createCollections(scope: ProjectRecordsScope, input: CreateRecordCollectionsInput): Promise<RecordCollectionDto[]> {
        const definitions = "blueprint" in input
            ? RECORD_BLUEPRINTS[input.blueprint].collections.map((collection) => recordCollectionDefinitionSchema.parse(collection))
            : [recordCollectionDefinitionSchema.parse(input.collection)];

        const existing = await this.collections.list(scope);
        const known = new Set(existing.map((collection) => collection.id));
        for (const definition of definitions) {
            known.add(definition.id);
            this.assertRefTargets(definition, known);
        }

        const result = await this.collections.createMany(scope, definitions, this.limits.collectionsPerProject);
        if (result.outcome === "exists") {
            throw projectRecordsError("PROJECT_RECORDS_COLLECTION_EXISTS", `The project already has a collection "${result.collectionId}".`, { collectionId: result.collectionId });
        }
        if (result.outcome === "limit") {
            throw projectRecordsError("PROJECT_DATA_QUOTA_EXCEEDED", `A project holds at most ${this.limits.collectionsPerProject} collections.`);
        }
        return result.collections.map((collection) => this.toCollectionDto(collection));
    }

    async updateCollection(scope: ProjectRecordsScope, collectionId: string, definition: RecordCollectionDefinition): Promise<RecordCollectionDto> {
        if (definition.id !== collectionId) {
            throw projectRecordsError("PROJECT_RECORDS_INVALID", "A collection's id cannot change.");
        }
        const current = await this.collection(scope, collectionId);
        if (current.definition.kind !== definition.kind) {
            throw projectRecordsError("PROJECT_RECORDS_KIND_CHANGE", "A collection cannot change between content and table.");
        }
        const all = await this.collections.list(scope);
        this.assertRefTargets(definition, new Set(all.map((collection) => collection.id)));

        const schemaVersion = current.schemaVersion + (isBreakingRecordSchemaChange(current.definition, definition) ? 1 : 0);
        const next = { definition, schemaVersion };

        // Index entries, unique keys and references are derived from the definition: recompute
        // them for every stored record, and refuse before writing anything if a value that is now
        // unique is held twice.
        const { items } = await this.records.list(scope, { collectionId, skip: 0, limit: this.limits.recordsPerProject });
        const rewrites = items.map((record) => ({ record, write: deriveRecordWrite({ definition, schemaVersion: record.schemaVersion }, record.data, record.status, record.publishedAt ?? null) }));
        const seen = new Set<string>();
        for (const { write } of rewrites) {
            for (const key of write.uniq) {
                if (seen.has(key)) {
                    const field = key.split(":")[0]!;
                    throw projectRecordsError("PROJECT_RECORD_DUPLICATE", `Two records hold the same "${field}": make the values distinct before making it unique.`, { field });
                }
                seen.add(key);
            }
        }

        const updated = await this.collections.update(scope, collectionId, { ...next, expectedSchemaVersion: current.schemaVersion });
        if (!updated) throw projectRecordsError("PROJECT_RECORD_STALE", "The collection was changed meanwhile: reload it and try again.");
        for (const { record, write } of rewrites) {
            const outcome = await this.records.update({ ...scope, collectionId }, record.id, write, record.revision);
            if (outcome.outcome === "duplicate") {
                throw projectRecordsError("PROJECT_RECORD_DUPLICATE", `Two records hold the same "${outcome.field}".`, { field: outcome.field });
            }
        }
        const counts = await this.records.countsByCollection(scope);
        return this.toCollectionDto(updated, counts.find((count) => count.collectionId === collectionId));
    }

    async deleteCollection(scope: ProjectRecordsScope, collectionId: string, confirm: string): Promise<{ removed: number }> {
        if (confirm !== collectionId) {
            throw projectRecordsError("PROJECT_DATA_CONFIRMATION_MISMATCH", `Type "${collectionId}" to confirm.`);
        }
        await this.collection(scope, collectionId);
        const all = await this.collections.list(scope);
        const pointing = all.find((collection) => collection.id !== collectionId
            && collection.definition.fields.some((field) => field.type === "ref" && field.refCollection === collectionId));
        if (pointing) {
            throw projectRecordsError("PROJECT_RECORDS_COLLECTION_REFERENCED", `"${pointing.definition.label}" has a field that points to this collection: remove that field first.`, { collectionId: pointing.id });
        }
        await this.assertCollectionNotReferenced(scope, collectionId);
        const removed = await this.records.clear(scope, collectionId);
        await this.collections.delete(scope, collectionId);
        return { removed };
    }

    // ── Records ──────────────────────────────────────────────────────────────────────────────────

    async listRecords(scope: ProjectRecordsScope, collectionId: string, query: ListProjectRecordsQuery): Promise<ProjectRecordPageDto> {
        await this.collection(scope, collectionId);
        const { items, total } = await this.records.list(scope, {
            collectionId,
            status: query.status,
            search: query.search || undefined,
            skip: (query.page - 1) * query.limit,
            limit: query.limit,
        });
        return { items: items.map(toRecordDto), total, page: query.page, limit: query.limit };
    }

    async getRecord(scope: ProjectRecordsScope, collectionId: string, recordId: string): Promise<ProjectRecordDto> {
        await this.collection(scope, collectionId);
        const record = await this.records.get({ ...scope, collectionId }, recordId);
        if (!record) throw projectRecordsError("PROJECT_RECORD_NOT_FOUND", "This record does not exist.");
        return toRecordDto(record);
    }

    async createRecord(scope: ProjectRecordsScope, collectionId: string, input: WriteProjectRecordInput, ownerUserId: string): Promise<ProjectRecordDto> {
        const collection = await this.collection(scope, collectionId);
        if (input.revision !== undefined) throw projectRecordsError("PROJECT_RECORDS_INVALID", "A new record has no revision.");
        const status = this.statusOf(collection, input.status, "draft");
        const data = await this.validData(scope, collection, input.data);
        const write = deriveRecordWrite(collection, data, status, status === "published" ? new Date() : null);
        await this.assertQuota(scope, write.sizeBytes, 0, 1);

        const key = input.key ?? await this.freeKey({ ...scope, collectionId }, recordKeyFrom(String(data[collection.definition.titleField] ?? "")) || "record");
        const outcome = await this.records.create({ ...scope, collectionId }, write, { kind: "owner", id: ownerUserId }, key);
        return this.written(outcome);
    }

    /** `base`, else `base-2`, `base-3`, … — the first one no record of the collection holds. */
    private async freeKey(scope: Parameters<ProjectRecordRepository["findByKeys"]>[0], base: string): Promise<string> {
        const candidates = [base, ...Array.from({ length: 49 }, (_, index) => `${base}-${index + 2}`)];
        const taken = new Set((await this.records.findByKeys(scope, candidates)).map((record) => record.key));
        const free = candidates.find((candidate) => !taken.has(candidate));
        if (!free) throw projectRecordsError("PROJECT_RECORD_DUPLICATE", "Too many records share this title: give the record its own key.", { field: "key" });
        return free;
    }

    async updateRecord(scope: ProjectRecordsScope, collectionId: string, recordId: string, input: WriteProjectRecordInput): Promise<ProjectRecordDto> {
        const collection = await this.collection(scope, collectionId);
        if (input.revision === undefined) throw projectRecordsError("PROJECT_RECORDS_INVALID", "An update names the revision it read.");
        const current = await this.records.get({ ...scope, collectionId }, recordId);
        if (!current) throw projectRecordsError("PROJECT_RECORD_NOT_FOUND", "This record does not exist.");
        if (input.key !== undefined && input.key !== current.key) {
            throw projectRecordsError("PROJECT_RECORDS_INVALID", "A record's key never changes: a site may already link to it.", { field: "key" });
        }
        const status = this.statusOf(collection, input.status, current.status ?? "draft");
        const data = await this.validData(scope, collection, input.data);
        const publishedAt = status === "published" ? current.publishedAt ?? new Date() : null;
        const write = deriveRecordWrite(collection, data, status, publishedAt);
        await this.assertQuota(scope, write.sizeBytes, current.sizeBytes, 0);

        const outcome = await this.records.update({ ...scope, collectionId }, recordId, write, input.revision);
        return this.written(outcome);
    }

    async deleteRecord(scope: ProjectRecordsScope, collectionId: string, recordId: string): Promise<void> {
        await this.collection(scope, collectionId);
        if (await this.records.isReferenced(scope, recordRef(collectionId, recordId), recordId)) {
            throw projectRecordsError("PROJECT_RECORD_REFERENCED", "Another record points to this one: change that record first.");
        }
        if (!await this.records.delete({ ...scope, collectionId }, recordId)) {
            throw projectRecordsError("PROJECT_RECORD_NOT_FOUND", "This record does not exist.");
        }
    }

    /** Refuses to empty a collection while records of other collections point into it. */
    async assertCollectionNotReferenced(scope: ProjectRecordsScope, collectionId: string): Promise<void> {
        if (await this.records.isCollectionReferenced(scope, collectionId)) {
            throw projectRecordsError("PROJECT_RECORDS_COLLECTION_REFERENCED", "Records of another collection point to this one: change them first.");
        }
    }

    // ── Helpers ──────────────────────────────────────────────────────────────────────────────────

    private async collection(scope: ProjectRecordsScope, collectionId: string): Promise<RecordCollection> {
        const collection = await this.collections.get(scope, collectionId);
        if (!collection) throw projectRecordsError("PROJECT_RECORDS_COLLECTION_NOT_FOUND", "This collection does not exist.");
        return collection;
    }

    private toCollectionDto(collection: RecordCollection, count?: { records: number; lastWriteAt: Date }): RecordCollectionDto {
        return {
            definition: collection.definition,
            schemaVersion: collection.schemaVersion,
            records: count?.records ?? 0,
            ...(count ? { lastWriteAt: count.lastWriteAt.toISOString() } : {}),
            createdAt: collection.createdAt.toISOString(),
            updatedAt: collection.updatedAt.toISOString(),
        };
    }

    private assertRefTargets(definition: RecordCollectionDefinition, known: Set<string>): void {
        for (const field of definition.fields) {
            if (field.type === "ref" && !known.has(field.refCollection!)) {
                throw projectRecordsError("PROJECT_RECORDS_INVALID", `"${field.label}" points to "${field.refCollection}", which is not a collection of this project.`, { field: field.key });
            }
        }
    }

    private statusOf(collection: RecordCollection, requested: WriteProjectRecordInput["status"], fallback: "draft" | "published"): ProjectRecordWrite["status"] {
        if (collection.definition.kind === "table") {
            if (requested !== undefined) throw projectRecordsError("PROJECT_RECORDS_INVALID", "Records of a table have no draft or published status.");
            return null;
        }
        return requested ?? fallback;
    }

    private async validData(scope: ProjectRecordsScope, collection: RecordCollection, input: Record<string, unknown>): Promise<Record<string, RecordValue>> {
        const validation = validateRecordData(collection.definition, input);
        if (!validation.ok) {
            throw projectRecordsError("PROJECT_RECORDS_INVALID", "Some fields are not valid.", { issues: validation.issues });
        }
        const issues: Array<{ field: string; code: "invalid_reference" }> = [];
        for (const field of collection.definition.fields) {
            const value = validation.data[field.key];
            if (typeof value !== "string") continue;
            if (field.type === "ref") {
                const [found] = await this.records.existing({ ...scope, collectionId: field.refCollection! }, [value]);
                if (!found) issues.push({ field: field.key, code: "invalid_reference" });
            } else if (field.type === "image" && !await this.assets.exists(scope, value)) {
                issues.push({ field: field.key, code: "invalid_reference" });
            }
        }
        if (issues.length > 0) {
            throw projectRecordsError("PROJECT_RECORDS_INVALID", "Some fields point to something that does not exist in this project.", { issues });
        }
        if (recordDataBytes(validation.data) > this.limits.recordBytes) {
            throw projectRecordsError("PROJECT_RECORD_TOO_LARGE", `A record holds at most ${Math.round(this.limits.recordBytes / 1024)} KB.`);
        }
        return validation.data;
    }

    private async assertQuota(scope: ProjectRecordsScope, newBytes: number, replacedBytes: number, newRecords: number): Promise<void> {
        const usage = await this.records.usage(scope);
        if (usage.records + newRecords > this.limits.recordsPerProject) {
            throw projectRecordsError("PROJECT_DATA_QUOTA_EXCEEDED", `A project holds at most ${this.limits.recordsPerProject} records.`);
        }
        if (usage.bytes - replacedBytes + newBytes > this.limits.bytesPerProject) {
            throw projectRecordsError("PROJECT_DATA_QUOTA_EXCEEDED", `A project's records hold at most ${Math.round(this.limits.bytesPerProject / (1024 * 1024))} MB.`);
        }
    }

    private written(outcome: Awaited<ReturnType<ProjectRecordRepository["create"]>>): ProjectRecordDto {
        switch (outcome.outcome) {
            case "written": return toRecordDto(outcome.record);
            case "duplicate": throw projectRecordsError("PROJECT_RECORD_DUPLICATE", outcome.field === "key"
                ? "Another record of this collection already has this key."
                : `Another record already has this "${outcome.field}".`, { field: outcome.field });
            case "stale": throw projectRecordsError("PROJECT_RECORD_STALE", "The record was changed meanwhile: reload it and try again.");
            case "missing": throw projectRecordsError("PROJECT_RECORD_NOT_FOUND", "This record does not exist.");
        }
    }
}
