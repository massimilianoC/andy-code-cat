import { z } from "zod";
import {
    RECORD_KEY_MAX_LENGTH,
    RECORD_KEY_PATTERN,
    RESERVED_RECORD_FIELD_KEYS,
    recordCollectionIdSchema,
    recordKeySchema,
    type RecordCollectionDefinitionInput,
    type RecordFieldInput,
} from "./projectRecords";

/**
 * Site data (D3b): project records read by the generated site (PROMPT_PIPELINE_AND_CONTRACTS_REVIEW
 * §8, PROJECT_DATA_STORE.md §9.2). The model DECLARES collections in `serviceManifest.collections`
 * and writes `data-andy-list` markers; the owner approves the collections at publish; the site reads
 * published records and public fields only, through the platform runtime's `data` module.
 *
 * Everything the site may do with records is in this file: the declaration the model writes, the
 * query a list sends, the codes a read refuses with, the in-memory query of the preview and export
 * kit (`ANDY_DATA_QUERY_SOURCE`, the same semantics as the public route), the browser module and
 * its prompt lines.
 */

export const SITE_DATA_LIMITS = {
    collectionsPerManifest: 4,
    fieldsPerCollection: 12,
    seedPerCollection: 24,
    indexedPerCollection: 3,
    textMaxLength: 2_000,
    enumOptions: 20,
    /** Public read page size: default and maximum. */
    defaultLimit: 20,
    maxLimit: 50,
    /** `expand` names at most this many ref fields. */
    maxExpand: 2,
    /** A list holding a nested list reads one page per parent: at most this many parents. */
    maxNestedParents: 12,
    /** Records per collection the workspace preview carries inline. */
    previewRecordsPerCollection: 200,
} as const;

export const SITE_DATA_FIELD_TYPES = ["text", "number", "boolean", "date", "enum", "url", "ref"] as const;
export type SiteDataFieldType = (typeof SITE_DATA_FIELD_TYPES)[number];

/**
 * A declared field id: lowercase letters, digits and underscore. Lowercase because the HTML parser
 * lowercases attribute names (`data-andy-where-<field>`); a subset of the store's field keys.
 */
export const siteDataFieldIdSchema = z.string().regex(/^[a-z][a-z0-9_]{0,31}$/, "Lowercase letters, digits and underscore, starting with a letter");

export const siteDataSeedValueSchema = z.union([z.string().max(SITE_DATA_LIMITS.textMaxLength), z.number().finite(), z.boolean()]).nullable();
export type SiteDataSeedValue = z.infer<typeof siteDataSeedValueSchema>;

export const siteDataFieldDeclarationSchema = z.object({
    id: siteDataFieldIdSchema,
    type: z.enum(SITE_DATA_FIELD_TYPES),
    label: z.string().trim().min(1).max(60),
    required: z.boolean(),
    indexed: z.boolean(),
    options: z.array(z.string().trim().min(1).max(80)).min(1).max(SITE_DATA_LIMITS.enumOptions).nullish().transform((value) => value ?? undefined),
    collection: recordCollectionIdSchema.nullish().transform((value) => value ?? undefined),
}).strict().superRefine((field, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, message });
    if (field.id === "key" || (RESERVED_RECORD_FIELD_KEYS as readonly string[]).includes(field.id)) issue(`"${field.id}" is reserved`);
    if ((field.type === "enum") !== (field.options !== undefined)) issue("enum fields, and only they, list options");
    if ((field.type === "ref") !== (field.collection !== undefined)) issue("ref fields, and only they, name a collection");
});
export type SiteDataFieldDeclaration = z.infer<typeof siteDataFieldDeclarationSchema>;

/**
 * A seed record as the model writes it: the key, then one `{ field, value }` per value. A list of
 * pairs, not an object keyed by field, so that strict structured-output providers can enforce it
 * (their schemas allow no free-form keys).
 */
export const siteDataSeedRecordSchema = z.object({
    key: recordKeySchema,
    values: z.array(z.object({ field: siteDataFieldIdSchema, value: siteDataSeedValueSchema }).strict()).max(SITE_DATA_LIMITS.fieldsPerCollection),
}).strict();
export type SiteDataSeedRecord = z.infer<typeof siteDataSeedRecordSchema>;

export const siteDataCollectionDeclarationSchema = z.object({
    id: recordCollectionIdSchema,
    label: z.string().trim().min(1).max(60),
    fields: z.array(siteDataFieldDeclarationSchema).min(1).max(SITE_DATA_LIMITS.fieldsPerCollection),
    seed: z.array(siteDataSeedRecordSchema).max(SITE_DATA_LIMITS.seedPerCollection),
}).strict().superRefine((collection, ctx) => {
    const issue = (message: string, path: (string | number)[]) => ctx.addIssue({ code: z.ZodIssueCode.custom, message, path });
    const ids = collection.fields.map((field) => field.id);
    if (new Set(ids).size !== ids.length) issue("field ids repeat", ["fields"]);
    if (collection.fields.filter((field) => field.indexed).length > SITE_DATA_LIMITS.indexedPerCollection) {
        issue(`at most ${SITE_DATA_LIMITS.indexedPerCollection} indexed fields`, ["fields"]);
    }
    if (!collection.fields.some((field) => field.type === "text" && field.required)) {
        issue("a collection needs a required text field (its title)", ["fields"]);
    }
    const known = new Set(ids);
    const keys = new Set<string>();
    collection.seed.forEach((record, index) => {
        if (keys.has(record.key)) issue("seed keys repeat", ["seed", index, "key"]);
        keys.add(record.key);
        for (const value of record.values) {
            if (!known.has(value.field)) issue(`unknown field "${value.field}"`, ["seed", index, "values"]);
        }
    });
});
export type SiteDataCollectionDeclaration = z.infer<typeof siteDataCollectionDeclarationSchema>;

