import { z } from "zod";
import {
    SITE_DATA_COLLECTIONS_JSON_SCHEMA,
    SITE_DATA_LIMITS,
    normalizeSiteDataSeed,
    refineSiteDataCollections,
    siteDataCollectionDeclarationSchema,
    type SiteDataCollectionDeclaration,
} from "./siteData";

/**
 * Declarative service contract emitted by the LLM. It describes user intent and
 * allowed fields only; delivery configuration and executable behaviour remain
 * platform-owned.
 */
export const formKindSchema = z.enum([
    "contact",
    "commercial_lead",
    "quote_request",
    "booking_request",
    "newsletter_request",
    "feedback",
    "survey",
    "onboarding",
    "custom",
]);

export const formFieldTypeSchema = z.enum([
    "text",
    "email",
    "tel",
    "textarea",
    "number",
    "select",
    "radio",
    "checkbox",
    "date",
    "time",
    "url",
    "hidden_context",
]);

export const formDataCategorySchema = z.enum([
    "identity",
    "contact",
    "request",
    "preference",
    "consent",
    "context",
]);

const idSchema = z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(48);
const safeText = (max: number) => z.string().trim().min(1).max(max);

export const formFieldOptionSchema = z.object({
    value: z.string().trim().min(1).max(80),
    label: safeText(120),
}).strict();

export const formFieldSchema = z.object({
    id: idSchema,
    type: formFieldTypeSchema,
    label: safeText(120),
    description: z.string().trim().max(300).optional(),
    placeholder: z.string().trim().max(160).optional(),
    required: z.boolean(),
    autocomplete: z.string().trim().max(80).optional(),
    minLength: z.number().int().min(0).max(1000).optional(),
    maxLength: z.number().int().min(1).max(1000).optional(),
    min: z.number().finite().optional(),
    max: z.number().finite().optional(),
    patternKey: z.enum(["postal_code", "vat_id", "fiscal_code", "custom_safe"]).optional(),
    options: z.array(formFieldOptionSchema).min(1).max(20).optional(),
    dataCategory: formDataCategorySchema,
}).strict().superRefine((field, context) => {
    if (["select", "radio"].includes(field.type) && !field.options?.length) {
        context.addIssue({ code: z.ZodIssueCode.custom, path: ["options"], message: "select and radio fields require options" });
    }
    if (!["select", "radio"].includes(field.type) && field.options) {
        context.addIssue({ code: z.ZodIssueCode.custom, path: ["options"], message: "options are allowed only for select and radio fields" });
    }
    if (field.type === "hidden_context" && field.dataCategory !== "context") {
        context.addIssue({ code: z.ZodIssueCode.custom, path: ["dataCategory"], message: "hidden_context fields must be context data" });
    }
    if (field.minLength !== undefined && field.maxLength !== undefined && field.minLength > field.maxLength) {
        context.addIssue({ code: z.ZodIssueCode.custom, path: ["minLength"], message: "minLength cannot exceed maxLength" });
    }
    if (field.min !== undefined && field.max !== undefined && field.min > field.max) {
        context.addIssue({ code: z.ZodIssueCode.custom, path: ["min"], message: "min cannot exceed max" });
    }
});

export const formStepSchema = z.object({
    id: idSchema,
    title: safeText(120),
    description: z.string().trim().max(300).optional(),
    fields: z.array(formFieldSchema).min(1).max(5),
}).strict().superRefine((step, context) => {
    const ids = new Set<string>();
    for (const [index, field] of step.fields.entries()) {
        if (ids.has(field.id)) {
            context.addIssue({ code: z.ZodIssueCode.custom, path: ["fields", index, "id"], message: "field ids must be unique within a step" });
        }
        ids.add(field.id);
    }
});

