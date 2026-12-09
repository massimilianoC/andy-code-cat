import type { Project } from "../../domain/entities/Project";
import type { ProjectAssetRepository } from "../../domain/repositories/ProjectAssetRepository";
import type { ProjectKind, ProjectRepository } from "../../domain/repositories/ProjectRepository";

function refused(statusCode: number, code: string, userMessage: string): Error {
    return Object.assign(new Error(userMessage), { statusCode, code, userMessage });
}

/**
 * Featured image of a project (PROJECT_HUB_SPEC.md §3 INFO): an image asset the owner can read in
 * this project, or null for the automatic one (the active version's screenshot).
 */
export class SetProjectCover {
    constructor(private readonly deps: {
        projects: Pick<ProjectRepository, "setCover">;
        assets: Pick<ProjectAssetRepository, "findById">;
    }) { }

    /** `kind` is the sandbox's: "kiosk" only behind the kiosk-aware sandbox (a kiosk's cover). */
    async execute(projectId: string, userId: string, assetId: string | null, kind: ProjectKind = "artifact"): Promise<Project> {
        if (assetId !== null) {
            const asset = await this.deps.assets.findById(assetId, projectId, userId);
            if (!asset) throw refused(404, "PROJECT_COVER_ASSET_NOT_FOUND", "This image is not in the project's media.");
            if (!asset.mimeType.startsWith("image/")) throw refused(400, "PROJECT_COVER_NOT_IMAGE", "The featured image must be an image.");
        }
        const project = await this.deps.projects.setCover(projectId, userId, assetId, kind);
        if (!project) throw refused(404, "PROJECT_NOT_FOUND", "Project not found.");
        return project;
    }
}
