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
    /** The guide's moodboard as stored (image prompts take its style through withGuideStyle). */
    moodboard: ProjectMoodboard | null;
}

/** The GUIDELINES block of a guide's moodboard; "" when it states nothing. */
/** Longest brief and style notes a guide passes on: guidelines, not a second brief. */
const GUIDE_TEXT_MAX_CHARS = 1200;

/**
 * Sections of a structured Vibe brief ("# PROJECT BRIEF", buildCanonicalGenerationBrief) that state
 * identity and style. The rest (request, goal, structure, content, functions, CTA, contacts) is the
 * guide's own site: a project inheriting it would get another site's content and mechanics.
 */
const IDENTITY_SECTIONS = new Set(["AUDIENCE", "VISUAL_DIRECTION", "STYLE", "MUST_AVOID"]);

/** The identity and style part of a guide's brief; a plain brief is kept as written. */
export function guideBriefText(brief: string | undefined): string {
    const text = brief?.trim() ?? "";
    if (!/^# PROJECT BRIEF/m.test(text)) return clip(text);
    const brand = /\*\*Brand:\*\*\s*(.+)/.exec(text)?.[1]?.trim();
    const kept: string[] = brand ? [`Brand: ${brand}`] : [];
    for (const section of text.split(/^## /m).slice(1)) {
        const key = /^\[([A-Z_]+)\]/.exec(section)?.[1];
        if (!key || !IDENTITY_SECTIONS.has(key)) continue;
        const body = section.replace(/^.*\n/, "").split("\n")
            .filter((line) => !/primary cta/i.test(line))
            .join("\n").trim();
        if (body) kept.push(body);
    }
    return clip(kept.join("\n"));
}

/** Style notes without the call to action a Vibe brief folds into them ("CTA: …"). */
function guideStyleNotes(notes: string | undefined): string {
    return clip((notes ?? "").split(/\n|\s+[—|]\s+/).filter((part) => !/^\s*CTA\s*:/i.test(part)).join("\n"));
}

function clip(text: string): string {
    const trimmed = text.trim();
    return trimmed.length > GUIDE_TEXT_MAX_CHARS ? `${trimmed.slice(0, GUIDE_TEXT_MAX_CHARS).trimEnd()}…` : trimmed;
}

export function buildGuidelinesBlock(guideName: string, moodboard: ProjectMoodboard | null): string {
    if (!moodboard) return "";
    const lines: string[] = [];
    const text = (label: string, value: string | undefined) => {
        if (value?.trim()) lines.push(`${label}: ${value.trim()}`);
    };
    text("Brief", guideBriefText(moodboard.projectBrief));
    text("Audience", clip(moodboard.targetBusiness ?? ""));
    text("Style notes", guideStyleNotes(moodboard.styleNotes));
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

/**
 * The moodboard image prompts read (buildImagePromptContextPacket): the project's own, with the style
 * fields it leaves empty taken from its guide. Never the guide's brief: that is content.
 */
export function withGuideStyle(project: ProjectMoodboard | null, guide: ProjectMoodboard | null): ProjectMoodboard | null {
    if (!guide) return project;
    const tags = (own: string[] | undefined, inherited: string[] | undefined) => (own?.length ? own : inherited);
    const base: ProjectMoodboard = project ?? { ...guide, id: "", projectId: "", projectBrief: undefined, targetBusiness: undefined, featureTags: undefined, referenceTags: undefined };
    return {
        ...base,
        visualTags: tags(project?.visualTags, guide.visualTags),
        paletteTags: tags(project?.paletteTags, guide.paletteTags),
        typographyTags: tags(project?.typographyTags, guide.typographyTags),
        toneTags: tags(project?.toneTags, guide.toneTags),
        eraTags: tags(project?.eraTags, guide.eraTags),
        styleNotes: project?.styleNotes?.trim() ? project.styleNotes : guideStyleNotes(guide.styleNotes) || undefined,
    };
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
        return { guideProjectId: guide.id, guideName: guide.name, block: buildGuidelinesBlock(guide.name, moodboard), moodboard };
    }
}
