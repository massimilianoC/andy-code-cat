import type {
    FormSubmission,
    FormSubmissionGroup,
    FormSubmissionExportQuery,
    FormSubmissionListQuery,
    FormSubmissionProjectScope,
    FormSubmissionScope,
    FormSubmissionUsage,
    NewFormSubmission,
} from "../entities/FormSubmission";

/**
 * Port of the shared `form_submissions` collection. Every method takes a whole scope and the
 * implementation spreads it into every filter; no method accepts a free-form filter.
 */
export interface FormSubmissionRepository {
    /** Stores the submission; it expires at `expiresAt` (retention). */
    create(scope: FormSubmissionScope, submission: NewFormSubmission, expiresAt: Date): Promise<FormSubmission>;
    /** Records and bytes held by the form and by its whole project. */
    usage(scope: FormSubmissionScope): Promise<FormSubmissionUsage>;
    /** Forms of the project that have submissions, with counts. */
    groups(scope: FormSubmissionProjectScope): Promise<FormSubmissionGroup[]>;
    /** Newest first. */
    list(scope: FormSubmissionProjectScope, query: FormSubmissionListQuery): Promise<{ items: FormSubmission[]; total: number }>;
    /** Newest first, at most `max`. */
    listNewest(scope: FormSubmissionProjectScope, query: FormSubmissionExportQuery, max: number): Promise<FormSubmission[]>;
    deleteById(scope: FormSubmissionProjectScope, submissionId: string): Promise<boolean>;
    /**
     * Submissions holding `value` (an e-mail address, compared case-insensitively) in any field:
     * a data subject's request (GDPR arts. 15–17). Newest first, at most `max`.
     */
    findByFieldValue(scope: FormSubmissionProjectScope, value: string, max: number): Promise<FormSubmission[]>;
    /** Deletes every submission `findByFieldValue` would find; returns how many. */
    deleteByFieldValue(scope: FormSubmissionProjectScope, value: string): Promise<number>;
    /** One form, or every form of the project when formId is undefined. Returns how many were removed. */
    deleteMany(scope: FormSubmissionProjectScope, formId?: string): Promise<number>;
}
