import type { FormSubmissionIssue } from "./forms";
import type { FormDefinitionV1 } from "./serviceManifest";

/**
 * Validation of a capture submission against a form definition (FORMS_CAPTURE.md §Validation):
 * the one validator of the platform's submit route AND of the export kit's standalone server.
 *
 * The definition is the only authority: a key it does not declare is refused, every declared
 * constraint is enforced, and nothing the browser checked is trusted. Issues name the field and a
 * reason; they never carry the submitted value.
 *
 * Self-contained on purpose — every helper and constant lives inside the function and nothing is
 * imported at run time — so its compiled source (`validateFormSubmission.toString()`) is embedded
 * as is in `server/server.mjs` of the export kit. A contract test runs one table of submissions
 * against both copies; the kit never carries a second, hand-written validator.
 */

export type FormSubmissionFieldValue = string | number | boolean;

export type FormSubmissionValidation =
    | { ok: true; values: Record<string, FormSubmissionFieldValue> }
    | { ok: false; issues: FormSubmissionIssue[] };

/** Default length caps when the manifest declares none. */
export const FORM_TEXT_DEFAULT_MAX_LENGTH = 500;
export const FORM_TEXTAREA_DEFAULT_MAX_LENGTH = 5000;

export function validateFormSubmission(form: FormDefinitionV1, submitted: Record<string, unknown>): FormSubmissionValidation {
    // Keep in sync with FORM_TEXT_DEFAULT_MAX_LENGTH / FORM_TEXTAREA_DEFAULT_MAX_LENGTH (a test checks it).
    const TEXT_MAX = 500;
    const TEXTAREA_MAX = 5000;
    const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const TEL_RE = /^[+0-9][0-9 ().\-/]{2,39}$/;
    const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
    const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
    // C0 controls except tab, line feed and carriage return; plus DEL.
    // eslint-disable-next-line no-control-regex
    const FORBIDDEN_CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

    type Field = FormDefinitionV1["steps"][number]["fields"][number];
    type Reason = FormSubmissionIssue["reason"];
    type Result = { value?: FormSubmissionFieldValue; reason?: Reason };

    const isValidDate = (value: string): boolean => {
        const match = DATE_RE.exec(value);
        if (!match) return false;
        const year = Number(match[1]);
        const month = Number(match[2]);
        const day = Number(match[3]);
        const date = new Date(Date.UTC(year, month - 1, day));
        return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
    };
    const isHttpUrl = (value: string): boolean => {
        try {
            const url = new URL(value);
            return url.protocol === "http:" || url.protocol === "https:";
        } catch {
            return false;
        }
    };
    const checkbox = (field: Field, raw: unknown): Result => {
        let checked: boolean;
        if (raw === undefined || raw === false || raw === "" || raw === "false") checked = false;
        else if (raw === true || raw === "true" || raw === "on") checked = true;
        else return { reason: "invalid_type" };
        if (field.required && !checked) return { reason: "required" };
        return { value: checked };
    };
    const number = (field: Field, raw: unknown): Result => {
        if (raw === undefined || (typeof raw === "string" && raw.trim() === "")) return field.required ? { reason: "required" } : {};
        let value: number;
        if (typeof raw === "number") value = raw;
        else if (typeof raw === "string" && /^-?\d+(\.\d+)?$/.test(raw.trim()) && raw.trim().length <= 32) value = Number(raw.trim());
        else return { reason: "invalid_type" };
        if (!Number.isFinite(value)) return { reason: "invalid_type" };
        if ((field.min !== undefined && value < field.min) || (field.max !== undefined && value > field.max)) return { reason: "out_of_range" };
        return { value };
    };
    const text = (field: Field, raw: unknown): Result => {
        if (raw === undefined) return field.required ? { reason: "required" } : {};
        if (typeof raw !== "string") return { reason: "invalid_type" };
        const value = field.type === "textarea" ? raw.replace(/\r\n?/g, "\n").trim() : raw.trim();
        if (value === "") return field.required ? { reason: "required" } : {};
        if (FORBIDDEN_CONTROL_RE.test(value)) return { reason: "invalid_format" };
        if (field.type !== "textarea" && /[\r\n]/.test(value)) return { reason: "invalid_format" };
        // The manifest's own cap wins (bounded by the contract); the defaults apply when it has none.
        const maxLength = field.maxLength ?? (field.type === "textarea" ? TEXTAREA_MAX : TEXT_MAX);
        if (value.length > maxLength) return { reason: "too_long" };
        if (field.minLength !== undefined && value.length < field.minLength) return { reason: "too_short" };
        switch (field.type) {
            case "email":
                if (value.length > 254 || !EMAIL_RE.test(value)) return { reason: "invalid_format" };
                break;
            case "tel":
                if (!TEL_RE.test(value)) return { reason: "invalid_format" };
                break;
            case "url":
                if (!isHttpUrl(value)) return { reason: "invalid_format" };
                break;
            case "date":
                if (!isValidDate(value)) return { reason: "invalid_format" };
                break;
            case "time":
                if (!TIME_RE.test(value)) return { reason: "invalid_format" };
                break;
            case "select":
            case "radio":
                if (!(field.options ?? []).some((option) => option.value === value)) return { reason: "invalid_option" };
                break;
            default:
                break;
        }
        return { value };
    };

    const fields: Field[] = [];
    for (const step of form.steps) for (const field of step.fields) fields.push(field);
    const declared = new Set(fields.map((field) => field.id));
    const issues: FormSubmissionIssue[] = [];
    for (const key of Object.keys(submitted)) {
        if (!declared.has(key)) issues.push({ field: null, reason: "unknown_field" });
    }
    const values: Record<string, FormSubmissionFieldValue> = {};
    for (const field of fields) {
        const raw = Object.prototype.hasOwnProperty.call(submitted, field.id) ? submitted[field.id] : undefined;
        const result = field.type === "checkbox" ? checkbox(field, raw) : field.type === "number" ? number(field, raw) : text(field, raw);
        if (result.reason) issues.push({ field: field.id, reason: result.reason });
        else if (result.value !== undefined) values[field.id] = result.value;
    }
    return issues.length > 0 ? { ok: false, issues } : { ok: true, values };
}
