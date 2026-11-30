/**
 * Server-side validation of a capture submission against the form definition of the DEPLOYED
 * service manifest (FORMS_CAPTURE.md §Validation). The validator itself lives in
 * `@andy-code-cat/contracts` (formSubmissionValidation.ts) because the export kit's standalone
 * server embeds the same function: one validator, two hosts.
 */
export {
    validateFormSubmission,
    FORM_TEXT_DEFAULT_MAX_LENGTH as DEFAULT_TEXT_MAX_LENGTH,
    FORM_TEXTAREA_DEFAULT_MAX_LENGTH as DEFAULT_TEXTAREA_MAX_LENGTH,
    type FormSubmissionValidation,
} from "@andy-code-cat/contracts";
