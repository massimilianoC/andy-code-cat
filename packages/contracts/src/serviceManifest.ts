import { z } from "zod";
import {
    SITE_DATA_COLLECTIONS_JSON_SCHEMA,
    SITE_DATA_LIMITS,
    normalizeSiteDataFields,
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
    /** `issues`, when present: the part (forms or collections) that was refused and left out. */
    | { success: true; data: ServiceManifest; issues?: string[] }
    | { success: false; issues: string[] };

const issueList = (error: z.ZodError): string[] => error.issues.slice(0, 5).map((issue) => `${issue.path.join(".")}: ${issue.message}`);

/**
 * Reads what the model returned: the lenient reading of applyFormAliases and normalizeSiteDataFields,
 * lossless repairs (oversized form steps split, seed objects turned into pairs, a v1 manifest
 * carrying collections read as v2, empty parts dropped), then the schema of its version. Null when
 * nothing is declared at all.
 *
 * Forms and collections are independent capabilities: when the manifest as a whole is refused, each
 * part is read on its own and the valid one is kept, with the issues of the other (production,
 * 2026-12-07: a collection error dropped a correct contact form, which left its slot empty).
 */
export function parseServiceManifest(candidate: unknown): ServiceManifestParseResult | null {
    if (candidate === undefined || candidate === null) return null;
    if (typeof candidate !== "object" || Array.isArray(candidate)) return { success: false, issues: [": not an object"] };
    const repaired = { ...(normalizeFormEnums(splitOversizedFormSteps(applyFormAliases(candidate))) as Record<string, unknown>) };
    if (Array.isArray(repaired.forms) && repaired.forms.length === 0) delete repaired.forms;
    if (repaired.collections === null || (Array.isArray(repaired.collections) && repaired.collections.length === 0)) delete repaired.collections;
    if (repaired.forms === null) delete repaired.forms;
    if (repaired.forms === undefined && repaired.collections === undefined) return null;
    if (repaired.collections !== undefined) {
        repaired.collections = normalizeSiteDataFields(normalizeSiteDataSeed(repaired.collections));
        if (repaired.version === "service-manifest-v1") repaired.version = "service-manifest-v2";
    }
    const schema = repaired.version === "service-manifest-v2" ? serviceManifestV2Schema : serviceManifestSchema;
    const parsed = schema.safeParse(repaired);
    if (parsed.success) return { success: true, data: parsed.data };
    const issues = issueList(parsed.error);
    if (repaired.forms === undefined || repaired.collections === undefined) return { success: false, issues };

    const formsOnly = serviceManifestV2Schema.safeParse({ version: "service-manifest-v2", forms: repaired.forms });
    const collectionsOnly = serviceManifestV2Schema.safeParse({ version: "service-manifest-v2", collections: repaired.collections });
    if (formsOnly.success === collectionsOnly.success) return { success: false, issues };
    return formsOnly.success
        ? { success: true, data: formsOnly.data, issues: collectionsOnly.success ? [] : issueList(collectionsOnly.error).map((issue) => `collections.${issue}`) }
        : { success: true, data: (collectionsOnly as { data: ServiceManifest }).data, issues: issueList(formsOnly.error).map((issue) => `forms.${issue}`) };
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
/**
 * An identifier the model wrote in another case style (`customer_contact`, `Contact Form`) as the
 * kebab-case the contract reads (`customer-contact`, `contact-form`). Ids only name things inside
 * the manifest; the slot of a form is matched by `alignFormSlots`, so nothing is lost.
 */
export function kebabId(value: unknown): unknown {
    if (typeof value !== "string") return value;
    const id = value.trim().toLowerCase()
        .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
        .slice(0, 48).replace(/-+$/g, "");
    return id || value;
}

const FORM_KEYS = ["id", "kind", "title", "description", "purposeKey", "steps", "submitLabel", "successMessage", "privacyNoticeRef"];
const STEP_KEYS = ["id", "title", "description", "fields"];
const FIELD_KEYS = ["id", "type", "label", "description", "placeholder", "required", "autocomplete", "minLength", "maxLength", "min", "max", "patternKey", "options", "dataCategory"];
const FORM_KEY_ALIASES: Record<string, string> = { formId: "id", name: "id", key: "id", type: "kind", formKind: "kind", purpose: "purposeKey", purpose_key: "purposeKey", submit: "submitLabel", submitText: "submitLabel", buttonLabel: "submitLabel", submit_label: "submitLabel", success: "successMessage", successText: "successMessage", thankYouMessage: "successMessage", success_message: "successMessage" };
const STEP_KEY_ALIASES: Record<string, string> = { stepId: "id", name: "id", key: "id", label: "title", heading: "title" };
const FIELD_KEY_ALIASES: Record<string, string> = { fieldId: "id", name: "id", key: "id", fieldType: "type", inputType: "type", title: "label", category: "dataCategory", data_category: "dataCategory", hint: "placeholder", choices: "options", values: "options" };

function renameKeys(value: Record<string, unknown>, aliases: Record<string, string>, allowed: readonly string[]): Record<string, unknown> {
    const next: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) if (allowed.includes(key)) next[key] = entry;
    for (const [key, entry] of Object.entries(value)) {
        const target = aliases[key];
        if (target && next[target] === undefined) next[target] = entry;
    }
    return next;
}

/** The data category a field of this type carries when the model left it out. */
function categoryForType(type: unknown, id: unknown): string {
    const t = normalizedKey(type);
    const name = normalizedKey(id);
    if (t === "email" || t === "tel" || t === "phone") return "contact";
    if (t === "hidden_context" || t === "hidden") return "context";
    if (t === "checkbox" && /privacy|consent|consenso|gdpr|marketing/.test(name)) return "consent";
    if (/^(name|nome|full_name|first_name|last_name|cognome|surname)$/.test(name)) return "identity";
    return "request";
}

/**
 * The model's manifest read leniently (owner, 2026-12-04: strict instructions, lenient reading,
 * so a weaker model's form is not lost): known aliases of keys renamed, keys the contract does not
 * have dropped (they would be ignored anyway), fields given without a step wrapped in one, a
 * boolean written as a string read as a boolean, string options read as value/label pairs, a
 * missing data category taken from the field type, the only privacy reference filled in, a
 * missing version inferred. Texts are never invented: a missing label or message stays missing.
 */
export function applyFormAliases(candidate: unknown): unknown {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return candidate;
    const manifest = { ...(candidate as Record<string, unknown>) };
    if (manifest.version === undefined) {
        manifest.version = manifest.collections !== undefined ? "service-manifest-v2" : "service-manifest-v1";
    }
    if (!Array.isArray(manifest.forms)) return manifest;
    manifest.forms = manifest.forms.map((rawForm) => {
        if (!rawForm || typeof rawForm !== "object" || Array.isArray(rawForm)) return rawForm;
        const source = rawForm as Record<string, unknown>;
        const form = renameKeys(source, FORM_KEY_ALIASES, FORM_KEYS);
        if (!Array.isArray(form.steps) && Array.isArray(source.fields)) {
            form.steps = [{ id: "step-1", title: typeof form.title === "string" ? form.title : "Step 1", fields: source.fields }];
        }
        if (form.purposeKey === undefined && typeof form.id === "string") form.purposeKey = form.id;
        form.privacyNoticeRef = "project-default";
        if (Array.isArray(form.steps)) {
            form.steps = form.steps.map((rawStep, stepIndex) => {
                if (!rawStep || typeof rawStep !== "object" || Array.isArray(rawStep)) return rawStep;
                const step = renameKeys(rawStep as Record<string, unknown>, STEP_KEY_ALIASES, STEP_KEYS);
                if (step.id === undefined) step.id = `step-${stepIndex + 1}`;
                if (Array.isArray(step.fields)) {
                    step.fields = step.fields.map((rawField) => {
                        if (!rawField || typeof rawField !== "object" || Array.isArray(rawField)) return rawField;
                        const field = renameKeys(rawField as Record<string, unknown>, FIELD_KEY_ALIASES, FIELD_KEYS);
                        if (field.required === "true" || field.required === "false") field.required = field.required === "true";
                        if (field.required === undefined) field.required = false;
                        if (field.dataCategory === undefined) field.dataCategory = categoryForType(field.type, field.id);
                        if (Array.isArray(field.options)) {
                            field.options = field.options.map((option) => typeof option === "string" || typeof option === "number"
                                ? { value: String(option), label: String(option) }
                                : option && typeof option === "object" && !Array.isArray(option)
                                    ? (() => {
                                        const o = option as Record<string, unknown>;
                                        const value = o.value ?? o.id ?? o.key ?? o.label ?? o.text ?? o.title;
                                        const label = o.label ?? o.text ?? o.title ?? o.value;
                                        return { value: value === undefined ? value : String(value), label: label === undefined ? label : String(label) };
                                    })()
                                    : option);
                        }
                        return field;
                    });
                }
                return step;
            });
        }
        return form;
    });
    return manifest;
}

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
        next.id = kebabId(next.id);
        next.purposeKey = kebabId(next.purposeKey);
        if (Array.isArray(next.steps)) {
            next.steps = next.steps.map((step) => {
                if (!step || typeof step !== "object" || !Array.isArray((step as { fields?: unknown }).fields)) return step;
                return {
                    ...(step as Record<string, unknown>),
                    id: kebabId((step as { id?: unknown }).id),
                    fields: ((step as { fields: unknown[] }).fields).map((field) => {
                        if (!field || typeof field !== "object") return field;
                        const f = { ...(field as Record<string, unknown>) };
                        f.id = kebabId(f.id);
                        const type = normalizedKey(f.type);
                        if (types.includes(type)) f.type = type;
                        else if (FIELD_TYPE_SYNONYMS[type]) f.type = FIELD_TYPE_SYNONYMS[type];
                        const category = normalizedKey(f.dataCategory);
                        if (categories.includes(category)) f.dataCategory = category;
                        else if (DATA_CATEGORY_SYNONYMS[category]) f.dataCategory = DATA_CATEGORY_SYNONYMS[category];
                        if (f.patternKey !== undefined && f.patternKey !== null && !["postal_code", "vat_id", "fiscal_code", "custom_safe"].includes(String(f.patternKey))) delete f.patternKey;
                        // Choices on a free-text field make it a select; on any other type they are dropped.
                        if (Array.isArray(f.options) && f.options.length > 0 && f.type !== "select" && f.type !== "radio") {
                            if (f.type === "text" || f.type === undefined) f.type = "select";
                            else delete f.options;
                        }
                        if (f.type === "hidden_context") f.dataCategory = "context";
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

const FORM_SLOT_RE = /<([a-z][\w-]*)([^>]*?)\b(data-andy-form|data-pf-form-id)=(['"])([^'"]*)\4([^>]*)>\s*<\/\1>/gi;

/**
 * A slot (any element but a form) holding exactly one compiled form: what the compiler delivers.
 * Groups: 1 the slot's opening tag, 2 its tag name.
 */
const FILLED_SLOT_RE = /(<(?!form\b)([a-z][\w-]*)\b[^>]*\bdata-(?:andy-form|pf-form-id)=(['"])[^'"]+\3[^>]*>)\s*<form\b[^>]*\bdata-pf-form-runtime=(['"])service-manifest-v1\4[^>]*>[\s\S]*?<\/form>\s*<\/\2>/gi;
/** A compiled form standing alone (the compiler replaced the slot before 2026.12.07.5). Group 1: its attributes. */
const BARE_COMPILED_FORM_RE = /<form\b([^>]*\bdata-pf-form-runtime=(['"])service-manifest-v1\2[^>]*)>[\s\S]*?<\/form>/gi;

/**
 * The source of a delivered page: every platform form (compiled from the manifest, possibly mounted
 * by the runtime in a preview) turned back into its empty slot. A version holds the slot, never the
 * compiled form: the form is rendered from the manifest at every delivery.
 *
 * - A filled slot is emptied, and keeps its own tag and attributes: source → delivery → source is
 *   the identity.
 * - A bare compiled form (delivered before the compiler rendered inside the slot) becomes
 *   `<div data-andy-form="id"></div>`.
 *
 * Production, 2026-12-07: a visual-editor save stored the preview's DOM — the compiled form already
 * marked `data-pf-mounted="true"`. Publish kept it as compiled, the runtime skipped it as mounted,
 * and the browser submitted it natively, by GET. The compiled form contains no nested form, so it
 * ends at the first `</form>`.
 */
export function decompilePlatformForms(html: string): { html: string; restored: string[] } {
    const restored: string[] = [];
    if (!html || !/data-pf-form-runtime=/i.test(html)) return { html, restored };
    let next = html.replace(FILLED_SLOT_RE, (_whole, openTag: string, tag: string) => {
        restored.push(openTag.match(/\bdata-(?:andy-form|pf-form-id)=(['"])([^'"]+)\1/i)?.[2] ?? "");
        return `${openTag}</${tag}>`;
    });
    next = next.replace(BARE_COMPILED_FORM_RE, (whole, attrs: string) => {
        const id = attrs.match(/\bdata-pf-form-id=(['"])([^'"]+)\1/i)?.[2];
        if (!id) return whole;
        restored.push(id);
        return `<div data-andy-form="${id}"></div>`;
    });
    return { html: next, restored };
}

/** The values of the empty form slots of a page, in document order. */
export function formSlotIds(html: string): string[] {
    return Array.from(html.matchAll(FORM_SLOT_RE), (match) => match[5] ?? "");
}

/**
 * Pairs the forms of a manifest with the slots of the page when the model named them differently
 * (form `contatto`, slot `contact`): each form without a slot of its id takes, in order, a slot
 * that names no form, and the slot is rewritten to the form's id. A page with a slot for every
 * form, or with no spare slot, is returned unchanged; nothing is invented or dropped.
 */
export function alignFormSlots(html: string, manifest: ServiceManifest | undefined): { html: string; aligned: number } {
    const forms = formsManifestOf(manifest)?.forms ?? [];
    if (forms.length === 0 || !html) return { html, aligned: 0 };
    const formIds = forms.map((form) => form.id);
    const slots = formSlotIds(html);
    const unmatched = formIds.filter((id) => !slots.includes(id));
    const spare = slots.filter((slot) => !formIds.includes(slot));
    const pairs = new Map<string, string>();
    unmatched.forEach((id, index) => { if (spare[index] !== undefined && !pairs.has(spare[index]!)) pairs.set(spare[index]!, id); });
    if (pairs.size === 0) return { html, aligned: 0 };
    const used = new Set<string>();
    const next = html.replace(FORM_SLOT_RE, (whole, _tag, _before, attr, quote, value) => {
        const id = pairs.get(value);
        if (id === undefined || used.has(value)) return whole;
        used.add(value);
        return whole.replace(`${attr}=${quote}${value}${quote}`, `${attr}=${quote}${id}${quote}`);
    });
    return { html: next, aligned: used.size };
}