/** Checks that span collections: unique ids, ref targets declared in the same manifest. */
export function refineSiteDataCollections(collections: readonly SiteDataCollectionDeclaration[], ctx: z.RefinementCtx): void {
    const ids = new Set<string>();
    collections.forEach((collection, index) => {
        if (ids.has(collection.id)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["collections", index, "id"], message: "collection ids must be unique" });
        ids.add(collection.id);
    });
    collections.forEach((collection, index) => {
        for (const field of collection.fields) {
            if (field.type !== "ref") continue;
            if (field.collection === collection.id || !ids.has(field.collection!)) {
                ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["collections", index, "fields"], message: `ref "${field.id}" must name another collection of this manifest` });
            }
        }
    });
}

/** The provider-facing strict JSON Schema of `collections` (every property required, nulls for absent). */
export const SITE_DATA_COLLECTIONS_JSON_SCHEMA = {
    anyOf: [
        {
            type: "array",
            maxItems: SITE_DATA_LIMITS.collectionsPerManifest,
            items: {
                type: "object",
                properties: {
                    id: { type: "string", pattern: "^[a-z][a-z0-9-]{0,31}$" },
                    label: { type: "string", minLength: 1, maxLength: 60 },
                    fields: {
                        type: "array",
                        minItems: 1,
                        maxItems: SITE_DATA_LIMITS.fieldsPerCollection,
                        items: {
                            type: "object",
                            properties: {
                                id: { type: "string", pattern: "^[a-z][a-z0-9_]{0,31}$" },
                                type: { type: "string", enum: [...SITE_DATA_FIELD_TYPES] },
                                label: { type: "string", minLength: 1, maxLength: 60 },
                                required: { type: "boolean" },
                                indexed: { type: "boolean" },
                                options: { anyOf: [{ type: "array", minItems: 1, maxItems: SITE_DATA_LIMITS.enumOptions, items: { type: "string" } }, { type: "null" }] },
                                collection: { anyOf: [{ type: "string" }, { type: "null" }] },
                            },
                            required: ["id", "type", "label", "required", "indexed", "options", "collection"],
                            additionalProperties: false,
                        },
                    },
                    seed: {
                        type: "array",
                        maxItems: SITE_DATA_LIMITS.seedPerCollection,
                        items: {
                            type: "object",
                            properties: {
                                key: { type: "string", pattern: "^[a-z0-9]+(?:-[a-z0-9]+)*$", maxLength: RECORD_KEY_MAX_LENGTH },
                                values: {
                                    type: "array",
                                    items: {
                                        type: "object",
                                        properties: {
                                            field: { type: "string" },
                                            value: { type: ["string", "number", "boolean", "null"] },
                                        },
                                        required: ["field", "value"],
                                        additionalProperties: false,
                                    },
                                },
                            },
                            required: ["key", "values"],
                            additionalProperties: false,
                        },
                    },
                },
                required: ["id", "label", "fields", "seed"],
                additionalProperties: false,
            },
        },
        { type: "null" },
    ],
} as const;

const SITE_DATA_FIELD_TYPE_SYNONYMS: Record<string, SiteDataFieldType> = {
    string: "text", textarea: "text", longtext: "text", richtext: "text", email: "text", tel: "text", phone: "text",
    integer: "number", int: "number", float: "number", decimal: "number", price: "number",
    bool: "boolean", checkbox: "boolean", flag: "boolean",
    datetime: "date", timestamp: "date",
    select: "enum", choice: "enum", radio: "enum",
    link: "url", uri: "url", image: "url",
    reference: "ref", relation: "ref",
};

/**
 * The fields of the model's collections read leniently, like the forms (applyFormAliases; owner,
 * 2026-12-04: strict instructions, lenient reading). Only what has one obvious value is filled:
 * a missing `indexed` or `required` is false (the declaration's own default, as in the store), a
 * boolean written as a string is a boolean, a missing `options`/`collection` is absent, a known
 * synonym of a type is that type. Ids, labels and seed values are never changed or invented.
 *
 * Production, 2026-12-07: a collection whose fields left out `indexed` made the whole manifest
 * invalid, and with it a correct contact form, twice in a row.
 */
export function normalizeSiteDataFields(collections: unknown): unknown {
    if (!Array.isArray(collections)) return collections;
    const asBoolean = (value: unknown): unknown => value === "true" ? true : value === "false" ? false : value ?? false;
    return collections.map((collection) => {
        if (!collection || typeof collection !== "object" || Array.isArray(collection)) return collection;
        const fields = (collection as { fields?: unknown }).fields;
        if (!Array.isArray(fields)) return collection;
        return {
            ...(collection as object),
            fields: fields.map((raw) => {
                if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
                const field = { ...(raw as Record<string, unknown>) };
                field.required = asBoolean(field.required);
                field.indexed = asBoolean(field.indexed);
                if (typeof field.type === "string") {
                    const type = field.type.trim().toLowerCase();
                    field.type = (SITE_DATA_FIELD_TYPES as readonly string[]).includes(type) ? type : SITE_DATA_FIELD_TYPE_SYNONYMS[type] ?? field.type;
                }
                if (field.options === undefined) field.options = null;
                if (field.collection === undefined) field.collection = null;
                return field;
            }),
        };
    });
}

