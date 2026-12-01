import { DEFAULT_PROJECT_NOTIFICATION_SETTINGS } from "@andy-code-cat/contracts";
import type { ProjectNotificationSettings } from "../../domain/entities/Project";
import type { SystemNotificationRepository } from "../../domain/repositories/SystemNotificationRepository";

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
}

/**
 * Tells a project's owner about new data collected by the project (docs/specs/PROJECT_HUB_SPEC.md §5).
 * In-app: one unread notification per form, counting the submissions of the last 10 minutes,
 * linked to the workspace on PROGETTO → DATI → Moduli. Never carries the submitted values.
 */
export class ProjectDataNotifier {
    constructor(private readonly deps: {
        notifications: Pick<SystemNotificationRepository, "coalesce">;
        now?: () => Date;
    }) { }

    async formSubmission(event: FormSubmissionEvent): Promise<void> {
        const settings = resolveProjectNotificationSettings(event.settings);
        if (!settings.formSubmissions.inApp) return;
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