export const formDefinitionSchema = z.object({
    id: idSchema,
    kind: formKindSchema,
    title: safeText(120),
    description: z.string().trim().max(500).optional(),
    purposeKey: idSchema,
    steps: z.array(formStepSchema).min(1).max(5),
    submitLabel: safeText(60),
    successMessage: safeText(300),
    privacyNoticeRef: z.literal("project-default"),
}).strict().superRefine((form, context) => {
    const stepIds = new Set<string>();
    const fieldIds = new Set<string>();
    for (const [stepIndex, step] of form.steps.entries()) {
        if (stepIds.has(step.id)) {
            context.addIssue({ code: z.ZodIssueCode.custom, path: ["steps", stepIndex, "id"], message: "step ids must be unique" });
        }
        stepIds.add(step.id);
        for (const [fieldIndex, field] of step.fields.entries()) {
            if (fieldIds.has(field.id)) {
                context.addIssue({ code: z.ZodIssueCode.custom, path: ["steps", stepIndex, "fields", fieldIndex, "id"], message: "field ids must be unique across a form" });
            }
            fieldIds.add(field.id);
        }
    }
    if (fieldIds.size > 20) {
        context.addIssue({ code: z.ZodIssueCode.custom, path: ["steps"], message: "a form cannot contain more than 20 fields" });
    }
    if (form.kind === "newsletter_request") {
        for (const requiredId of ["email", "privacy-acknowledgement", "marketing-consent"]) {
            if (!fieldIds.has(requiredId)) {
                context.addIssue({ code: z.ZodIssueCode.custom, path: ["steps"], message: `newsletter_request requires ${requiredId}` });
            }
        }
    }
});

export const serviceManifestSchema = z.object({
    version: z.literal("service-manifest-v1"),
    forms: z.array(formDefinitionSchema).min(1).max(5),
}).strict().superRefine((manifest, context) => {
    const ids = new Set<string>();
    for (const [index, form] of manifest.forms.entries()) {
        if (ids.has(form.id)) {
            context.addIssue({ code: z.ZodIssueCode.custom, path: ["forms", index, "id"], message: "form ids must be unique" });
        }
        ids.add(form.id);
    }
});

const nullableJsonSchema = (schema: Record<string, unknown>) => ({
    anyOf: [schema, { type: "null" }],
});

const formFieldOptionJsonSchema = {
    type: "object",
    properties: {
        value: { type: "string", minLength: 1, maxLength: 80 },
        label: { type: "string", minLength: 1, maxLength: 120 },
    },
    required: ["value", "label"],
    additionalProperties: false,
};

const formFieldJsonSchema = {
    type: "object",
    properties: {
        id: { type: "string", pattern: "^[a-z0-9]+(?:-[a-z0-9]+)*$", maxLength: 48 },
        type: { type: "string", enum: formFieldTypeSchema.options },
        label: { type: "string", minLength: 1, maxLength: 120 },
        description: nullableJsonSchema({ type: "string", maxLength: 300 }),
        placeholder: nullableJsonSchema({ type: "string", maxLength: 160 }),
        required: { type: "boolean" },
        autocomplete: nullableJsonSchema({ type: "string", maxLength: 80 }),
        minLength: nullableJsonSchema({ type: "integer", minimum: 0, maximum: 1000 }),
        maxLength: nullableJsonSchema({ type: "integer", minimum: 1, maximum: 1000 }),
        min: nullableJsonSchema({ type: "number" }),
        max: nullableJsonSchema({ type: "number" }),
        patternKey: nullableJsonSchema({ type: "string", enum: ["postal_code", "vat_id", "fiscal_code", "custom_safe"] }),
        options: nullableJsonSchema({ type: "array", minItems: 1, maxItems: 20, items: formFieldOptionJsonSchema }),
        dataCategory: { type: "string", enum: formDataCategorySchema.options },
    },
    required: [
        "id", "type", "label", "description", "placeholder", "required", "autocomplete",
        "minLength", "maxLength", "min", "max", "patternKey", "options", "dataCategory",
    ],
    additionalProperties: false,
};

const formStepJsonSchema = {
    type: "object",
    properties: {
        id: { type: "string", pattern: "^[a-z0-9]+(?:-[a-z0-9]+)*$", maxLength: 48 },
        title: { type: "string", minLength: 1, maxLength: 120 },
        description: nullableJsonSchema({ type: "string", maxLength: 300 }),
        fields: { type: "array", minItems: 1, maxItems: 5, items: formFieldJsonSchema },
    },
    required: ["id", "title", "description", "fields"],
    additionalProperties: false,
};