/**
 * What the model may write instead of the pairs: `{ key, title: "…", … }`. Accepted and turned into
 * pairs before validation, like the other lossless manifest repairs; everything else is validated.
 */
export function normalizeSiteDataSeed(collections: unknown): unknown {
    if (!Array.isArray(collections)) return collections;
    return collections.map((collection) => {
        if (!collection || typeof collection !== "object") return collection;
        const seed = (collection as { seed?: unknown }).seed;
        if (seed === undefined || seed === null) return { ...(collection as object), seed: [] };
        if (!Array.isArray(seed)) return collection;
        return {
            ...(collection as object),
            seed: seed.map((record) => {
                if (!record || typeof record !== "object" || Array.isArray((record as { values?: unknown }).values)) return record;
                const { key, ...rest } = record as Record<string, unknown>;
                return { key, values: Object.entries(rest).map(([field, value]) => ({ field, value: value ?? null })) };
            }),
        };
    });
}

/** The seed of a declaration as `{ key, data }`, nulls dropped. */
export function seedRecordData(record: SiteDataSeedRecord): { key: string; data: Record<string, string | number | boolean> } {
    const data: Record<string, string | number | boolean> = {};
    for (const { field, value } of record.values) {
        if (value !== null && value !== "") data[field] = value;
    }
    return { key: record.key, data };
}

/**
 * The store definition a declaration becomes when the owner approves it: a public-read content
 * collection. `text` is a single-line text field when it is the title or indexed (the store
 * indexes only those), multi-line otherwise; every field is public unless the owner unticked it.
 */
export function collectionDefinitionFromDeclaration(declaration: SiteDataCollectionDeclaration, publicFields?: readonly string[]): RecordCollectionDefinitionInput {
    const title = declaration.fields.find((field) => field.type === "text" && field.required)!;
    const isPublic = (id: string) => publicFields === undefined || publicFields.includes(id);
    return {
        id: declaration.id,
        label: declaration.label,
        kind: "content",
        access: "public_read",
        titleField: title.id,
        fields: declaration.fields.map((field) => recordFieldFromDeclaration(field, field.id === title.id, isPublic(field.id))),
    };
}

export function recordFieldFromDeclaration(field: SiteDataFieldDeclaration, isTitle: boolean, isPublic: boolean): RecordFieldInput {
    const base = { key: field.id, label: field.label, required: field.required, indexed: field.indexed, public: isPublic };
    switch (field.type) {
        case "text":
            return isTitle || field.indexed
                ? { ...base, type: "text", maxLength: isTitle ? 200 : SITE_DATA_LIMITS.textMaxLength }
                : { ...base, type: "longtext", maxLength: SITE_DATA_LIMITS.textMaxLength };
        case "enum":
            return { ...base, type: "enum", options: field.options };
        case "ref":
            return { ...base, type: "ref", refCollection: field.collection };
        default:
            return { ...base, type: field.type };
    }
}

/** Store types a declared type may meet in an existing collection without a conflict. */
export function storeTypesFor(type: SiteDataFieldType): readonly string[] {
    return type === "text" ? ["text", "longtext"] : [type];
}

// ── Approval and publish ─────────────────────────────────────────────────────────────────────

export const approveSiteDataCollectionsSchema = z.object({
    snapshotId: z.string().min(1).max(120),
    collections: z.array(z.object({
        id: recordCollectionIdSchema,
        publicFields: z.array(siteDataFieldIdSchema).max(SITE_DATA_LIMITS.fieldsPerCollection),
        importSeed: z.boolean(),
    }).strict()).min(1).max(SITE_DATA_LIMITS.collectionsPerManifest),
}).strict();
export type ApproveSiteDataCollectionsInput = z.infer<typeof approveSiteDataCollectionsSchema>;

/** Why a declared collection waits for the owner: it does not exist yet, or it would change. */
export type SiteDataApprovalChange = "new" | "fields_added" | "made_public";

export interface SiteDataPendingCollectionDto {
    id: string;
    label: string;
    change: SiteDataApprovalChange;
    fields: Array<{ id: string; label: string; type: SiteDataFieldType; required: boolean; collection?: string }>;
    /** New fields only, for `fields_added`. */
    addedFields?: string[];
    seedCount: number;
}

/** Body of `409 DATA_COLLECTIONS_NOT_APPROVED`. */
export interface SiteDataApprovalRequiredDto {
    code: "DATA_COLLECTIONS_NOT_APPROVED";
    snapshotId: string;
    collections: SiteDataPendingCollectionDto[];
}

/** Body of `409 DATA_SCHEMA_CONFLICT`. */
export interface SiteDataSchemaConflictDto {
    code: "DATA_SCHEMA_CONFLICT";
    conflicts: Array<{ collectionId: string; field: string; declared: SiteDataFieldType; stored: string }>;
}

export interface SiteDataApprovalResultDto {
    collections: Array<{ id: string; outcome: "created" | "widened" | "unchanged"; imported: number }>;
    /** Seed records not imported: the key exists already, or a value is not valid. */
    skipped: Array<{ collectionId: string; key: string; reason: "exists" | "invalid" | "reference" }>;
}

/** Seeds of a bound collection are never imported again; the publish says so. */
export interface SiteDataSeedIgnoredDto {
    id: string;
    existingRecords: number;
    /** Seed records of this version that are not in the collection. */
    ignoredSeedRecords: number;
}

// ── Public read ──────────────────────────────────────────────────────────────────────────────

export const SITE_DATA_ERROR_CODES = ["DATA_UNAVAILABLE", "DATA_COLLECTION_NOT_FOUND", "DATA_RECORD_NOT_FOUND", "DATA_QUERY_INVALID"] as const;
export type SiteDataErrorCode = (typeof SITE_DATA_ERROR_CODES)[number];

