import { describe, expect, it } from "vitest";
import { parseServiceManifest } from "../serviceManifest";

// The shape a model returned on 2026-12-01 for a multi-page site (texts replaced): "kind": "lead"
// (not a kind) made the whole contact form disappear from the version.
const REAL_MANIFEST = {
    "version": "service-manifest-v2",
    "forms": [
        {
            "id": "contact",
            "kind": "lead",
            "title": "Richiesta di informazioni",
            "description": "Raccontaci di cosa hai bisogno.",
            "purposeKey": "contact-request",
            "steps": [
                {
                    "id": "step-details",
                    "title": "I tuoi dati",
                    "description": "Ci servono per risponderti.",
                    "fields": [
                        {
                            "id": "full-name",
                            "label": "Nome e cognome",
                            "type": "text",
                            "required": true,
                            "dataCategory": "identity"
                        },
                        {
                            "id": "email",
                            "label": "E-mail",
                            "type": "email",
                            "required": true,
                            "dataCategory": "contact"
                        },
                        {
                            "id": "organization-type",
                            "label": "Tipo di cliente",
                            "type": "select",
                            "required": true,
                            "dataCategory": "context",
                            "options": [
                                {
                                    "value": "opzione-1",
                                    "label": "Opzione 1"
                                },
                                {
                                    "value": "opzione-2",
                                    "label": "Opzione 2"
                                },
                                {
                                    "value": "opzione-3",
                                    "label": "Opzione 3"
                                },
                                {
                                    "value": "opzione-4",
                                    "label": "Opzione 4"
                                }
                            ]
                        },
                        {
                            "id": "project-scope",
                            "label": "Argomento",
                            "type": "select",
                            "required": true,
                            "dataCategory": "request",
                            "options": [
                                {
                                    "value": "opzione-1",
                                    "label": "Opzione 1"
                                },
                                {
                                    "value": "opzione-2",
                                    "label": "Opzione 2"
                                },
                                {
                                    "value": "opzione-3",
                                    "label": "Opzione 3"
                                },
                                {
                                    "value": "opzione-4",
                                    "label": "Opzione 4"
                                },
                                {
                                    "value": "opzione-5",
                                    "label": "Opzione 5"
                                }
                            ]
                        },
                        {
                            "id": "message",
                            "label": "Messaggio",
                            "type": "textarea",
                            "required": true,
                            "dataCategory": "request"
                        }
                    ]
                }
            ],
            "submitLabel": "Invia richiesta",
            "successMessage": "Richiesta ricevuta.",
            "privacyNoticeRef": "project-default"
        }
    ],
    "collections": null
};

describe("form manifest repair of closed lists", () => {
    it("keeps a form whose kind is not in the list, mapped to its nearest kind", () => {
        const result = parseServiceManifest(REAL_MANIFEST);
        expect(result?.success).toBe(true);
        if (!result?.success) return;
        expect(result.data.forms?.[0]?.kind).toBe("commercial_lead");
        expect(result.data.forms?.[0]?.steps[0]?.fields.map((field) => field.id)).toEqual(["full-name", "email", "organization-type", "project-scope", "message"]);
    });

    it("maps unknown kinds to custom and known synonyms of types and categories; unknown types still fail", () => {
        const form = (kind: string, type: string, dataCategory: string) => ({
            version: "service-manifest-v1",
            forms: [{ ...REAL_MANIFEST.forms[0], kind, steps: [{ id: "s", title: "S", fields: [{ id: "a", type, label: "A", required: true, dataCategory }] }] }],
        });
        const ok = parseServiceManifest(form("Something Else", "phone", "personal"));
        expect(ok?.success).toBe(true);
        if (ok?.success) {
            expect(ok.data.forms?.[0]?.kind).toBe("custom");
            expect(ok.data.forms?.[0]?.steps[0]?.fields[0]?.type).toBe("tel");
            expect(ok.data.forms?.[0]?.steps[0]?.fields[0]?.dataCategory).toBe("identity");
        }
        expect(parseServiceManifest(form("contact", "signature-pad", "identity"))?.success).toBe(false);
    });
});
