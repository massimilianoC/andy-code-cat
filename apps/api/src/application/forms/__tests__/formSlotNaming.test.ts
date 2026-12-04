import { describe, expect, it } from "vitest";
import { tryParseStructuredJson } from "../../llm/llmParser";
import { prepareArtifactServices } from "../../platform-runtime/prepareArtifactServices";

// A generation of 2026-12-04 (texts replaced): purposeKey in snake_case dropped the manifest, and
// the slot was named `contact` (the prompt's example) for the form `contatto`. The page then had an
// empty slot and no runtime. Both are read leniently now, and the form reaches the page.
const reply = {
    chat: { summary: "Sito pronto", bullets: [], nextActions: [] },
    artifacts: {
        html: "<!doctype html><html><head></head><body><section id='contatti'><div class='form-panel'><div data-andy-form='contact'></div></div></section></body></html>",
        css: ".form-panel{padding:1rem}",
        js: "",
    },
    serviceManifest: {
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
                    { id: "nome", label: "Nome e cognome", type: "text", required: true, dataCategory: "identity" },
                    { id: "email", label: "Email", type: "email", required: true, dataCategory: "contact" },
                    { id: "messaggio", label: "Come possiamo aiutarti?", type: "textarea", required: true, dataCategory: "request" },
                ],
            }],
            submitLabel: "Invia il messaggio",
            successMessage: "Grazie, abbiamo ricevuto la tua richiesta.",
            privacyNoticeRef: "project-default",
        }],
    },
};

const settings = {
    enabled: true as const,
    mode: "capture" as const,
    privacyNotice: {
        version: "2026-07-14",
        url: "https://example.test/privacy",
        controllerName: "Example SRL",
        contactEmail: "privacy@example.test",
    },
};

describe("a form named loosely by the model still reaches the page", () => {
    it("parses the manifest and pairs the slot with the form", () => {
        const parsed = tryParseStructuredJson(JSON.stringify(reply));
        expect(parsed.structured?.serviceManifest?.forms?.[0]?.purposeKey).toBe("customer-contact");
        expect(parsed.structured?.serviceManifestIssues).toBeUndefined();
        expect(parsed.structured?.artifacts.html).toContain("data-andy-form='contatto'");
        expect(parsed.structured?.serviceManifestRepaired).toBe(true);
    });

    it("compiles the form and applies the runtime to the preview", () => {
        const parsed = tryParseStructuredJson(JSON.stringify(reply));
        const prepared = prepareArtifactServices({
            artifacts: parsed.structured!.artifacts,
            serviceManifest: parsed.structured!.serviceManifest,
            formSettings: settings as never,
            delivery: "inline-preview",
        });
        expect(prepared.compiledFormIds).toEqual(["contatto"]);
        expect(prepared.artifacts.html).toContain("Invia il messaggio");
        expect(prepared.artifacts.html).toMatch(/data-andy-runtime=/);
    });

    it("the compiler pairs the slot even when the version was stored unpaired", () => {
        const parsed = tryParseStructuredJson(JSON.stringify(reply));
        const prepared = prepareArtifactServices({
            artifacts: reply.artifacts,
            serviceManifest: parsed.structured!.serviceManifest,
            formSettings: settings as never,
            delivery: "reference",
        });
        expect(prepared.compiledFormIds).toEqual(["contatto"]);
    });
});
