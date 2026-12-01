import type { FormSubmission, FormSubmissionLimits } from "../../domain/entities/FormSubmission";
import type {
    ProjectDataCapability,
    ProjectDataColumn,
    ProjectDataFilter,
    ProjectDataGroupSummary,
    ProjectDataListQuery,
    ProjectDataPolicy,
    ProjectDataRecord,
    ProjectDataScope,
} from "../../domain/projectData/ProjectDataCapability";
import type { FormSubmissionRepository } from "../../domain/repositories/FormSubmissionRepository";
import type { PreviewSnapshotRepository } from "../../domain/repositories/PreviewSnapshotRepository";
import type { SiteDeploymentRepository } from "../../domain/repositories/SiteDeploymentRepository";
import type { EmailOutboxRepository } from "../../domain/repositories/EmailOutboxRepository";

export const FORMS_PROJECT_DATA_CAPABILITY_ID = "forms";

/**
 * What the owner sees of one submission. The IP hash is left out: it exists for abuse
 * investigation, not for the owner's inbox (FORMS_CAPTURE.md §Data stored).
 */
function toRecord(submission: FormSubmission): ProjectDataRecord {
    return {
        id: submission.id,
        groupId: submission.formId,
        createdAt: submission.createdAt,
        data: {
            fields: { ...submission.fields },
            privacyNoticeVersion: submission.privacyNoticeVersion,
            publishId: submission.publishId,
            snapshotId: submission.snapshotId,
        },
    };
}

/**
 * Form submissions as a project data capability: one group per form id. Every call passes the
 * owner + project scope it receives straight to the repository, which spreads it into every query.
 */
export class FormsProjectDataCapability implements ProjectDataCapability {
    readonly id = FORMS_PROJECT_DATA_CAPABILITY_ID;
    readonly label = "Form submissions";

    readonly policy: ProjectDataPolicy;

    constructor(private readonly deps: {
        submissions: FormSubmissionRepository;
        deployments: Pick<SiteDeploymentRepository, "findActiveByProjectId">;
        snapshots: Pick<PreviewSnapshotRepository, "findById">;
        limits: FormSubmissionLimits;
        /** The owner's notice of each submission (`form-submission:<id>`), shown beside it. */
        emails?: Pick<EmailOutboxRepository, "deliveriesByKeys">;
    }) {
        const { quota, retentionDays } = deps.limits;
        this.policy = {
            retentionDays,
            maxRecordsPerGroup: quota.maxPerForm,
            maxRecordsPerProject: quota.maxPerProject,
            maxBytesPerProject: quota.maxBytesPerProject,
            atLimit: "refuse",
        };
    }

    /**
     * Form titles from the live deployment's manifest, when there is one. Two point reads; a
     * failure only costs the labels (the group falls back to its form id), never the data.
     */
    private async formTitles(scope: ProjectDataScope): Promise<Map<string, { title: string; columns: ProjectDataColumn[] }>> {
        try {
            const deployment = await this.deps.deployments.findActiveByProjectId(scope.projectId);
            if (!deployment || deployment.userId !== scope.ownerUserId) return new Map();
            const snapshot = await this.deps.snapshots.findById(scope.projectId, deployment.snapshotId);
            return new Map((snapshot?.serviceManifest?.forms ?? []).map((form) => [form.id, {
                title: form.title,
                // Declared fields in form order: the owner's table and CSV columns.
                columns: form.steps.flatMap((step) => step.fields).map((field) => ({ key: field.id, label: field.label })),
            }]));
        } catch (error) {
            console.warn("[form-capture] form titles unavailable; using form ids", {
                projectId: scope.projectId,
                error: error instanceof Error ? error.name : "unknown",
            });
            return new Map();
        }
    }

    async groups(scope: ProjectDataScope): Promise<ProjectDataGroupSummary[]> {
        const [groups, titles] = await Promise.all([this.deps.submissions.groups(scope), this.formTitles(scope)]);
        return groups.map((group) => {
            const form = titles.get(group.formId);
            return {
                id: group.formId,
                label: form?.title ?? group.formId,
                records: group.records,
                lastWriteAt: group.lastWriteAt,
                ...(form?.columns.length ? { columns: form.columns } : {}),
            };
        });
    }

    /**
     * One submission as a table row: its field values, the e-mail sent to the owner for it (when
     * known), then the privacy notice it was sent under.
     */
    toRow(record: ProjectDataRecord): Record<string, unknown> {
        const fields = (record.data.fields ?? {}) as Record<string, unknown>;
        const email = record.data.ownerEmail as { status: string; at?: string; to: string } | undefined;
        return {
            ...fields,
            ...(email ? { ownerEmail: email.at ? `${email.status} ${email.at} ${email.to}` : `${email.status} ${email.to}` } : {}),
            privacyNoticeVersion: record.data.privacyNoticeVersion,
        };
    }

    /** Attaches the owner's notice e-mail of each submission; a failure only costs the column. */
    private async withOwnerEmails(scope: ProjectDataScope, records: ProjectDataRecord[]): Promise<ProjectDataRecord[]> {
        if (!this.deps.emails || records.length === 0) return records;
        try {
            const deliveries = await this.deps.emails.deliveriesByKeys(scope.ownerUserId, records.map((record) => `form-submission:${record.id}`));
            const byKey = new Map(deliveries.map((delivery) => [delivery.idempotencyKey, delivery]));
            return records.map((record) => {
                const delivery = byKey.get(`form-submission:${record.id}`);
                if (!delivery) return record;
                const at = delivery.sentAt ?? delivery.failedAt;
                return {
                    ...record,
                    data: {
                        ...record.data,
                        ownerEmail: { status: delivery.status, ...(at ? { at: at.toISOString() } : {}), to: delivery.toMasked },
                    },
                };
            });
        } catch (error) {
            console.warn("[form-capture] e-mail state unavailable", { projectId: scope.projectId, error: error instanceof Error ? error.name : "unknown" });
            return records;
        }
    }

    async list(scope: ProjectDataScope, query: ProjectDataListQuery): Promise<{ items: ProjectDataRecord[]; total: number }> {
        const page = await this.deps.submissions.list(scope, {
            formId: query.groupId,
            page: query.page,
            limit: query.limit,
            search: query.search,
            from: query.from,
            to: query.to,
        });
        return { items: await this.withOwnerEmails(scope, page.items.map(toRecord)), total: page.total };
    }

    async exportRecords(scope: ProjectDataScope, filter: ProjectDataFilter, max: number): Promise<ProjectDataRecord[]> {
        const records = (await this.deps.submissions.listNewest(scope, { formId: filter.groupId, search: filter.search, from: filter.from, to: filter.to }, max)).map(toRecord);
        // Export batches of 200 keys (the repository's bound), newest first like the file.
        const out: ProjectDataRecord[] = [];
        for (let i = 0; i < records.length; i += 200) out.push(...await this.withOwnerEmails(scope, records.slice(i, i + 200)));
        return out;
    }

    async deleteRecord(scope: ProjectDataScope, recordId: string): Promise<boolean> {
        return this.deps.submissions.deleteById(scope, recordId);
    }

    async clear(scope: ProjectDataScope, groupId?: string): Promise<number> {
        return this.deps.submissions.deleteMany(scope, groupId);
    }
}
