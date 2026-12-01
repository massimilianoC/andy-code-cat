import { DEFAULT_PROJECT_NOTIFICATION_SETTINGS } from "@andy-code-cat/contracts";
import type { ProjectNotificationSettings } from "../../domain/entities/Project";
import type { SystemNotificationRepository } from "../../domain/repositories/SystemNotificationRepository";
import type { EmailQueue } from "../email/EmailOutbox";
import { buildFormOwnerEmail } from "../email/formOwnerEmail";
import { isPlainEmail } from "../email/emailAddress";

/** New submissions of one form within this window are counted on one notification. */
export const DATA_NOTIFICATION_COALESCE_MS = 10 * 60 * 1000;

export function resolveProjectNotificationSettings(stored?: ProjectNotificationSettings): ProjectNotificationSettings {
    return {
        formSubmissions: { ...DEFAULT_PROJECT_NOTIFICATION_SETTINGS.formSubmissions, ...stored?.formSubmissions },
    };
}

export interface FormSubmissionEvent {
    ownerUserId: string;
    projectId: string;
    projectName: string;
    formId: string;
    formTitle: string;
    settings?: ProjectNotificationSettings;
    /** For the owner's e-mail only; the in-app notice never carries values. */
    submissionId: string;
    ownerEmail?: string;
    values: Array<{ label: string; type: string; value: string | number | boolean | undefined }>;
}

/**
 * Tells a project's owner about new data collected by the project (docs/specs/PROJECT_HUB_SPEC.md §5).
 * In-app: one unread notification per form, counting the submissions of the last 10 minutes,
 * linked to the workspace on PROGETTO → DATI → Moduli. Never carries the submitted values.
 */
export class ProjectDataNotifier {
    constructor(private readonly deps: {
        notifications: Pick<SystemNotificationRepository, "coalesce">;
        /** Absent while MAIL_TRANSPORT is disabled: no e-mail is queued. */
        email?: { queue: Pick<EmailQueue, "enqueue">; appBaseUrl: string };
        now?: () => Date;
    }) { }

    async formSubmission(event: FormSubmissionEvent): Promise<void> {
        const settings = resolveProjectNotificationSettings(event.settings);
        await Promise.all([
            settings.formSubmissions.inApp ? this.inAppFormNotice(event) : Promise.resolve(),
            settings.formSubmissions.email ? this.formOwnerEmail(event) : Promise.resolve(),
        ]);
    }

    /** One e-mail per submission to the account owner (the controller of the data). */
    private async formOwnerEmail(event: FormSubmissionEvent): Promise<void> {
        const email = this.deps.email;
        if (!email || !isPlainEmail(event.ownerEmail)) return;
        const outcome = await email.queue.enqueue({
            type: "form_owner_notice",
            idempotencyKey: `form-submission:${event.submissionId}`,
            ownerUserId: event.ownerUserId,
            projectId: event.projectId,
            message: buildFormOwnerEmail({
                ownerEmail: event.ownerEmail,
                projectName: event.projectName,
                formTitle: event.formTitle,
                values: event.values,
                workspaceUrl: `${email.appBaseUrl.replace(/\/$/, "")}/workspace/${event.projectId}?hub=dati.moduli`,
            }),
        });
        if (outcome === "capped") console.warn("[email] owner notices capped for the hour", { projectId: event.projectId });
    }

    private async inAppFormNotice(event: FormSubmissionEvent): Promise<void> {
        const now = this.deps.now?.() ?? new Date();
        await this.deps.notifications.coalesce(
            { userId: event.ownerUserId, projectId: event.projectId, sourceEventType: "form_submission_received", key: event.formId },
            new Date(now.getTime() - DATA_NOTIFICATION_COALESCE_MS),
            {
                userId: event.ownerUserId,
                projectId: event.projectId,
                audience: "user",
                domain: "data",
                severity: "info",
                title: "",
                message: "",
                sourceEventType: "form_submission_received",
                metadata: {
                    formId: event.formId,
                    workspacePath: `/workspace/${event.projectId}?hub=dati.moduli`,
                },
            },
            (count) => ({
                title: count === 1 ? `Nuovo invio: ${event.formTitle}` : `${count} nuovi invii: ${event.formTitle}`,
                message: `${event.projectName} · modulo «${event.formTitle}». Apri PROGETTO → Dati → Moduli per leggerli.`,
            }),
        );
    }
}
