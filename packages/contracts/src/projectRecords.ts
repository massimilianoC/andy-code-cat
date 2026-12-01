import { z } from "zod";

/**
 * Project records — the `records` kind of the project data store (PROJECT_DATA_STORE.md §4.2,
 * §4.4, §7.1; phase D3a, owner side only).
 *
 * A project holds up to N **collections** (articles, products, events, …). Each collection has a
 * definition — its fields, typed and bounded — and the owner creates, edits and deletes its records
 * in the data panel. Collections come from **blueprints** (a fixed, tested set of collections with
 * their relations) or are defined by the owner. Nothing here is public yet: the `public` flag of a
 * field and the `published` status of a record are what D3b's public read will return, and the
 * only things it may return.
 */

/** Field types. `longtext` is plain multi-line text (no HTML); `ref` is the id of a record of a collection of the same project. */
export const RECORD_FIELD_TYPES = ["text", "longtext", "number", "boolean", "date", "enum", "email", "url", "image", "ref"] as const;
export type RecordFieldType = (typeof RECORD_FIELD_TYPES)[number];

export const PROJECT_RECORDS_LIMITS = {
    collectionsPerProject: 20,
    recordsPerProject: 10_000,
    bytesPerProject: 50 * 1024 * 1024,
    /** JSON size of one record's data. */
    recordBytes: 32 * 1024,
    fieldsPerCollection: 30,
    indexedFieldsPerCollection: 3,
    enumOptions: 50,
    /** Default and maximum length of a `text` / `longtext` value. */
    textMaxLength: 500,
    longtextMaxLength: 20_000,
    /** The owner is told in the panel when a project passes this share of a limit. */
    warnAtShare: 0.8,
} as const;

/** Collection ids are also the data panel's group ids and the blueprint references. */
export const recordCollectionIdSchema = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/, "Lowercase letters, digits and dashes, starting with a letter");
/** Field keys become property names of `data`: letters, digits and underscore only — never `$` or `.`. */
export const recordFieldKeySchema = z.string().regex(/^[a-z][a-zA-Z0-9_]{0,39}$/, "Letters, digits and underscore, starting with a lowercase letter");

/**
 * The public identifier of a record (D3b): unique in its collection, immutable, the value a site
 * uses in a `ref`, a filter and a detail route. The internal id is never exposed to a site.
 */
export const RECORD_KEY_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const RECORD_KEY_MAX_LENGTH = 48;
export const recordKeySchema = z.string().max(RECORD_KEY_MAX_LENGTH).regex(RECORD_KEY_PATTERN, "Lowercase words joined by single hyphens");

/** A key derived from free text: lowercase ascii words joined by hyphens, or "" when nothing is left. */
export function recordKeyFrom(text: string): string {
    return text
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, RECORD_KEY_MAX_LENGTH - 4)
        .replace(/-+$/g, "");
}

/** Names the record envelope already uses; a field may not shadow them in exports. */
export const RESERVED_RECORD_FIELD_KEYS = ["id", "key", "status", "createdAt", "updatedAt", "publishedAt", "revision", "schemaVersion"] as const;

const labelSchema = z.string().trim().min(1).max(80);

