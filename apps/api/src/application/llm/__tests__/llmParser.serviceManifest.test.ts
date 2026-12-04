import { describe, expect, it } from "vitest";
import { tryParseStructuredJson } from "../llmParser";

const serviceManifest = {
    version: "service-manifest-v1",
    forms: [{
        id: "contact",
        kind: "contact",
        title: "Contact",
        purposeKey: "contact-request",
        submitLabel: "Send",
        successMessage: "Draft opened",
        privacyNoticeRef: "project-default",
        steps: [{
            id: "details",
            title: "Details",
            fields: [{ id: "email", type: "email", label: "Email", required: true, dataCategory: "contact" }],
        }],
    }],
};

describe("llmParser serviceManifest", () => {
    it("preserves a valid root manifest without affecting artifact parsing", () => {
        const result = tryParseStructuredJson(JSON.stringify({
            chat: { summary: "Done", bullets: [], nextActions: [] },
            artifacts: { html: "<div data-pf-form-id='contact'></div>", css: "", js: "" },
            serviceManifest,
        }));

        expect(result.parseValid).toBe(true);
        expect(result.structured?.serviceManifest?.forms?.[0]?.id).toBe("contact");
    });

    it("rescues a nested JSON-encoded manifest and drops invalid manifests safely", () => {
        const nested = tryParseStructuredJson(JSON.stringify({
            chat: { summary: "Done", bullets: [], nextActions: [] },
            artifacts: { html: "<div data-pf-form-id='contact'></div>", css: "", js: "", serviceManifest: JSON.stringify(serviceManifest) },
        }));
        const invalid = tryParseStructuredJson(JSON.stringify({
            chat: { summary: "Done", bullets: [], nextActions: [] },
            artifacts: { html: "<main></main>", css: "", js: "" },
            serviceManifest: { version: "service-manifest-v1", forms: [{ id: "Bad Id" }] },
        }));

        expect(nested.structured?.serviceManifest?.forms).toHaveLength(1);
        expect(invalid.parseValid).toBe(true);
        expect(invalid.structured?.serviceManifest).toBeUndefined();
    });

    it("repairs a step with too many fields, and reports why an invalid manifest was refused", () => {
        const many = { ...serviceManifest, forms: [{ ...serviceManifest.forms![0]!, steps: [{ id: "details", title: "Details", fields: Array.from({ length: 6 }, (_, i) => ({ id: `f${i}`, type: "text", label: `F${i}`, required: false, dataCategory: "request" })) }] }] };
        const repaired = tryParseStructuredJson(JSON.stringify({
            chat: { summary: "Done", bullets: [], nextActions: [] },
            artifacts: { html: "<div data-pf-form-id='contact'></div>", css: "", js: "" },
            serviceManifest: many,
        }));
        expect(repaired.structured?.serviceManifest?.forms?.[0]?.steps.map((step) => step.fields.length)).toEqual([5, 1]);
        expect(repaired.structured?.serviceManifestIssues).toBeUndefined();

        const refused = tryParseStructuredJson(JSON.stringify({
            chat: { summary: "Done", bullets: [], nextActions: [] },
            artifacts: { html: "<div data-pf-form-id='contact'></div>", css: "", js: "" },
            serviceManifest: { ...serviceManifest, forms: [{ ...serviceManifest.forms![0]!, successMessage: "" }] },
        }));
        expect(refused.structured?.serviceManifest).toBeUndefined();
        expect(refused.structured?.serviceManifestIssues?.[0]).toMatch(/^forms\.0\.successMessage: /);

        // An id in another case style is read, not refused (applyFormAliases, owner 2026-12-04).
        const lenient = tryParseStructuredJson(JSON.stringify({
            chat: { summary: "Done", bullets: [], nextActions: [] },
            artifacts: { html: "<div data-pf-form-id='contact'></div>", css: "", js: "" },
            serviceManifest: { ...serviceManifest, forms: [{ ...serviceManifest.forms![0]!, id: "Not Kebab" }] },
        }));
        expect(lenient.structured?.serviceManifest?.forms?.[0]?.id).toBe("not-kebab");
    });

    it("normalizes nullable optional properties emitted by strict structured-output providers", () => {
        const providerManifest = structuredClone(serviceManifest);
        Object.assign(providerManifest.forms[0]!, { description: null });
        Object.assign(providerManifest.forms[0]!.steps[0]!, { description: null });
        Object.assign(providerManifest.forms[0]!.steps[0]!.fields[0]!, {
            description: null,
            placeholder: null,
            autocomplete: null,
            minLength: null,
            maxLength: null,
            min: null,
            max: null,
            patternKey: null,
            options: null,
        });
        const result = tryParseStructuredJson(JSON.stringify({
            chat: { summary: "Done", bullets: [], nextActions: [] },
            artifacts: { html: "<div data-pf-form-id='contact'></div>", css: "", js: "" },
            serviceManifest: providerManifest,
        }));

        expect(result.structured?.serviceManifest?.forms?.[0]?.steps[0]?.fields[0]?.id).toBe("email");
    });
});
