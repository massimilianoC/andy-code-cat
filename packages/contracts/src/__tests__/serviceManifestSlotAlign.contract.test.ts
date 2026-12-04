import { describe, expect, it } from "vitest";
import { alignFormSlots, formSlotIds, kebabId, parseServiceManifest, type ServiceManifest } from "../serviceManifest";

// The shape a model returned on 2026-12-04 for a pastry shop (texts replaced): purposeKey in
// snake_case dropped the whole manifest, and the slot was named `contact` for form `contatto`.
const REAL_MANIFEST = {
    version: "service-manifest-v1",
    forms: [{
        id: "contatto",
        kind: "contact",
        title: "Contatti",
        description: "Richieste di contatto.",
        purposeKey: "customer_contact",
        steps: [{
            id: "messaggio",
            title: "Scrivici",
            fields: [
                { id: "nome", label: "Nome", type: "text", required: true, dataCategory: "identity" },
                { id: "email", label: "Email", type: "email", required: true, dataCategory: "contact" },
                { id: "messaggio", label: "Messaggio", type: "textarea", required: true, dataCategory: "request" },
            ],
        }],
        submitLabel: "Invia",
        successMessage: "Grazie, abbiamo ricevuto la richiesta.",
        privacyNoticeRef: "project-default",
    }],
};

describe("form ids in another case style", () => {
    it("reads a snake_case purposeKey as kebab-case instead of dropping the manifest", () => {
        const parsed = parseServiceManifest(REAL_MANIFEST);
        expect(parsed?.success).toBe(true);
        expect(parsed?.success && parsed.data.forms?.[0]?.purposeKey).toBe("customer-contact");
    });

    it("normalises step and field ids too", () => {
        const manifest = structuredClone(REAL_MANIFEST);
        manifest.forms[0]!.steps[0]!.id = "Step_One";
        manifest.forms[0]!.steps[0]!.fields[0]!.id = "full name";
        const parsed = parseServiceManifest(manifest);
        expect(parsed?.success).toBe(true);
        const step = parsed?.success ? parsed.data.forms?.[0]?.steps[0] : undefined;
        expect(step?.id).toBe("step-one");
        expect(step?.fields[0]?.id).toBe("full-name");
    });

    it("kebabId keeps a valid id and leaves non-strings alone", () => {
        expect(kebabId("contact")).toBe("contact");
        expect(kebabId("Richiesta Città")).toBe("richiesta-citta");
        expect(kebabId(42)).toBe(42);
    });
});

describe("alignFormSlots", () => {
    const manifest = parseServiceManifest(REAL_MANIFEST);
    const data = (manifest?.success ? manifest.data : undefined) as ServiceManifest;

    it("pairs a form with the one slot that names no form", () => {
        const html = `<section><div class="panel" data-andy-form='contact'></div></section>`;
        const result = alignFormSlots(html, data);
        expect(result.aligned).toBe(1);
        expect(formSlotIds(result.html)).toEqual(["contatto"]);
        expect(result.html).toContain(`class="panel" data-andy-form='contatto'`);
    });

    it("leaves a page whose slots already match unchanged", () => {
        const html = `<div data-andy-form="contatto"></div>`;
        expect(alignFormSlots(html, data)).toEqual({ html, aligned: 0 });
    });

    it("does not touch a slot that is not empty, nor invent one", () => {
        const html = `<div data-andy-form="contact"><input></div>`;
        expect(alignFormSlots(html, data)).toEqual({ html, aligned: 0 });
        expect(alignFormSlots("<main></main>", data).aligned).toBe(0);
    });

    it("pairs the legacy data-pf-form-id slot as well", () => {
        const result = alignFormSlots(`<div data-pf-form-id="form-1"></div>`, data);
        expect(formSlotIds(result.html)).toEqual(["contatto"]);
    });
});

describe("lenient reading of a weaker model's form (applyFormAliases)", () => {
    it("reads aliased keys, fields without a step, string booleans and string options", () => {
        const parsed = parseServiceManifest({
            forms: [{
                name: "Prenota",
                type: "booking",
                title: "Prenota un tavolo",
                submit: "Prenota",
                success: "Richiesta ricevuta.",
                extra: "ignored",
                fields: [
                    { name: "nome", fieldType: "text", label: "Nome", required: "true" },
                    { name: "email", fieldType: "email", label: "Email", required: true },
                    { name: "sala", fieldType: "dropdown", label: "Sala", choices: ["Interna", "Giardino"] },
                    { name: "persone", fieldType: "text", label: "Persone", options: [{ text: "2" }, { text: "4" }] },
                ],
            }],
        });
        expect(parsed?.success).toBe(true);
        const form = parsed?.success ? parsed.data.forms?.[0] : undefined;
        expect(form).toMatchObject({ id: "prenota", kind: "booking_request", purposeKey: "prenota", submitLabel: "Prenota", privacyNoticeRef: "project-default" });
        const fields = form?.steps[0]?.fields ?? [];
        expect(fields.map((f) => [f.id, f.type, f.required, f.dataCategory])).toEqual([
            ["nome", "text", true, "identity"],
            ["email", "email", true, "contact"],
            ["sala", "select", false, "request"],
            ["persone", "select", false, "request"],
        ]);
        expect(fields[2]?.options).toEqual([{ value: "Interna", label: "Interna" }, { value: "Giardino", label: "Giardino" }]);
    });

    it("never invents texts: a form without its success message is still refused", () => {
        const parsed = parseServiceManifest({ forms: [{ id: "c", kind: "contact", title: "C", submitLabel: "Invia", fields: [{ id: "email", type: "email", label: "Email" }] }] });
        expect(parsed?.success).toBe(false);
    });
});