const formDefinitionJsonSchema = {
    type: "object",
    properties: {
        id: { type: "string", pattern: "^[a-z0-9]+(?:-[a-z0-9]+)*$", maxLength: 48 },
        kind: { type: "string", enum: formKindSchema.options },
        title: { type: "string", minLength: 1, maxLength: 120 },
        description: nullableJsonSchema({ type: "string", maxLength: 500 }),
        purposeKey: { type: "string", pattern: "^[a-z0-9]+(?:-[a-z0-9]+)*$", maxLength: 48 },
        steps: { type: "array", minItems: 1, maxItems: 5, items: formStepJsonSchema },
        submitLabel: { type: "string", minLength: 1, maxLength: 60 },
        successMessage: { type: "string", minLength: 1, maxLength: 300 },
        privacyNoticeRef: { type: "string", enum: ["project-default"] },
    },
    required: [
        "id", "kind", "title", "description", "purposeKey", "steps",
        "submitLabel", "successMessage", "privacyNoticeRef",
    ],
    additionalProperties: false,
};

/**
 * Provider-facing strict JSON Schema. Optional Zod fields are represented as
 * required nullable properties because strict structured-output providers
 * require every object property to appear in `required`. One schema for both
 * versions: `forms` and `collections` are each an array or null.
 */
export const SERVICE_MANIFEST_JSON_SCHEMA = {
    type: "object",
    properties: {
        version: { type: "string", enum: ["service-manifest-v1", "service-manifest-v2"] },
        forms: { anyOf: [{ type: "array", minItems: 1, maxItems: 5, items: formDefinitionJsonSchema }, { type: "null" }] },
        collections: SITE_DATA_COLLECTIONS_JSON_SCHEMA,
    },
    required: ["version", "forms", "collections"],
    additionalProperties: false,
} as const;

/**
 * `service-manifest-v2` (PROMPT_PIPELINE_AND_CONTRACTS_REVIEW §8.2): forms as in v1, plus the data
 * collections the site reads (D3b). At least one of the two is non-empty. The reader accepts v1
 * and v2; stored versions keep what they have.
 */
export const serviceManifestV2Schema = z.object({
    version: z.literal("service-manifest-v2"),
    forms: z.array(formDefinitionSchema).max(5).optional(),
    collections: z.array(siteDataCollectionDeclarationSchema).max(SITE_DATA_LIMITS.collectionsPerManifest).optional(),
}).strict().superRefine((manifest, context) => {
    if (!manifest.forms?.length && !manifest.collections?.length) {
        context.addIssue({ code: z.ZodIssueCode.custom, path: [], message: "a manifest declares at least one form or collection" });
    }
    const ids = new Set<string>();
    for (const [index, form] of (manifest.forms ?? []).entries()) {
        if (ids.has(form.id)) {
            context.addIssue({ code: z.ZodIssueCode.custom, path: ["forms", index, "id"], message: "form ids must be unique" });
        }
        ids.add(form.id);
    }
    refineSiteDataCollections(manifest.collections ?? [], context);
});

export const serviceManifestAnySchema = z.union([serviceManifestSchema, serviceManifestV2Schema]);

export type ServiceManifestV1 = z.infer<typeof serviceManifestSchema>;
export type ServiceManifestV2 = z.infer<typeof serviceManifestV2Schema>;
export type ServiceManifest = ServiceManifestV1 | ServiceManifestV2;

/** The forms of a manifest of either version, as the form runtime reads them (v1 shape), or undefined. */
export function formsManifestOf(manifest: ServiceManifest | null | undefined): ServiceManifestV1 | undefined {
    if (!manifest) return undefined;
    if (manifest.version === "service-manifest-v1") return manifest;
    return manifest.forms && manifest.forms.length > 0 ? { version: "service-manifest-v1", forms: manifest.forms } : undefined;
}

