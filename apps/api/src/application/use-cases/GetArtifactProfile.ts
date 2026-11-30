import type { ArtifactProfile } from "@andy-code-cat/contracts";
import type { PreviewSnapshotRepository } from "../../domain/repositories/PreviewSnapshotRepository";

export interface ArtifactProfileView {
    snapshotId: string | null;
    /** null when there is no version, or the version predates the scanner (legacy, not analysed). */
    profile: ArtifactProfile | null;
}

/**
 * Read-only: the stored profile of the project's active version, or of one named version.
 * Callers have already established who may read the project (sandbox or superadmin).
 */
export class GetArtifactProfile {
    constructor(private readonly snapshots: Pick<PreviewSnapshotRepository, "getActiveForProject" | "findById">) { }

    async execute(projectId: string, snapshotId?: string): Promise<ArtifactProfileView> {
        const snapshot = snapshotId
            ? await this.snapshots.findById(projectId, snapshotId)
            : await this.snapshots.getActiveForProject(projectId);
        if (snapshotId && !snapshot) {
            throw Object.assign(new Error("Snapshot not found"), { statusCode: 404, code: "SNAPSHOT_NOT_FOUND" });
        }
        return { snapshotId: snapshot?.id ?? null, profile: snapshot?.metadata?.artifactProfile ?? null };
    }
}
