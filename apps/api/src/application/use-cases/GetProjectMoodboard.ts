import type { ProjectMoodboard } from "../../domain/entities/ProjectMoodboard";
import type { ProjectMoodboardRepository } from "../../domain/repositories/ProjectMoodboardRepository";
import type { ProjectRepository } from "../../domain/repositories/ProjectRepository";

/**
 * The brief and style of a project of either kind: a kiosk has its own, as any project
 * (docs/specs/KIOSK_MODE.md §12.4). Which kinds a route accepts is the route's sandbox.
 */
export class GetProjectMoodboard {
    constructor(
        private readonly moodboardRepo: ProjectMoodboardRepository,
        private readonly projectRepo: Pick<ProjectRepository, "findIdentityForUser">,
    ) { }

    async execute(projectId: string, userId: string): Promise<ProjectMoodboard> {
        // Verify ownership (double sandbox)
        const project = await this.projectRepo.findIdentityForUser(projectId, userId);
        if (!project) {
            throw Object.assign(new Error("Project not found"), { statusCode: 404 });
        }

        const existing = await this.moodboardRepo.findByProjectId(projectId);
        if (existing) return existing;

        // Auto-create with inherit-from-user defaults
        return this.moodboardRepo.initForProject({ projectId, userId, inheritFromUser: true });
    }
}