/** Server-only refusals of the public route, besides the codes the runtime knows. */
export type SiteDataRouteErrorCode = SiteDataErrorCode | "DATA_SITE_NOT_FOUND" | "DATA_SITE_SUSPENDED" | "DATA_SITE_HOST_REFUSED" | "DATA_RATE_LIMITED";

export type SiteDataScalar = string | number | boolean;
/** What a list or a `get` returns: the record's key and its public fields; a ref is the target's key, or the target itself when expanded (null when it is missing or not published). */
export type SiteDataRecord = { key: string } & Record<string, SiteDataScalar | null | ({ key: string } & Record<string, SiteDataScalar>)>;

export interface SiteDataQuery {
    where?: Record<string, SiteDataScalar>;
    sort?: string;
    limit?: number;
    cursor?: string;
    expand?: string[];
}

export interface SiteDataPage {
    items: SiteDataRecord[];
    next: string | null;
}

/**
 * Query string of `GET /p/{publishId}/_pf/data/{collectionId}`: `limit`, `sort`, `cursor`,
 * `expand=a,b`, `where.<field>=value`. Field names are checked against the collection afterwards.
 */
export function parseSiteDataQueryString(query: Record<string, unknown>): SiteDataQuery | null {
    const single = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);
    const out: SiteDataQuery = {};
    for (const [name, raw] of Object.entries(query)) {
        const value = single(raw);
        if (value === undefined) return null;
        if (name === "limit") {
            if (!/^\d{1,3}$/.test(value)) return null;
            out.limit = Number(value);
        } else if (name === "sort") out.sort = value;
        else if (name === "cursor") out.cursor = value;
        else if (name === "expand") out.expand = value === "" ? [] : value.split(",");
        else if (name.startsWith("where.")) {
            out.where = out.where ?? {};
            out.where[name.slice(6)] = value;
        } else return null;
    }
    return out;
}

/** The fields of a collection the query rules need, as the dataset and the server both know them. */
export interface SiteDataFieldShape {
    id: string;
    type: string;
    indexed: boolean;
    collection?: string;
}

/** A dataset read in memory: the workspace preview builds one, the export kit ships one. */
export interface SiteDataDataset {
    collections: Record<string, {
        /** `seed`: example records of the version, not approved yet. `project`: the project's records. */
        source?: "seed" | "project";
        fields: SiteDataFieldShape[];
        /** In creation order. Ref values are the target's key. `__draft` only in the owner's preview. */
        records: Array<{ key: string; __draft?: boolean } & Record<string, unknown>>;
    }>;
}

/** The `data` part of the runtime config (`data-andy-config`). */
export interface AndyDataRuntimeConfig {
    /** Collections the delivered version declares; a list naming another one is refused. */
    collections: string[];
    /** Published site: same-origin base of the public read (`/p/{publishId}/_pf/data`). */
    base?: string;
    /** Workspace preview: the records, inline. */
    dataset?: SiteDataDataset;
}

export type NormalizedSiteDataQuery =
    | { ok: true; where: Array<{ field: SiteDataFieldShape; value: SiteDataScalar }>; sort: { field: SiteDataFieldShape; direction: 1 | -1 } | null; limit: number; offset: number; expand: SiteDataFieldShape[] }
    | { ok: false };

const CURSOR = /^c([1-9]\d{0,5})$/;

export function siteDataCursor(offset: number): string {
    return `c${offset}`;
}

