/**
 * The guide a project inherits from (docs/specs/KIOSK_MODE.md §9.1): an ordinary project of the same
 * owner, edited with the Project Hub, whose moodboard states the guidelines every project born
 * inside a kiosk follows — "always pixel art, always my mascot", a brand's tone, its audience.
 *
 * One block, read by the brief (VibePrefill, the light proposal included) and by every generation
 * (ResolvePromptExecution). Live: a change to the guide reaches the next brief and generation.
 * The guide's project-scope brand assets join the brand chain separately (ResolveBrandContext).
 */
import type { Project } from "../../domain/entities/Project";
import type { ProjectMoodboard } from "../../domain/entities/ProjectMoodboard";
import type { ProjectMoodboardRepository } from "../../domain/repositories/ProjectMoodboardRepository";
import type { ProjectRepository } from "../../domain/repositories/ProjectRepository";
import { tagLabels } from "../llm/styleContextBuilder";

export interface GuideContext {
    guideProjectId: string;
    guideName: string;
    /** The GUIDELINES block; empty when the guide's moodboard says nothing. */
    block: string;
}

/** The GUIDELINES block of a guide's moodboard; "" when it states nothing. */
export function buildGuidelinesBlock(guideName: string, moodboard: ProjectMoodboard | null): string {
    if (!moodboard) return "";
    const lines: string[] = [];
    const text = (label: string, value: string | undefined) => {
        if (value?.trim()) lines.push(`${label}: ${value.trim()}`);
    };
    text("Brief", moodboard.projectBrief);
    text("Audience", moodboard.targetBusiness);
    text("Style notes", moodboard.styleNotes);
    const tags: Array<[string, string[] | undefined]> = [
        ["Visual style", moodboard.visualTags],
        ["Palette", moodboard.paletteTags],
        ["Typography", moodboard.typographyTags],
        ["Layout", moodboard.layoutTags],
        ["Tone", moodboard.toneTags],
        ["Audience tags", moodboard.audienceTags],
        ["Sector", moodboard.sectorTags],
        ["Era / Movement", moodboard.eraTags],
    ];
    for (const [label, ids] of tags) {
        const rendered = tagLabels(ids);
        if (rendered) lines.push(`${label}: ${rendered}`);
    }
    if (lines.length === 0) return "";
    return [
        `## GUIDELINES (from the guide project "${guideName.replace(/["\n\r]/g, " ").slice(0, 80)}")`,
        "This project was created inside a space whose owner set these guidelines. Follow them in every",
        "brief and every artifact: identity, characters, palette, typography and tone come from here.",
        "Where the request conflicts with them, the guidelines win for identity and style; the request",
        "wins for the content and the mechanics.",
        "",
        ...lines,
    ].join("\n");
}

export class ResolveGuideContext {
    constructor(
        private readonly projects: Pick<ProjectRepository, "findByIdForUser">,
        private readonly moodboards: Pick<ProjectMoodboardRepository, "findByProjectId">,
    ) { }

    /** The guide of `project` (or of the project `projectId`), or null when it has none. */
    async execute(input: { userId: string; projectId?: string; project?: Pick<Project, "id" | "parentProjectId"> | null }): Promise<GuideContext | null> {
        const project = input.project !== undefined
            ? input.project
            : input.projectId ? await this.projects.findByIdForUser(input.projectId, input.userId).catch(() => null) : null;
        if (!project?.parentProjectId) return null;
        // A guide deleted meanwhile is simply gone: the project keeps working without guidelines.
        const guide = await this.projects.findByIdForUser(project.parentProjectId, input.userId).catch(() => null);
        if (!guide) return null;
        const moodboard = await this.moodboards.findByProjectId(guide.id).catch(() => null);
        return { guideProjectId: guide.id, guideName: guide.name, block: buildGuidelinesBlock(guide.name, moodboard) };
    }
}
