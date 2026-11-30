import { describe, expect, it } from "vitest";
import { serviceManifestSchema, splitOversizedFormSteps } from "../serviceManifest";

const field = (id: string) => ({ id, type: "text", label: id, required: false, dataCategory: "request" });
const manifest = (fields: number) => ({
    version: "service-manifest-v1",
    forms: [{
        id: "iscrizione", kind: "contact", title: "Iscrizione", purposeKey: "contact-request", submitLabel: "Invia",
        successMessage: "Ricevuto", privacyNoticeRef: "project-default",
        steps: [{ id: "dati", title: "Dati", description: "Chi sei", fields: Array.from({ length: fields }, (_, i) => field(`f${i + 1}`)) }],
    }],
});

describe("splitOversizedFormSteps", () => {
    it("splits a step with too many fields into consecutive valid steps, losing nothing", () => {
        expect(serviceManifestSchema.safeParse(manifest(7)).success).toBe(false);
        const repaired = serviceManifestSchema.parse(splitOversizedFormSteps(manifest(7)));
        const steps = repaired.forms[0]!.steps;
        expect(steps.map((step) => [step.id, step.title, step.fields.map((f) => f.id)])).toEqual([
            ["dati", "Dati (1/2)", ["f1", "f2", "f3", "f4", "f5"]],
            ["dati-2", "Dati (2/2)", ["f6", "f7"]],
        ]);
        expect(steps[0]!.description).toBe("Chi sei");
        expect(steps[1]!.description).toBeUndefined();
    });

    it("leaves valid manifests and non-manifests unchanged", () => {
        expect(splitOversizedFormSteps(manifest(5))).toEqual(manifest(5));
        expect(splitOversizedFormSteps(null)).toBeNull();
        expect(splitOversizedFormSteps({ forms: "x" })).toEqual({ forms: "x" });
    });

    it("does not hide other violations: a form over 20 fields stays invalid", () => {
        expect(serviceManifestSchema.safeParse(splitOversizedFormSteps(manifest(21))).success).toBe(false);
    });
});