function normalizeDateValue(value: string): number | null {
    const time = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00.000Z` : value);
    return Number.isNaN(time) ? null : time;
}

/** Coerces a `where` value to the field's type; null when it cannot be one. */
export function coerceSiteDataWhereValue(field: SiteDataFieldShape, value: SiteDataScalar): SiteDataScalar | null {
    if (field.type === "number") {
        const number = typeof value === "number" ? value : Number(value);
        return typeof value === "boolean" || String(value).trim() === "" || !Number.isFinite(number) ? null : number;
    }
    if (field.type === "boolean") {
        if (value === true || value === "true") return true;
        if (value === false || value === "false") return false;
        return null;
    }
    if (typeof value !== "string" && typeof value !== "number") return null;
    const text = String(value);
    if (field.type === "date") return normalizeDateValue(text) === null ? null : text;
    return text.length > 0 && text.length <= SITE_DATA_LIMITS.textMaxLength ? text : null;
}

/**
 * The query rules, the same for the public route and for `ANDY_DATA_QUERY_SOURCE` (one contract
 * test runs one table against both): `where` and `sort` name indexed fields (never a ref for
 * `sort`), `expand` names at most two ref fields, `limit` 1..50, the cursor is opaque.
 */
export function normalizeSiteDataQuery(fields: readonly SiteDataFieldShape[], query: SiteDataQuery): NormalizedSiteDataQuery {
    const byId = new Map(fields.map((field) => [field.id, field]));
    const limit = query.limit ?? SITE_DATA_LIMITS.defaultLimit;
    if (!Number.isInteger(limit) || limit < 1 || limit > SITE_DATA_LIMITS.maxLimit) return { ok: false };
    let offset = 0;
    if (query.cursor !== undefined) {
        const match = CURSOR.exec(query.cursor);
        if (!match) return { ok: false };
        offset = Number(match[1]);
    }
    let sort: { field: SiteDataFieldShape; direction: 1 | -1 } | null = null;
    if (query.sort !== undefined) {
        const descending = query.sort.startsWith("-");
        const field = byId.get(descending ? query.sort.slice(1) : query.sort);
        if (!field || !field.indexed || field.type === "ref") return { ok: false };
        sort = { field, direction: descending ? -1 : 1 };
    }
    const where: Array<{ field: SiteDataFieldShape; value: SiteDataScalar }> = [];
    for (const [id, raw] of Object.entries(query.where ?? {})) {
        const field = byId.get(id);
        if (!field || !field.indexed) return { ok: false };
        const value = coerceSiteDataWhereValue(field, raw);
        if (value === null) return { ok: false };
        where.push({ field, value });
    }
    const expandIds = query.expand ?? [];
    if (expandIds.length > SITE_DATA_LIMITS.maxExpand) return { ok: false };
    const expand: SiteDataFieldShape[] = [];
    for (const id of expandIds) {
        const field = byId.get(id);
        if (!field || field.type !== "ref" || expand.includes(field)) return { ok: false };
        expand.push(field);
    }
    return { ok: true, where, sort, limit, offset, expand };
}

/**
 * Browser source of the in-memory query (preview and export kit): a function
 * `andyDataQuery(dataset, collectionId, query, key)` returning `{ items, next }` (list) or one
 * record (`key` given), or throwing an object with `code`. Same rules and order as the public
 * route: filter, stable sort with missing values lowest, creation order otherwise, page, expand.
 */
export const ANDY_DATA_QUERY_SOURCE = String.raw`
function andyDataQuery(dataset, name, query, key) {
  var fail = function (code) { var e = new Error(code); e.code = code; return e; };
  var cols = dataset && dataset.collections;
  var col = cols && Object.prototype.hasOwnProperty.call(cols, name) ? cols[name] : null;
  if (!col) throw fail("DATA_COLLECTION_NOT_FOUND");
  var fields = {};
  col.fields.forEach(function (f) { fields[f.id] = f; });
  query = query || {};
  var expand = query.expand || [];
  if (!Array.isArray(expand) || expand.length > ${SITE_DATA_LIMITS.maxExpand}) throw fail("DATA_QUERY_INVALID");
  for (var x = 0; x < expand.length; x++) {
    if (!fields[expand[x]] || fields[expand[x]].type !== "ref" || expand.indexOf(expand[x]) !== x) throw fail("DATA_QUERY_INVALID");
  }
  var time = function (v) { var t = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(v) ? v + "T00:00:00.000Z" : v); return isNaN(t) ? null : t; };
  var shape = function (rec, c, refs) {
    var out = { key: rec.key };
    c.fields.forEach(function (f) { var v = rec[f.id]; if (v !== undefined && v !== null && v !== "" && (refs || f.type !== "ref")) out[f.id] = v; });
    if (rec.__draft) out.__draft = true;
    return out;
  };
  // A ref reads as the target's key, or (expanded, one level) its fields without refs; null when the target is not in the data.
  var present = function (rec) {
    var out = shape(rec, col, true);
    col.fields.forEach(function (f) {
      if (f.type !== "ref" || out[f.id] === undefined) return;
      var target = cols[f.collection];
      var hit = null;
      if (target) for (var i = 0; i < target.records.length; i++) if (target.records[i].key === out[f.id]) { hit = target.records[i]; break; }
      out[f.id] = !hit ? null : expand.indexOf(f.id) >= 0 ? shape(hit, target, false) : hit.key;
    });
    return out;
  };
  if (key !== undefined) {
    for (var k = 0; k < col.records.length; k++) if (col.records[k].key === key) return present(col.records[k]);
    throw fail("DATA_RECORD_NOT_FOUND");
  }
  var limit = query.limit === undefined ? ${SITE_DATA_LIMITS.defaultLimit} : query.limit;
  if (typeof limit !== "number" || limit % 1 !== 0 || limit < 1 || limit > ${SITE_DATA_LIMITS.maxLimit}) throw fail("DATA_QUERY_INVALID");
  var offset = 0;
  if (query.cursor !== undefined) {
    var cm = /^c([1-9]\d{0,5})$/.exec(String(query.cursor));
    if (!cm) throw fail("DATA_QUERY_INVALID");
    offset = Number(cm[1]);
  }
  var coerce = function (f, v) {
    if (f.type === "number") { var n = typeof v === "number" ? v : Number(v); return typeof v === "boolean" || String(v).trim() === "" || !isFinite(n) ? null : n; }
    if (f.type === "boolean") { if (v === true || v === "true") return true; if (v === false || v === "false") return false; return null; }
    if (typeof v !== "string" && typeof v !== "number") return null;
    var s = String(v);
    if (f.type === "date") return time(s) === null ? null : s;
    return s.length > 0 && s.length <= ${SITE_DATA_LIMITS.textMaxLength} ? s : null;
  };
  var where = [];
  var wq = query.where || {};
  for (var wk in wq) {
    if (!Object.prototype.hasOwnProperty.call(wq, wk)) continue;
    var wf = fields[wk];
    if (!wf || !wf.indexed) throw fail("DATA_QUERY_INVALID");
    var wv = coerce(wf, wq[wk]);
    if (wv === null) throw fail("DATA_QUERY_INVALID");
    where.push({ f: wf, v: wv });
  }
  var sort = null;
  if (query.sort !== undefined) {
    var desc = String(query.sort).charAt(0) === "-";
    var sf = fields[desc ? String(query.sort).slice(1) : String(query.sort)];
    if (!sf || !sf.indexed || sf.type === "ref") throw fail("DATA_QUERY_INVALID");
    sort = { f: sf, d: desc ? -1 : 1 };
  }
  var same = function (f, stored, wanted) {
    if (stored === undefined || stored === null) return false;
    if (f.type === "date") return time(String(stored)) === time(String(wanted));
    return stored === wanted;
  };
  var rows = col.records.map(function (rec, at) { return { rec: rec, at: at }; }).filter(function (row) {
    for (var i = 0; i < where.length; i++) if (!same(where[i].f, row.rec[where[i].f.id], where[i].v)) return false;
    return true;
  });
  if (sort) {
    var val = function (rec) {
      var v = rec[sort.f.id];
      if (v === undefined || v === null || v === "") return null;
      return sort.f.type === "date" ? time(String(v)) : v;
    };
    rows.sort(function (a, b) {
      var va = val(a.rec), vb = val(b.rec);
      var c = va === vb ? 0 : va === null ? -1 : vb === null ? 1 : va < vb ? -1 : 1;
      return c !== 0 ? c * sort.d : a.at - b.at;
    });
  }
  var page = rows.slice(offset, offset + limit).map(function (row) { return present(row.rec); });
  return { items: page, next: offset + limit < rows.length ? "c" + (offset + limit) : null, source: col.source };
}
`;

/**
 * Presets whose sites keep repeated content as project data (Layer V teaches DATA LISTS): the
 * multi-page website first, where lists and detail pages meet.
 */
export const SITE_DATA_PRESET_IDS = ["website-multipage"] as const;

export function presetUsesSiteData(presetId: string | null | undefined): boolean {
    return Boolean(presetId) && (SITE_DATA_PRESET_IDS as readonly string[]).includes(presetId as string);
}

/** Markers that put the `data` module in the plan. */
export const ANDY_DATA_ACTIVATION = /\bdata-andy-(?:list|record)\b|\bAndy\s*\.\s*data\b/;

/**
 * Prompt lines (Layer V, presets that keep content as data: `website-multipage`). Generated text
 * only from here.
 */
export const ANDY_DATA_PROMPT_BLOCK = [
    "## DATA LISTS (platform contract)",
    `DATA LISTS: repeated content the owner will edit (events, products, team, menu, news) is data, not markup: never write the items in HTML or in a JS array. Declare each collection in serviceManifest.collections (version "service-manifest-v2"; forms, if any, go in the same manifest): { id, label, fields: [{ id, type: text|number|boolean|date|enum|url|ref, label, required, indexed, options, collection }], seed: [{ key, values: [{ field, value }] }] } — max ${SITE_DATA_LIMITS.collectionsPerManifest} collections, ${SITE_DATA_LIMITS.fieldsPerCollection} fields, ${SITE_DATA_LIMITS.indexedPerCollection} indexed, ${SITE_DATA_LIMITS.seedPerCollection} seed records; field ids are lowercase with underscores; the first required text field is the title; a ref value is the key of a record of the other collection; keys are lowercase words joined by hyphens.`,
    "In HTML: <div data-andy-list='events' data-andy-sort='date' data-andy-limit='12'><template>one item: <h3 data-andy-field='title'></h3> <time data-andy-field='date'></time> <span data-andy-field='category.name'></span> <p data-andy-if='sold_out'>Sold out</p></template><p data-andy-empty hidden>…</p></div>. Filter with data-andy-where-<field>='value' (indexed fields only). A list inside a template may use '{key}' (data-andy-where-category='{key}') to show the children of that record. Detail page: <section data-andy-page='event' data-andy-record='events'> with data-andy-field elements, linked from a list item with <a data-andy-link='event'>. The platform fills the lists: write no fetch and no rendering code.",
].join("\n");

/**
 * Browser source of the `data` module: the body of a `(core, Andy)` function. Reads go through the
 * `data` transport the delivery names (`core.transport("data")`): on a published site the public
 * route, in the workspace preview the dataset inline in the config; the export kit's transport
 * reads its own dataset through `core.localData(dataset)`. Never `innerHTML`.
 */
export const ANDY_DATA_SOURCE = String.raw`
${ANDY_DATA_QUERY_SOURCE}
var dataConfig = core.config().data || null;
var root = document.documentElement;
var italian = String(root.lang || "it").toLowerCase().indexOf("it") === 0;
var UNAVAILABLE = italian ? "Contenuti non disponibili." : "Content not available.";
var NOT_FOUND = italian ? "Contenuto non trovato." : "Content not found.";
var CODES = ${JSON.stringify(SITE_DATA_ERROR_CODES)};
var KEY = ${RECORD_KEY_PATTERN.toString()};
var NAME = /^[a-z][a-z0-9-]{0,31}$/;
try {
  var style = document.createElement("style");
  style.setAttribute("data-andy-data", "");
  style.textContent = "[data-andy-list]>template{display:none}[data-andy-notice]{margin:0 0 1em;padding:.75em 1em;border:1px solid currentColor}";
  (document.head || root).appendChild(style);
} catch (e) {}

