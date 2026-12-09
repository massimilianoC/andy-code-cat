/**
 * Creating a project and changing its name or preset — what POST/PATCH /v1/projects did in their
 * handlers, now one use case: the routes call it for the dashboard and Vibe, a background run
 * calls it for the project it creates and the preset its classification picked
 * (BACKGROUND_RUNS.md §1). A preset is resolved against the registry before it is applied
 * (AGENTS.md Rule Zero's second corollary) and seeds the moodboard where it is still empty.
 */
import type { PlatformConfigRepository } from "../../domain/repositories/PlatformConfigRepository";
import { applyAccessibilityDefaults } from "../accessibility/accessibilitySettings";
import { PRESET_MAP, type ProjectPreset } from "../../domain/entities/ProjectPreset";
import type { Project } from "../../domain/entities/Project";
import type { ProjectMoodboardRepository } from "../../domain/repositories/ProjectMoodboardRepository";
import type { ProjectPresetRepository } from "../../domain/repositories/ProjectPresetRepository";
import type { ProjectRepository } from "../../domain/repositories/ProjectRepository";
import { HttpError } from "../../presentation/http/errors/httpError";

export function buildPresetMoodboardSeed(name: string, preset: ProjectPreset) {
    const tags = preset.defaultTags;
    const brief = preset.briefTemplate.replace(/\{\{projectName\}\}/g, name);

    return {
        inheritFromUser: false,
        ...(tags.visualTags?.length ? { visualTags: tags.visualTags } : {}),
        ...(tags.paletteTags?.length ? { paletteTags: tags.paletteTags } : {}),
        ...(tags.typographyTags?.length ? { typographyTags: tags.typographyTags } : {}),
        ...(tags.layoutTags?.length ? { layoutTags: tags.layoutTags } : {}),
        ...(tags.toneTags?.length ? { toneTags: tags.toneTags } : {}),
        ...(tags.audienceTags?.length ? { audienceTags: tags.audienceTags } : {}),
        ...(tags.featureTags?.length ? { featureTags: tags.featureTags } : {}),
        ...(tags.sectorTags?.length ? { sectorTags: tags.sectorTags } : {}),
        ...(brief ? { projectBrief: brief } : {}),
        ...(preset.styleTemplate ? { styleNotes: preset.styleTemplate } : {}),
    };
}

export class ManageProject {
    constructor(
        private readonly projectRepository: ProjectRepository,
        private readonly presetRepository: ProjectPresetRepository,
        private readonly moodboardRepository: ProjectMoodboardRepository,
        /** Reads "accessibility on by default for new projects"; absent: never applied. */
        private readonly platformConfigRepository?: Pick<PlatformConfigRepository, "get">,
    ) { }

    private async resolvePreset(presetId: string | undefined): Promise<ProjectPreset | null> {
        if (presetId === undefined) return null;
        const preset = (await this.presetRepository.findById(presetId).catch(() => null)) ?? PRESET_MAP.get(presetId) ?? null;
        if (!preset) {
            throw new HttpError(`Unknown preset: ${presetId}`, { statusCode: 400, code: "UNKNOWN_PRESET" });
        }
        return preset;
    }

    async create(input: { userId: string; name: string; presetId?: string; parentProjectId?: string }): Promise<Project> {
        const preset = await this.resolvePreset(input.presetId);
        // Checked before the row exists: a refused guide leaves no orphan project behind.
        if (input.parentProjectId) await this.assertGuide(input.parentProjectId, input.userId);
        const project = await this.projectRepository.create(input.userId, input.name, input.presetId);
        if (preset) {
            await this.moodboardRepository.upsert(project.id, input.userId, buildPresetMoodboardSeed(input.name, preset));
        }
        await applyAccessibilityDefaults({ platformConfig: this.platformConfigRepository, projects: this.projectRepository }, project);
        if (input.parentProjectId) {
            await this.projectRepository.setParent(project.id, input.userId, input.parentProjectId);
            return { ...project, parentProjectId: input.parentProjectId };
        }
        return project;
    }