export const recordFieldSchema = z.object({
    key: recordFieldKeySchema,
    label: labelSchema,
    type: z.enum(RECORD_FIELD_TYPES),
    required: z.boolean().default(false),
    /** Copied into the record's index so it can be filtered and sorted on (max 3 per collection). */
    indexed: z.boolean().default(false),
    /** No two records of the collection hold the same value (case-insensitive). Requires `indexed`. */
    unique: z.boolean().default(false),
    /** May be returned by the public read of a published record (D3b). Never for drafts. */
    public: z.boolean().default(false),
    /** text / longtext */
    maxLength: z.number().int().min(1).max(PROJECT_RECORDS_LIMITS.longtextMaxLength).optional(),
    /** number */
    min: z.number().finite().optional(),
    max: z.number().finite().optional(),
    /** enum */
    options: z.array(z.string().trim().min(1).max(80)).min(1).max(PROJECT_RECORDS_LIMITS.enumOptions).optional(),
    /** ref: the collection whose records this field points to (same project). */
    refCollection: recordCollectionIdSchema.optional(),
}).strict().superRefine((field, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, message, path: [field.key] });
    if ((RESERVED_RECORD_FIELD_KEYS as readonly string[]).includes(field.key)) issue(`"${field.key}" is reserved`);
    if (field.maxLength !== undefined && field.type !== "text" && field.type !== "longtext") issue("maxLength applies to text fields only");
    if (field.type === "text" && (field.maxLength ?? 0) > PROJECT_RECORDS_LIMITS.textMaxLength * 4) issue("text is at most 2000 characters; use longtext");
    if ((field.min !== undefined || field.max !== undefined) && field.type !== "number") issue("min/max apply to number fields only");
    if (field.min !== undefined && field.max !== undefined && field.min > field.max) issue("min is above max");
    if ((field.type === "enum") !== (field.options !== undefined)) issue("enum fields, and only they, list their options");
    if (field.options && new Set(field.options).size !== field.options.length) issue("enum options repeat");
    if ((field.type === "ref") !== (field.refCollection !== undefined)) issue("ref fields, and only they, name refCollection");
    if (field.unique && !field.indexed) issue("a unique field must be indexed");
    if (field.unique && !["text", "email", "url"].includes(field.type)) issue("only text, email and url fields can be unique");
    if (field.indexed && field.type === "longtext") issue("longtext cannot be indexed");
});
export type RecordFieldInput = z.input<typeof recordFieldSchema>;
export type RecordField = z.infer<typeof recordFieldSchema>;

/**
 * `content`: records have a draft/published status, and only published ones can ever be public.
 * `table`: private management records (no status), always `owner_only`.
 */
export const RECORD_COLLECTION_KINDS = ["content", "table"] as const;
export const RECORD_ACCESS_POLICIES = ["owner_only", "public_read"] as const;

export const recordCollectionDefinitionSchema = z.object({
    id: recordCollectionIdSchema,
    label: labelSchema,
    kind: z.enum(RECORD_COLLECTION_KINDS).default("content"),
    access: z.enum(RECORD_ACCESS_POLICIES).default("owner_only"),
    /** The field shown as the record's name in lists and in ref pickers: a required text field. */
    titleField: recordFieldKeySchema,
    fields: z.array(recordFieldSchema).min(1).max(PROJECT_RECORDS_LIMITS.fieldsPerCollection),
}).strict().superRefine((definition, ctx) => {
    const issue = (message: string, path: (string | number)[] = []) => ctx.addIssue({ code: z.ZodIssueCode.custom, message, path });
    const keys = definition.fields.map((field) => field.key);
    if (new Set(keys).size !== keys.length) issue("field keys repeat", ["fields"]);
    const title = definition.fields.find((field) => field.key === definition.titleField);
    if (!title || title.type !== "text" || !title.required) issue("titleField must name a required text field", ["titleField"]);
    if (definition.fields.filter((field) => field.indexed).length > PROJECT_RECORDS_LIMITS.indexedFieldsPerCollection) {
        issue(`at most ${PROJECT_RECORDS_LIMITS.indexedFieldsPerCollection} indexed fields`, ["fields"]);
    }
    if (definition.kind === "table" && definition.access !== "owner_only") issue("table collections are owner_only", ["access"]);
});
export type RecordCollectionDefinitionInput = z.input<typeof recordCollectionDefinitionSchema>;
export type RecordCollectionDefinition = z.infer<typeof recordCollectionDefinitionSchema>;

// ── Blueprints ─────────────────────────────────────────────────────────────────────────────────

export const RECORD_BLUEPRINT_IDS = ["news", "catalogue", "events"] as const;
export type RecordBlueprintId = (typeof RECORD_BLUEPRINT_IDS)[number];

export interface RecordBlueprint {
    id: RecordBlueprintId;
    label: string;
    description: string;
    /** In creation order: a collection comes after the ones its ref fields point to. */
    collections: RecordCollectionDefinitionInput[];
}

const slugField = (label = "Slug"): RecordFieldInput => ({ key: "slug", label, type: "text", required: true, indexed: true, unique: true, public: true, maxLength: 120 });
const imageField = (key = "image", label = "Immagine"): RecordFieldInput => ({ key, label, type: "image", public: true });

/**
 * Blueprints of PROJECT_DATA_STORE.md §7.1 that need no public write: content only. Orders,
 * registrations and bookings carry server rules on visitor writes (stock, capacity, overlaps) and
 * come with the public track (D4).
 */