function localData(dataset) {
  var run = function (name, query, key) {
    return new Promise(function (resolve) { resolve(andyDataQuery(dataset, name, query, key)); });
  };
  return {
    list: function (name, query) { return run(name, query); },
    get: function (name, key, query) { return run(name, query, key); },
  };
}
function httpData(base) {
  var read = function (path, query) {
    var params = [];
    query = query || {};
    if (query.limit !== undefined) params.push("limit=" + encodeURIComponent(query.limit));
    if (query.sort !== undefined) params.push("sort=" + encodeURIComponent(query.sort));
    if (query.cursor !== undefined) params.push("cursor=" + encodeURIComponent(query.cursor));
    if (query.expand && query.expand.length) params.push("expand=" + encodeURIComponent(query.expand.join(",")));
    var where = query.where || {};
    for (var k in where) if (Object.prototype.hasOwnProperty.call(where, k)) params.push("where." + encodeURIComponent(k) + "=" + encodeURIComponent(where[k]));
    return fetch(base + path + (params.length ? "?" + params.join("&") : ""), {
      method: "GET", headers: { "Accept": "application/json" }, credentials: "omit", cache: "no-store", redirect: "error",
    }).then(function (response) {
      return response.json().then(function (body) { return body; }, function () { return null; }).then(function (body) {
        if (response.ok && body) return body;
        throw { code: body && typeof body.code === "string" ? body.code : "DATA_UNAVAILABLE" };
      });
    }, function () { throw { code: "DATA_UNAVAILABLE" }; });
  };
  return {
    list: function (name, query) { return read("/" + encodeURIComponent(name), query); },
    get: function (name, key, query) { return read("/" + encodeURIComponent(name) + "/" + encodeURIComponent(key), { expand: query && query.expand }); },
  };
}
core.localData = localData;
if (dataConfig && typeof dataConfig.base === "string" && dataConfig.base.indexOf("/p/") === 0) core.registerTransport("data", "platform", httpData(dataConfig.base));
else if (dataConfig && dataConfig.dataset) core.registerTransport("data", "platform", localData(dataConfig.dataset));

