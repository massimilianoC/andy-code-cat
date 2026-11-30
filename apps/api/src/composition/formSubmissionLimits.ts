import { env } from "../config";
import type { FormSubmissionLimits } from "../domain/entities/FormSubmission";

/**
 * The one reading of the form submission limits from the environment. The public submit path
 * enforces them and the owner's data panel shows them, so both take them from here.
 */
export function formSubmissionLimits(): FormSubmissionLimits {
    return {
        quota: {
            maxPerForm: env.FORM_SUBMISSIONS_MAX_PER_FORM,
            maxPerProject: env.FORM_SUBMISSIONS_MAX_PER_PROJECT,
            maxBytesPerProject: env.FORM_SUBMISSIONS_MAX_BYTES_PER_PROJECT,
        },
        retentionDays: env.FORM_SUBMISSION_RETENTION_DAYS,
    };
}