export const RECORD_BLUEPRINTS: Record<RecordBlueprintId, RecordBlueprint> = {
    news: {
        id: "news",
        label: "News / blog",
        description: "Articoli con categorie: titolo, slug, estratto, testo, immagine, data di pubblicazione.",
        collections: [
            {
                id: "article-categories", label: "Categorie articoli", kind: "content", access: "public_read", titleField: "name",
                fields: [
                    { key: "name", label: "Nome", type: "text", required: true, public: true, maxLength: 80 },
                    slugField(),
                ],
            },
            {
                id: "articles", label: "Articoli", kind: "content", access: "public_read", titleField: "title",
                fields: [
                    { key: "title", label: "Titolo", type: "text", required: true, public: true, maxLength: 200 },
                    slugField(),
                    { key: "excerpt", label: "Estratto", type: "longtext", public: true, maxLength: 600 },
                    { key: "body", label: "Testo", type: "longtext", public: true },
                    imageField("cover", "Copertina"),
                    { key: "category", label: "Categoria", type: "ref", refCollection: "article-categories", indexed: true, public: true },
                    { key: "publishedOn", label: "Data", type: "date", indexed: true, public: true },
                ],
            },
        ],
    },
    catalogue: {
        id: "catalogue",
        label: "Catalogo",
        description: "Prodotti con categorie: nome, slug, descrizione, prezzo, immagine, disponibilità.",
        collections: [
            {
                id: "product-categories", label: "Categorie prodotti", kind: "content", access: "public_read", titleField: "name",
                fields: [
                    { key: "name", label: "Nome", type: "text", required: true, public: true, maxLength: 80 },
                    slugField(),
                ],
            },
            {
                id: "products", label: "Prodotti", kind: "content", access: "public_read", titleField: "name",
                fields: [
                    { key: "name", label: "Nome", type: "text", required: true, public: true, maxLength: 200 },
                    slugField(),
                    { key: "description", label: "Descrizione", type: "longtext", public: true },
                    { key: "price", label: "Prezzo", type: "number", min: 0, public: true },
                    imageField(),
                    { key: "category", label: "Categoria", type: "ref", refCollection: "product-categories", indexed: true, public: true },
                    { key: "available", label: "Disponibile", type: "boolean", public: true },
                ],
            },
        ],
    },
    events: {
        id: "events",
        label: "Eventi",
        description: "Eventi con data di inizio e fine, luogo, descrizione, immagine e capienza.",
        collections: [
            {
                id: "events", label: "Eventi", kind: "content", access: "public_read", titleField: "title",
                fields: [
                    { key: "title", label: "Titolo", type: "text", required: true, public: true, maxLength: 200 },
                    slugField(),
                    { key: "startsAt", label: "Inizio", type: "date", required: true, indexed: true, public: true },
                    { key: "endsAt", label: "Fine", type: "date", public: true },
                    { key: "location", label: "Luogo", type: "text", public: true, maxLength: 200 },
                    { key: "description", label: "Descrizione", type: "longtext", public: true },
                    imageField(),
                    { key: "capacity", label: "Posti", type: "number", min: 0, public: true },
                ],
            },
        ],
    },
};

// ── Requests ───────────────────────────────────────────────────────────────────────────────────

export const createRecordCollectionsSchema = z.union([
    z.object({ blueprint: z.enum(RECORD_BLUEPRINT_IDS) }).strict(),
    z.object({ collection: recordCollectionDefinitionSchema }).strict(),
]);
export type CreateRecordCollectionsInput = z.input<typeof createRecordCollectionsSchema>;

/** The whole definition without its id (the path names it); the kind never changes. */
export const updateRecordCollectionSchema = z.object({
    definition: recordCollectionDefinitionSchema,
}).strict();

export const deleteRecordCollectionQuerySchema = z.object({
    /** Must equal the collection id: a typed confirmation. */
    confirm: z.string(),
});

export const RECORD_STATUSES = ["draft", "published"] as const;
export type RecordStatus = (typeof RECORD_STATUSES)[number];

export type RecordValue = string | number | boolean;

