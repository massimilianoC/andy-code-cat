import type { ProjectFormSettingsInput, ProjectNotificationSettingsDto } from "@andy-code-cat/contracts";
import { call } from "./call";

export function getProjectFormSettings(token: string, projectId: string) {
    return call<{ settings: ProjectFormSettingsInput | null }>(
        "GET",
        `/v1/projects/${projectId}/services/forms`,
        undefined,
        {
            Authorization: `Bearer ${token}`,
            "x-project-id": projectId,
        },
    );
}

export function updateProjectFormSettings(
    token: string,
    projectId: string,
    settings: ProjectFormSettingsInput,
) {
    return call<{ settings: ProjectFormSettingsInput }>(
        "PUT",
        `/v1/projects/${projectId}/services/forms`,
        settings,
        {
            Authorization: `Bearer ${token}`,
            "x-project-id": projectId,
        },
    );
}

/** Where the owner hears about new data of the project (PROJECT_HUB_SPEC.md §5). */
export function getProjectNotificationSettings(token: string, projectId: string) {
    return call<{ settings: ProjectNotificationSettingsDto }>(
        "GET",
        `/v1/projects/${projectId}/services/notifications`,
        undefined,
        { Authorization: `Bearer ${token}`, "x-project-id": projectId },
    );
}

export function updateProjectNotificationSettings(token: string, projectId: string, settings: ProjectNotificationSettingsDto) {
    return call<{ settings: ProjectNotificationSettingsDto }>(
        "PUT",
        `/v1/projects/${projectId}/services/notifications`,
        settings,
        { Authorization: `Bearer ${token}`, "x-project-id": projectId },
    );
}