    async update(input: { projectId: string; userId: string; name?: string; presetId?: string }): Promise<Project> {
        const notFound = () => new HttpError("Project not found", { statusCode: 404, code: "PROJECT_NOT_FOUND" });
        const currentProject = await this.projectRepository.findByIdForUser(input.projectId, input.userId);
        if (!currentProject) throw notFound();

        const preset = await this.resolvePreset(input.presetId);
        const project = await this.projectRepository.update(input.projectId, input.userId, {
            name: input.name,
            presetId: input.presetId,
        });
        if (!project) throw notFound();

        if (preset && currentProject.presetId !== input.presetId) {
            const existingMoodboard = await this.moodboardRepository.findByProjectId(project.id);
            const presetSeed = buildPresetMoodboardSeed(project.name, preset);

            await this.moodboardRepository.upsert(project.id, input.userId, {
                ...(existingMoodboard?.inheritFromUser === undefined ? { inheritFromUser: presetSeed.inheritFromUser } : {}),
                ...(existingMoodboard?.visualTags?.length ? {} : { visualTags: presetSeed.visualTags }),
                ...(existingMoodboard?.paletteTags?.length ? {} : { paletteTags: presetSeed.paletteTags }),
                ...(existingMoodboard?.typographyTags?.length ? {} : { typographyTags: presetSeed.typographyTags }),
                ...(existingMoodboard?.layoutTags?.length ? {} : { layoutTags: presetSeed.layoutTags }),
                ...(existingMoodboard?.toneTags?.length ? {} : { toneTags: presetSeed.toneTags }),
                ...(existingMoodboard?.audienceTags?.length ? {} : { audienceTags: presetSeed.audienceTags }),
                ...(existingMoodboard?.featureTags?.length ? {} : { featureTags: presetSeed.featureTags }),
                ...(existingMoodboard?.sectorTags?.length ? {} : { sectorTags: presetSeed.sectorTags }),
                ...(existingMoodboard?.projectBrief ? {} : { projectBrief: presetSeed.projectBrief }),
                ...(existingMoodboard?.styleNotes ? {} : { styleNotes: presetSeed.styleNotes }),
            });
        }
        return project;
    }

    /**
     * A live project of the owner that has no guide of its own (GUIDE_NOT_FOUND / GUIDE_NESTED
     * otherwise), or one of the owner's kiosks: what is created in a kiosk has the kiosk as its guide,
     * and the kiosk's own guide project is the one second level (KIOSK_MODE.md §11). A kiosk's own
     * guide passes `kiosk: "refused"`: a kiosk never guides a kiosk (GUIDE_INVALID).
     */
    async assertGuide(guideProjectId: string, userId: string, options: { kiosk?: "allowed" | "refused" } = {}): Promise<void> {
        const guide = await this.projectRepository.findIdentityForUser(guideProjectId, userId);
        if (!guide) throw new HttpError("Guide project not found", { statusCode: 404, code: "GUIDE_NOT_FOUND" });
        if (guide.kind === "kiosk") {
            if (options.kiosk === "refused") throw new HttpError("A kiosk cannot be the guide of a kiosk", { statusCode: 400, code: "GUIDE_INVALID" });
            return;
        }
        if (guide.parentProjectId) {
            throw new HttpError("A guide project cannot have a guide of its own", { statusCode: 400, code: "GUIDE_NESTED" });
        }
    }

    /**
     * Sets (or clears, with null) the guide a project inherits from (docs/specs/KIOSK_MODE.md §9.1).
     * The guide is another live project of the same owner, one level deep: a guide has no guide, and a
     * project that is already someone's guide cannot get one.
     */
    async setParent(input: { projectId: string; userId: string; parentProjectId: string | null }): Promise<Project> {
        const notFound = () => new HttpError("Project not found", { statusCode: 404, code: "PROJECT_NOT_FOUND" });
        const project = await this.projectRepository.findByIdForUser(input.projectId, input.userId);
        if (!project) throw notFound();
        if (input.parentProjectId) {
            if (input.parentProjectId === input.projectId) {
                throw new HttpError("A project cannot be its own guide", { statusCode: 400, code: "GUIDE_INVALID" });
            }
            await this.assertGuide(input.parentProjectId, input.userId);
            if (await this.projectRepository.isGuide(input.projectId, input.userId)) {
                throw new HttpError("This project is the guide of other projects", { statusCode: 400, code: "GUIDE_NESTED" });
            }
        }
        if (!(await this.projectRepository.setParent(input.projectId, input.userId, input.parentProjectId))) throw notFound();
        const { parentProjectId: _previous, ...rest } = project;
        return input.parentProjectId ? { ...rest, parentProjectId: input.parentProjectId } : rest;
    }
}