export const writeProjectRecordSchema = z.object({
    data: z.record(z.string(), z.unknown()),
    /** Create only: the record's key. Derived from the title when absent; it never changes afterwards. */
    key: recordKeySchema.optional(),
    /** Content collections only; a new record is a draft unless said otherwise. */
    status: z.enum(RECORD_STATUSES).optional(),
    /** Update only: the revision that was read. A write in between is refused (PROJECT_RECORD_STALE). */
    revision: z.number().int().min(1).optional(),
}).strict();
export type WriteProjectRecordInput = z.infer<typeof writeProjectRecordSchema>;

export const listProjectRecordsQuerySchema = z.object({
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    limit: z.coerce.number().int().min(1).max(500).default(50),
    status: z.enum(RECORD_STATUSES).optional(),
    search: z.string().trim().max(100).optional(),
});
export type ListProjectRecordsQuery = z.infer<typeof listProjectRecordsQuerySchema>;

// ── Responses ──────────────────────────────────────────────────────────────────────────────────

export interface RecordCollectionDto {
    definition: RecordCollectionDefinition;
    /** Raised when a field is removed or retyped; records keep the version they were written with. */
    schemaVersion: number;
    records: number;
    lastWriteAt?: string;
    createdAt: string;
    updatedAt: string;
}

export interface ProjectRecordsUsageDto {
    collections: number;
    records: number;
    bytes: number;
}

export interface ProjectRecordsOverviewDto {
    collections: RecordCollectionDto[];
    usage: ProjectRecordsUsageDto;
    limits: Record<keyof typeof PROJECT_RECORDS_LIMITS, number>;
}

export interface ProjectRecordDto {
    id: string;
    /** Public identifier, immutable (RECORD_KEY_PATTERN). */
    key: string;
    collectionId: string;
    /** null for table collections. */
    status: RecordStatus | null;
    schemaVersion: number;
    revision: number;
    data: Record<string, RecordValue>;
    sizeBytes: number;
    createdAt: string;
    updatedAt: string;
    publishedAt?: string;
}

export interface ProjectRecordPageDto {
    items: ProjectRecordDto[];
    total: number;
    page: number;
    limit: number;
}

export const PROJECT_RECORDS_ERROR_CODES = [
    "PROJECT_RECORDS_INVALID",
    "PROJECT_RECORDS_COLLECTION_NOT_FOUND",
    "PROJECT_RECORDS_COLLECTION_EXISTS",
    "PROJECT_RECORDS_COLLECTION_REFERENCED",
    "PROJECT_RECORDS_KIND_CHANGE",
    "PROJECT_RECORD_NOT_FOUND",
    "PROJECT_RECORD_STALE",
    "PROJECT_RECORD_REFERENCED",
    "PROJECT_RECORD_DUPLICATE",
    "PROJECT_RECORD_TOO_LARGE",
    "PROJECT_DATA_QUOTA_EXCEEDED",
    "PROJECT_DATA_CONFIRMATION_MISMATCH",
] as const;
export type ProjectRecordsErrorCode = (typeof PROJECT_RECORDS_ERROR_CODES)[number];

// ── Values ─────────────────────────────────────────────────────────────────────────────────────

export interface RecordDataIssue {
    field: string;
    code: "required" | "unknown_field" | "wrong_type" | "too_long" | "out_of_range" | "not_an_option" | "invalid_format";
}

export type RecordDataValidation =
    | { ok: true; data: Record<string, RecordValue> }
    | { ok: false; issues: RecordDataIssue[] };

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,63}$/;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
/** Asset ids and record ids: opaque, bounded, no path or operator characters. */
const OPAQUE_ID = /^[A-Za-z0-9_-]{1,64}$/;

function maxLengthOf(field: RecordField): number {
    return field.maxLength ?? (field.type === "longtext" ? PROJECT_RECORDS_LIMITS.longtextMaxLength : PROJECT_RECORDS_LIMITS.textMaxLength);
}

