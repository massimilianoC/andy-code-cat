import { describe, expect, it } from "vitest";
import {
    FORM_TEXT_DEFAULT_MAX_LENGTH, FORM_TEXTAREA_DEFAULT_MAX_LENGTH, validateFormSubmission,
} from "../formSubmissionValidation";
import type { FormDefinitionV1 } from "../serviceManifest";

const form: FormDefinitionV1 = {
    id: "contact", kind: "contact", title: "Contact", purposeKey: "contact-request", submitLabel: "Send", successMessage: "Thanks",
    privacyNoticeRef: "project-default",
    steps: [{ id: "one", title: "One", fields: [
        { id: "name", type: "text", label: "Name", required: true, dataCategory: "identity" },
        { id: "note", type: "textarea", label: "Note", required: false, dataCategory: "request" },
    ] }],
};

describe("validateFormSubmission — one validator, two hosts", () => {
    it("is self-contained: its source, evaluated alone, judges exactly as the function does", () => {
        const copy = new Function(`return ${validateFormSubmission.toString()};`)() as typeof validateFormSubmission;
        const cases: Array<Record<string, unknown>> = [
            { name: "Ada" }, {}, { name: "x".repeat(FORM_TEXT_DEFAULT_MAX_LENGTH + 1) }, { name: "Ada", note: "y".repeat(FORM_TEXTAREA_DEFAULT_MAX_LENGTH + 1) },
            { name: "Ada", other: 1 }, { name: 3 },
        ];
        for (const fields of cases) expect(copy(form, fields)).toEqual(validateFormSubmission(form, fields));
    });

    it("keeps its inlined default caps equal to the exported ones", () => {
        expect(validateFormSubmission(form, { name: "x".repeat(FORM_TEXT_DEFAULT_MAX_LENGTH) }).ok).toBe(true);
        expect(validateFormSubmission(form, { name: "x".repeat(FORM_TEXT_DEFAULT_MAX_LENGTH + 1) }).ok).toBe(false);
        expect(validateFormSubmission(form, { name: "Ada", note: "y".repeat(FORM_TEXTAREA_DEFAULT_MAX_LENGTH) }).ok).toBe(true);
        expect(validateFormSubmission(form, { name: "Ada", note: "y".repeat(FORM_TEXTAREA_DEFAULT_MAX_LENGTH + 1) }).ok).toBe(false);
    });
});
