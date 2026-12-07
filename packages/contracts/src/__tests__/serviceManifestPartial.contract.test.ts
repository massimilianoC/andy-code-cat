import { describe, expect, it } from "vitest";
import { collectionsOf, formsManifestOf, parseServiceManifest } from "../serviceManifest";

/**
 * Production, 2026-12-07: Gemini 3.8 Flash declared a correct contact form and, in the same
 * manifest, a collection whose fields left out `indexed`. The manifest was refused as a whole, the
 * form with it, and the page kept an empty slot through two turns. Shape of that reply, shortened.
 */
const CONTACT_FORM = {
    id: "contact",
    kind: "contact",
    title: "Invia una richiesta di primo contatto",
    purposeKey: "contact-request",
    steps: [{
        id: "step-richiesta",
        title: "Dati del richiedente",
        fields: [
            { id: "full-name", type: "text", label: "Nome e cognome", required: true, dataCategory: "identity" },
            { id: "email", type: "email", label: "Email", required: true, dataCategory: "contact" },
            { id: "message", type: "textarea", label: "Richiesta", required: true, dataCategory: "request" },
        ],
    }],
    submitLabel: "Invia richiesta",
    successMessage: "La richiesta è stata registrata.",
    privacyNoticeRef: "project-default",
};

const SERVICES_COLLECTION = {
    id: "servizi",
    label: "Catalogo prestazioni",
    fields: [
        { id: "titolo", type: "text", label: "Titolo", required: true, indexed: true },
        { id: "categoria", type: "text", label: "Categoria", required: true, indexed: true },
        { id: "descrizione", type: "text", label: "Descrizione", required: true },
        { id: "modalita", type: "text", label: "Modalità di accesso", required: true },
    ],
    seed: [{ key: "sportello-ascolto", values: [{ field: "titolo", value: "Segretariato sociale" }, { field: "categoria", value: "Orientamento" }] }],
};

describe("service manifest — lenient collections, independent parts", () => {
    it("reads the production reply whole: a field without `indexed` is not indexed", () => {
        const parsed = parseServiceManifest({ version: "service-manifest-v2", forms: [CONTACT_FORM], collections: [SERVICES_COLLECTION] })!;
        expect(parsed.success).toBe(true);
        if (!parsed.success) return;
        expect(parsed.issues).toBeUndefined();
        expect(formsManifestOf(parsed.data)?.forms.map((form) => form.id)).toEqual(["contact"]);
        expect(collectionsOf(parsed.data)[0]!.fields.map((field) => field.indexed)).toEqual([true, true, false, false]);
    });

    it("reads booleans written as strings and known type synonyms", () => {
        const collection = {
            ...SERVICES_COLLECTION,
            fields: [
                { id: "titolo", type: "string", label: "Titolo", required: "true", indexed: "false" },
                { id: "prezzo", type: "integer", label: "Prezzo", required: false },
                { id: "sito", type: "link", label: "Sito", required: false },
            ],
            seed: [],
        };
        const parsed = parseServiceManifest({ version: "service-manifest-v2", collections: [collection] })!;
        expect(parsed.success).toBe(true);
        if (parsed.success) {
            expect(collectionsOf(parsed.data)[0]!.fields.map((field) => [field.type, field.required, field.indexed]))
                .toEqual([["text", true, false], ["number", false, false], ["url", false, false]]);
        }
    });

    it("keeps a valid form when the collection beside it is refused, and says why", () => {
        const broken = { ...SERVICES_COLLECTION, fields: SERVICES_COLLECTION.fields.map((field) => ({ ...field, required: false })) };
        const parsed = parseServiceManifest({ version: "service-manifest-v2", forms: [CONTACT_FORM], collections: [broken] })!;
        expect(parsed.success).toBe(true);
        if (!parsed.success) return;
        expect(formsManifestOf(parsed.data)?.forms.map((form) => form.id)).toEqual(["contact"]);
        expect(collectionsOf(parsed.data)).toEqual([]);
        expect(parsed.issues?.join(" ")).toMatch(/^collections\..*required text field/);
    });

    it("keeps a valid collection when the form beside it is refused", () => {
        const broken = { ...CONTACT_FORM, steps: [{ id: "one", title: "Uno", fields: [{ id: "x", type: "signature-pad", label: "Firma" }] }] };
        const parsed = parseServiceManifest({ version: "service-manifest-v2", forms: [broken], collections: [SERVICES_COLLECTION] })!;
        expect(parsed.success).toBe(true);
        if (!parsed.success) return;
        expect(formsManifestOf(parsed.data)).toBeUndefined();
        expect(collectionsOf(parsed.data).map((collection) => collection.id)).toEqual(["servizi"]);
        expect(parsed.issues?.every((issue) => issue.startsWith("forms."))).toBe(true);
    });

    it("still refuses a manifest whose every part is wrong", () => {
        const form = { ...CONTACT_FORM, steps: [] };
        const collection = { ...SERVICES_COLLECTION, fields: [] };
        const parsed = parseServiceManifest({ version: "service-manifest-v2", forms: [form], collections: [collection] })!;
        expect(parsed.success).toBe(false);
    });
});