function normalizeDate(value: string): string | undefined {
    if (DATE_ONLY.test(value)) {
        const date = new Date(`${value}T00:00:00.000Z`);
        return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? undefined : value;
    }
    if (!/^\d{4}-\d{2}-\d{2}T/.test(value)) return undefined;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function normalizeUrl(value: string): string | undefined {
    try {
        const url = new URL(value);
        return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : undefined;
    } catch {
        return undefined;
    }
}

/**
 * Validates a record's data against its collection, the same way in the browser (the edit form)
 * and on the server (the authority). Empty strings and null mean "no value". Strings are trimmed;
 * dates are `YYYY-MM-DD` or ISO date-times; URLs only http(s). Existence of `ref` targets and of
 * `image` assets is checked by the server only.
 */
export function validateRecordData(definition: Pick<RecordCollectionDefinition, "fields">, input: Record<string, unknown>): RecordDataValidation {
    const issues: RecordDataIssue[] = [];
    const data: Record<string, RecordValue> = {};
    const known = new Set(definition.fields.map((field) => field.key));
    for (const key of Object.keys(input)) {
        if (!known.has(key)) issues.push({ field: key, code: "unknown_field" });
    }
    for (const field of definition.fields) {
        let value = input[field.key];
        if (typeof value === "string") value = value.trim();
        if (value === undefined || value === null || value === "") {
            if (field.required) issues.push({ field: field.key, code: "required" });
            continue;
        }
        const wrong = () => issues.push({ field: field.key, code: "wrong_type" });
        switch (field.type) {
            case "text":
            case "longtext": {
                if (typeof value !== "string") { wrong(); break; }
                if (field.type === "text" && /[\r\n]/.test(value)) { issues.push({ field: field.key, code: "invalid_format" }); break; }
                if (value.length > maxLengthOf(field)) { issues.push({ field: field.key, code: "too_long" }); break; }
                data[field.key] = value;
                break;
            }
            case "number": {
                const number = typeof value === "string" && value !== "" ? Number(value) : value;
                if (typeof number !== "number" || !Number.isFinite(number)) { wrong(); break; }
                if ((field.min !== undefined && number < field.min) || (field.max !== undefined && number > field.max)) {
                    issues.push({ field: field.key, code: "out_of_range" });
                    break;
                }
                data[field.key] = number;
                break;
            }
            case "boolean": {
                if (typeof value !== "boolean") { wrong(); break; }
                data[field.key] = value;
                break;
            }
            case "date": {
                const normalized = typeof value === "string" ? normalizeDate(value) : undefined;
                if (!normalized) { issues.push({ field: field.key, code: "invalid_format" }); break; }
                data[field.key] = normalized;
                break;
            }
            case "enum": {
                if (typeof value !== "string") { wrong(); break; }
                if (!field.options!.includes(value)) { issues.push({ field: field.key, code: "not_an_option" }); break; }
                data[field.key] = value;
                break;
            }
            case "email": {
                if (typeof value !== "string") { wrong(); break; }
                if (value.length > 254 || !EMAIL.test(value)) { issues.push({ field: field.key, code: "invalid_format" }); break; }
                data[field.key] = value.toLowerCase();
                break;
            }
            case "url": {
                const normalized = typeof value === "string" && value.length <= 2000 ? normalizeUrl(value) : undefined;
                if (!normalized) { issues.push({ field: field.key, code: "invalid_format" }); break; }
                data[field.key] = normalized;
                break;
            }
            case "image":
            case "ref": {
                if (typeof value !== "string") { wrong(); break; }
                if (!OPAQUE_ID.test(value)) { issues.push({ field: field.key, code: "invalid_format" }); break; }
                data[field.key] = value;
                break;
            }
        }
    }
    return issues.length > 0 ? { ok: false, issues } : { ok: true, data };
}

/** Size the server counts for a record: its data's JSON in UTF-8. */
export function recordDataBytes(data: Record<string, RecordValue>): number {
    return new TextEncoder().encode(JSON.stringify(data)).length;
}

/**
 * Whether replacing `previous` by `next` changes how stored records must be read: a field removed
 * or retyped, a ref pointing elsewhere, an enum option removed. Such a change raises schemaVersion.
 */
export function isBreakingRecordSchemaChange(previous: Pick<RecordCollectionDefinition, "fields">, next: Pick<RecordCollectionDefinition, "fields">): boolean {
    const after = new Map(next.fields.map((field) => [field.key, field]));
    return previous.fields.some((field) => {
        const replacement = after.get(field.key);
        if (!replacement || replacement.type !== field.type) return true;
        if (field.type === "ref" && replacement.refCollection !== field.refCollection) return true;
        if (field.type === "enum" && field.options!.some((option) => !replacement.options!.includes(option))) return true;
        return false;
    });
}