/** The data collections a manifest declares (none for v1). */
export function collectionsOf(manifest: ServiceManifest | null | undefined): SiteDataCollectionDeclaration[] {
    return manifest && manifest.version === "service-manifest-v2" ? manifest.collections ?? [] : [];
}

export type ServiceManifestParseResult =
    | { success: true; data: ServiceManifest }
    | { success: false; issues: string[] };

/**
 * Reads what the model returned: lossless repairs first (oversized form steps split, seed objects
 * turned into pairs, a v1 manifest carrying collections read as v2, empty parts dropped), then the
 * schema of its version. Null when nothing is declared at all.
 */
export function parseServiceManifest(candidate: unknown): ServiceManifestParseResult | null {
    if (candidate === undefined || candidate === null) return null;
    if (typeof candidate !== "object" || Array.isArray(candidate)) return { success: false, issues: [": not an object"] };
    const repaired = { ...(normalizeFormEnums(splitOversizedFormSteps(candidate)) as Record<string, unknown>) };
    if (Array.isArray(repaired.forms) && repaired.forms.length === 0) delete repaired.forms;
    if (repaired.collections === null || (Array.isArray(repaired.collections) && repaired.collections.length === 0)) delete repaired.collections;
    if (repaired.forms === null) delete repaired.forms;
    if (repaired.forms === undefined && repaired.collections === undefined) return null;
    if (repaired.collections !== undefined) {
        repaired.collections = normalizeSiteDataSeed(repaired.collections);
        if (repaired.version === "service-manifest-v1") repaired.version = "service-manifest-v2";
    }
    const schema = repaired.version === "service-manifest-v2" ? serviceManifestV2Schema : serviceManifestSchema;
    const parsed = schema.safeParse(repaired);
    return parsed.success
        ? { success: true, data: parsed.data }
        : { success: false, issues: parsed.error.issues.slice(0, 5).map((issue) => `${issue.path.join(".")}: ${issue.message}`) };
}
export type FormDefinitionV1 = z.infer<typeof formDefinitionSchema>;
export type FormFieldV1 = z.infer<typeof formFieldSchema>;


const FORM_KIND_SYNONYMS: Record<string, z.infer<typeof formKindSchema>> = {
    lead: "commercial_lead", leads: "commercial_lead", lead_generation: "commercial_lead", sales: "commercial_lead", commercial: "commercial_lead", consultation: "commercial_lead",
    quote: "quote_request", estimate: "quote_request", preventivo: "quote_request",
    booking: "booking_request", reservation: "booking_request", appointment: "booking_request", prenotazione: "booking_request",
    newsletter: "newsletter_request", subscribe: "newsletter_request", signup: "newsletter_request",
    contact_us: "contact", contatti: "contact", info: "contact", information: "contact", support: "contact",
    review: "feedback", questionnaire: "survey", poll: "survey", registration: "onboarding",
};
const FIELD_TYPE_SYNONYMS: Record<string, z.infer<typeof formFieldTypeSchema>> = {
    phone: "tel", telephone: "tel", mobile: "tel", multiline: "textarea", text_area: "textarea", longtext: "textarea",
    message: "textarea", dropdown: "select", choice: "select", boolean: "checkbox", toggle: "checkbox", integer: "number",
    website: "url", link: "url", datetime: "date", hidden: "hidden_context",
};
const DATA_CATEGORY_SYNONYMS: Record<string, z.infer<typeof formDataCategorySchema>> = {
    personal: "identity", name: "identity", contact_info: "contact", contacts: "contact", message: "request", content: "request",
    details: "request", project: "request", choice: "preference", preferences: "preference", privacy: "consent",
    marketing: "consent", metadata: "context", organization: "context", company: "context",
};

function normalizedKey(value: unknown): string {
    return typeof value === "string" ? value.trim().toLowerCase().replace(/[\s-]+/g, "_") : "";
}

/**
 * Lossless repair of closed lists the model gets wrong (2026-12-01: `kind: "lead"` dropped a whole
 * contact form). A form's `kind` is a label: an unknown one becomes its nearest kind or `custom`.
 * A field `type` or `dataCategory` is mapped only through known synonyms (an unknown type stays
 * for validation to refuse: rendering it as something else would change the form). An unknown
 * `patternKey` is removed (it only adds a check).
 */