function refusal(op, error) {
  var code = error && typeof error.code === "string" && CODES.indexOf(error.code) >= 0 ? error.code : "DATA_UNAVAILABLE";
  return core.refuse("data", op, code);
}
function declared(name) {
  return Boolean(dataConfig && Array.isArray(dataConfig.collections) && dataConfig.collections.indexOf(name) >= 0);
}
function call(op, name, query, key) {
  if (typeof name !== "string" || !NAME.test(name)) return Promise.reject(core.refuse("data", op, "DATA_QUERY_INVALID"));
  if (key !== undefined && (typeof key !== "string" || !KEY.test(key))) return Promise.reject(core.refuse("data", op, "DATA_RECORD_NOT_FOUND"));
  if (!declared(name)) return Promise.reject(core.refuse("data", op, "DATA_COLLECTION_NOT_FOUND"));
  var transport = core.transport("data");
  if (!transport) return Promise.reject(core.refuse("data", op, "DATA_UNAVAILABLE"));
  var pending;
  try { pending = key === undefined ? transport.list(name, query || {}) : transport.get(name, key, query || {}); }
  catch (e) { return Promise.reject(refusal(op, e)); }
  return Promise.resolve(pending).then(function (result) {
    if (key === undefined && result && typeof result === "object" && "source" in result) {
      var copy = { items: result.items, next: result.next };
      Object.defineProperty(copy, "source", { value: result.source, enumerable: false });
      return copy;
    }
    return result;
  }, function (e) { throw refusal(op, e); });
}

