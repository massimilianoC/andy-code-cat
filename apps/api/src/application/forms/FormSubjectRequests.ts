import type { FormSubjectMatchesDto } from "@andy-code-cat/contracts";
import type { FormSubmission } from "../../domain/entities/FormSubmission";
import type { ProjectDataScope } from "../../domain/projectData/ProjectDataCapability";
import type { FormSubmissionRepository } from "../../domain/repositories/FormSubmissionRepository";
import { toProjectDataRecordDto } from "../projectData/ManageProjectData";
import { sha256Hex, type ProjectDataExportRegister } from "../projectData/exportRegister";

/** Upper bound of one data-subject answer; a person with more submissions is rare and is served in parts. */
export const FORM_SUBJECT_MAX_RECORDS = 1_000;

function toRecordDto(submission: FormSubmission) {
    return toProjectDataRecordDto({
        id: submission.id,
        groupId: submission.formId,
        createdAt: submission.createdAt,
        data: { fields: { ...submission.fields }, privacyNoticeVersion: submission.privacyNoticeVersion },
    });
}

/**
 * Requests of a data subject about their form submissions (GDPR arts. 15–17): the owner finds
 * every submission holding the person's e-mail address, hands them a copy, or erases them.
 * The address is matched exactly (case-insensitive) and is never written to a log: the export
 * register records only that a data-subject export happened.
 */
export class FormSubjectRequests {
    constructor(private readonly deps: {
        submissions: Pick<FormSubmissionRepository, "findByFieldValue" | "deleteByFieldValue">;
        register?: Pick<ProjectDataExportRegister, "record">;
        now?: () => Date;
    }) { }

    async find(scope: ProjectDataScope, email: string): Promise<FormSubjectMatchesDto> {
        const items = await this.deps.submissions.findByFieldValue(scope, email, FORM_SUBJECT_MAX_RECORDS);
        return { total: items.length, items: items.map(toRecordDto) };
    }

    async exportFile(scope: ProjectDataScope, email: string): Promise<{ filename: string; body: string; rows: number }> {
        const now = this.deps.now?.() ?? new Date();
        const items = await this.deps.submissions.findByFieldValue(scope, email, FORM_SUBJECT_MAX_RECORDS);
        const body = JSON.stringify({
            kind: "form-submissions-of-a-data-subject",
            exportedAt: now.toISOString(),
            total: items.length,
            records: items.map(toRecordDto),
        }, null, 2);
        await this.deps.register?.record({
            ownerUserId: scope.ownerUserId,
            projectId: scope.projectId,
            userId: scope.ownerUserId,
            capability: "forms-subject",
            filter: { subject: true },
            format: "json",
            rows: items.length,
            sha256: sha256Hex(body),
            at: now,
        });
        const stamp = now.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
        return { filename: `form-submissions-data-subject-${stamp}.json`, body, rows: items.length };
    }

    /** `confirm` must repeat the address: a typed confirmation before an erasure. */
    async erase(scope: ProjectDataScope, email: string, confirm: string): Promise<{ removed: number }> {
        if (confirm.trim().toLowerCase() !== email.trim().toLowerCase()) {
            throw Object.assign(new Error("Erase confirmation does not match the address"), {
                statusCode: 400,
                code: "FORM_SUBJECT_CONFIRMATION_MISMATCH",
                userMessage: "Type the same e-mail address to confirm.",
            });
        }
        return { removed: await this.deps.submissions.deleteByFieldValue(scope, email) };
    }
}