export function normalizeFormEnums(candidate: unknown): unknown {
    if (!candidate || typeof candidate !== "object") return candidate;
    const manifest = candidate as { forms?: unknown };
    if (!Array.isArray(manifest.forms)) return candidate;
    const kinds = formKindSchema.options as readonly string[];
    const types = formFieldTypeSchema.options as readonly string[];
    const categories = formDataCategorySchema.options as readonly string[];
    const forms = manifest.forms.map((form) => {
        if (!form || typeof form !== "object") return form;
        const next = { ...(form as Record<string, unknown>) };
        const kind = normalizedKey(next.kind);
        if (!kinds.includes(kind)) next.kind = FORM_KIND_SYNONYMS[kind] ?? "custom";
        else next.kind = kind;
        if (Array.isArray(next.steps)) {
            next.steps = next.steps.map((step) => {
                if (!step || typeof step !== "object" || !Array.isArray((step as { fields?: unknown }).fields)) return step;
                return {
                    ...(step as Record<string, unknown>),
                    fields: ((step as { fields: unknown[] }).fields).map((field) => {
                        if (!field || typeof field !== "object") return field;
                        const f = { ...(field as Record<string, unknown>) };
                        const type = normalizedKey(f.type);
                        if (types.includes(type)) f.type = type;
                        else if (FIELD_TYPE_SYNONYMS[type]) f.type = FIELD_TYPE_SYNONYMS[type];
                        const category = normalizedKey(f.dataCategory);
                        if (categories.includes(category)) f.dataCategory = category;
                        else if (DATA_CATEGORY_SYNONYMS[category]) f.dataCategory = DATA_CATEGORY_SYNONYMS[category];
                        if (f.patternKey !== undefined && f.patternKey !== null && !["postal_code", "vat_id", "fiscal_code", "custom_safe"].includes(String(f.patternKey))) delete f.patternKey;
                        return f;
                    }),
                };
            });
        }
        return next;
    });
    return { ...(candidate as Record<string, unknown>), forms };
}

/** Visible fields per step accepted by the form runtime (formStepSchema). */
export const SERVICE_MANIFEST_MAX_FIELDS_PER_STEP = 5;

/**
 * Lossless repair of the most common manifest mistake: a step with more fields than the runtime
 * shows at once is split into consecutive steps of at most five, in the same order, with the same
 * fields. Nothing is dropped or invented; anything else stays for validation to judge.
 */
export function splitOversizedFormSteps(candidate: unknown): unknown {
    if (!candidate || typeof candidate !== "object") return candidate;
    const manifest = candidate as { forms?: unknown };
    if (!Array.isArray(manifest.forms)) return candidate;
    const forms = manifest.forms.map((form) => {
        if (!form || typeof form !== "object" || !Array.isArray((form as { steps?: unknown }).steps)) return form;
        const steps = (form as { steps: unknown[] }).steps.flatMap((step) => {
            const fields = (step as { fields?: unknown })?.fields;
            if (!Array.isArray(fields) || fields.length <= SERVICE_MANIFEST_MAX_FIELDS_PER_STEP) return [step];
            const base = step as { id?: unknown; title?: unknown; description?: unknown };
            const parts = Math.ceil(fields.length / SERVICE_MANIFEST_MAX_FIELDS_PER_STEP);
            return Array.from({ length: parts }, (_, index) => {
                const { description: _description, ...rest } = base as Record<string, unknown>;
                return {
                    ...(index === 0 ? base : rest),
                    id: typeof base.id === "string" ? (index === 0 ? base.id : `${base.id}-${index + 1}`) : base.id,
                    title: typeof base.title === "string" ? `${base.title} (${index + 1}/${parts})`.slice(0, 120) : base.title,
                    fields: fields.slice(index * SERVICE_MANIFEST_MAX_FIELDS_PER_STEP, (index + 1) * SERVICE_MANIFEST_MAX_FIELDS_PER_STEP),
                };
            });
        });
        return { ...(form as object), steps };
    });
    return { ...manifest, forms };
}