function valueAt(record, path) {
  var parts = path.split(".");
  var value = record[parts[0]];
  if (parts.length === 2) value = value && typeof value === "object" ? value[parts[1]] : undefined;
  return value;
}
function blank(value) { return value === undefined || value === null || value === "" || value === false; }
function own(rootEl, selector) {
  // Elements of this item only: not those inside a nested list's template or items.
  return Array.prototype.filter.call(rootEl.querySelectorAll(selector), function (el) {
    var list = el.parentElement ? el.parentElement.closest("[data-andy-list]") : null;
    return !list || !rootEl.contains(list) || list === rootEl;
  });
}
function fill(item, record) {
  var lang = root.lang || undefined;
  own(item, "[data-andy-if]").forEach(function (el) {
    if (blank(valueAt(record, el.getAttribute("data-andy-if")))) el.parentNode && el.parentNode.removeChild(el);
  });
  own(item, "[data-andy-field]").forEach(function (el) {
    var value = valueAt(record, el.getAttribute("data-andy-field"));
    if (value === undefined || value === null || typeof value === "object") { el.textContent = ""; return; }
    var tag = el.tagName;
    if (tag === "A") {
      if (typeof value === "string" && /^https?:\/\//i.test(value)) el.setAttribute("href", value);
      return;
    }
    if (tag === "TIME" && typeof value === "string") {
      var time = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(value) ? value + "T00:00:00Z" : value);
      el.setAttribute("datetime", value);
      if (!isNaN(time)) {
        try { el.textContent = new Intl.DateTimeFormat(lang, value.length === 10 ? { dateStyle: "long", timeZone: "UTC" } : { dateStyle: "long", timeStyle: "short" }).format(new Date(time)); return; } catch (e) {}
      }
      el.textContent = value;
      return;
    }
    if (typeof value === "number") {
      try { el.textContent = new Intl.NumberFormat(lang).format(value); return; } catch (e) {}
    }
    if (typeof value === "boolean") return;
    el.textContent = String(value);
  });
  own(item, "a[data-andy-link]").forEach(function (el) {
    el.setAttribute("href", "#/" + el.getAttribute("data-andy-link") + "/" + record.key);
  });
  own(item, "[data-andy-list]").forEach(function (list) { renderList(list, record.key); });
}
function expandOf(scope) {
  var expand = [];
  Array.prototype.forEach.call(scope.querySelectorAll("[data-andy-field],[data-andy-if]"), function (el) {
    var path = el.getAttribute("data-andy-field") || el.getAttribute("data-andy-if") || "";
    var dot = path.indexOf(".");
    if (dot > 0 && expand.indexOf(path.slice(0, dot)) < 0) expand.push(path.slice(0, dot));
  });
  return expand;
}
function notice(container, text, code) {
  container.setAttribute("data-andy-state", "error");
  var old = container.querySelector(":scope > [data-andy-notice]");
  if (old) old.parentNode.removeChild(old);
  var p = document.createElement("p");
  p.setAttribute("role", "status");
  p.setAttribute("data-andy-notice", "");
  p.setAttribute("data-andy-code", code);
  p.textContent = text;
  container.insertBefore(p, container.firstChild);
}
function renderList(container, parentKey) {
  var name = container.getAttribute("data-andy-list") || "";
  var templates = Array.prototype.filter.call(container.children, function (c) { return c.tagName === "TEMPLATE"; });
  var empty = Array.prototype.filter.call(container.children, function (c) { return c.hasAttribute("data-andy-empty"); })[0] || null;
  Array.prototype.forEach.call(container.querySelectorAll(":scope > [data-andy-item]"), function (c) { c.parentNode.removeChild(c); });
  container.removeAttribute("data-andy-state");
  var query = { expand: [] };
  var bad = templates.length !== 1;
  var limitAttr = container.getAttribute("data-andy-limit");
  if (limitAttr !== null) { query.limit = /^\d{1,3}$/.test(limitAttr) ? Number(limitAttr) : -1; }
  var sortAttr = container.getAttribute("data-andy-sort");
  if (sortAttr) query.sort = sortAttr;
  Array.prototype.forEach.call(container.attributes, function (attr) {
    if (attr.name.indexOf("data-andy-where-") !== 0) return;
    query.where = query.where || {};
    var value = attr.value === "{key}" ? parentKey : attr.value;
    if (value === undefined) bad = true;
    query.where[attr.name.slice(16)] = value;
  });
  if (!bad) {
    query.expand = expandOf(templates[0].content);
    var nested = templates[0].content.querySelector("[data-andy-list]");
    if (nested && (query.limit === undefined || query.limit > ${SITE_DATA_LIMITS.maxNestedParents})) bad = true;
  }
  if (bad) {
    notice(container, UNAVAILABLE, "DATA_QUERY_INVALID");
    core.refuse("data", "list", "DATA_QUERY_INVALID");
    return Promise.resolve();
  }
  container.setAttribute("aria-busy", "true");
  return call("list", name, query).then(function (page) {
    var anchor = templates[0];
    page.items.forEach(function (record) {
      var fragment = templates[0].content.cloneNode(true);
      var nodes = Array.prototype.filter.call(fragment.childNodes, function (n) { return n.nodeType === 1; });
      nodes.forEach(function (node) {
        node.setAttribute("data-andy-item", record.key);
        if (record.__draft) node.setAttribute("data-andy-draft", "");
        fill(node, record);
      });
      anchor.parentNode.insertBefore(fragment, anchor.nextSibling);
      if (nodes.length) anchor = nodes[nodes.length - 1];
    });
    if (page.source === "seed") container.setAttribute("data-andy-source", "seed");
    if (empty) { if (page.items.length === 0) empty.removeAttribute("hidden"); else empty.setAttribute("hidden", ""); }
  }, function (error) {
    // An error is never shown as an empty list.
    if (empty) empty.setAttribute("hidden", "");
    notice(container, UNAVAILABLE, error && error.code ? error.code : "DATA_UNAVAILABLE");
  }).then(function () { container.removeAttribute("aria-busy"); });
}

var details = [];
function renderRecord(detail) {
  var page = detail.el.closest("[data-andy-page]");
  var match = /^#\/([a-z0-9-]+)\/([a-z0-9-]{1,48})$/.exec(location.hash);
  if (!page || !match || match[1] !== page.getAttribute("data-andy-page")) return;
  if (detail.shown === match[2]) return;
  detail.shown = match[2];
  var name = detail.el.getAttribute("data-andy-record");
  detail.el.setAttribute("aria-busy", "true");
  var fresh = detail.pristine.cloneNode(true);
  call("get", name, { expand: expandOf(detail.pristine) }, match[2]).then(function (record) {
    while (detail.el.firstChild) detail.el.removeChild(detail.el.firstChild);
    while (fresh.firstChild) detail.el.appendChild(fresh.firstChild);
    detail.el.removeAttribute("data-andy-state");
    detail.el.setAttribute("data-andy-key", record.key);
    fill(detail.el, record);
  }, function (error) {
    var code = error && error.code ? error.code : "DATA_UNAVAILABLE";
    notice(detail.el, code === "DATA_RECORD_NOT_FOUND" ? NOT_FOUND : UNAVAILABLE, code);
  }).then(function () { detail.el.removeAttribute("aria-busy"); });
}

core.registerModule({
  id: "data",
  mount: function () {
    Array.prototype.forEach.call(document.querySelectorAll("[data-andy-record]"), function (el) {
      var pristine = document.createDocumentFragment();
      Array.prototype.forEach.call(el.childNodes, function (n) { if (!(n.nodeType === 1 && n.hasAttribute("data-andy-anchor"))) pristine.appendChild(n.cloneNode(true)); });
      details.push({ el: el, pristine: pristine, shown: null });
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-andy-list]"), function (list) {
      if (list.closest("template") || (list.parentElement && list.parentElement.closest("[data-andy-list],[data-andy-record]"))) return;
      renderList(list);
    });
    var route = function () { details.forEach(renderRecord); };
    window.addEventListener("hashchange", route);
    route();
  },
});

core.expose("data", Object.freeze({
  list: function (collection, query) { return call("list", collection, query); },
  get: function (collection, key) { return call("get", collection, {}, key); },
}));
`;
