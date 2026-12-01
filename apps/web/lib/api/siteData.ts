import type {
    AndyDataRuntimeConfig,
    ApproveSiteDataCollectionsInput,
    SiteDataApprovalRequiredDto,
    SiteDataApprovalResultDto,
    SiteDataSchemaConflictDto,
} from "@andy-code-cat/contracts";
import { ApiError, call } from "./call";

/** Site data (D3b): approve the collections a version declares, so it can be published. */
export function approveSiteDataCollections(token: string, projectId: string, input: ApproveSiteDataCollectionsInput) {
    return call<SiteDataApprovalResultDto>(
        "POST",
        `/v1/projects/${projectId}/data/collections/approve`,
        input,
        { Authorization: `Bearer ${token}`, "x-project-id": projectId },
    );
}

/** The approval a version waits for before it can be published, or null. */
export function getPendingSiteDataApproval(token: string, projectId: string, snapshotId: string) {
    return call<{ pending: SiteDataApprovalRequiredDto | null }>(
        "GET",
        `/v1/projects/${projectId}/data/collections/pending?snapshotId=${encodeURIComponent(snapshotId)}`,
        undefined,
        { Authorization: `Bearer ${token}`, "x-project-id": projectId },
    );
}

/** The data the workspace preview of a version reads: the project's records, or the version's examples. */
export function getSiteDataPreview(token: string, projectId: string, snapshotId: string) {
    return call<{ data: AndyDataRuntimeConfig | null }>(
        "GET",
        `/v1/projects/${projectId}/data/preview?snapshotId=${encodeURIComponent(snapshotId)}`,
        undefined,
        { Authorization: `Bearer ${token}`, "x-project-id": projectId },
    );
}

/** The collections a publish refusal asks the owner to approve, or null for any other error. */
export function approvalRequiredOf(error: unknown): SiteDataApprovalRequiredDto | null {
    if (!(error instanceof ApiError) || error.status !== 409 || error.code !== "DATA_COLLECTIONS_NOT_APPROVED") return null;
    const details = error.details as SiteDataApprovalRequiredDto | undefined;
    return details && Array.isArray(details.collections) ? details : null;
}

/** The fields a publish refusal says would change type, or null for any other error. */
export function schemaConflictOf(error: unknown): SiteDataSchemaConflictDto | null {
    if (!(error instanceof ApiError) || error.status !== 409 || error.code !== "DATA_SCHEMA_CONFLICT") return null;
    const details = error.details as SiteDataSchemaConflictDto | undefined;
    return details && Array.isArray(details.conflicts) ? details : { code: "DATA_SCHEMA_CONFLICT", conflicts: [] };
}
