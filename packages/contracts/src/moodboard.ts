import { z } from "zod";
import { CANONICAL_BRIEF_MAX_CHARS } from "./pipelineRun";

/**
 * The guided and Vibe launch writes `businessName — audience` here (at most 120 + 3 + 1,000
 * characters): the field accepts what the launch writes, or the Hub's save of the whole moodboard
 * is refused (B5 audit D1).
 */
export const MOODBOARD_TARGET_BUSINESS_MAX_CHARS = 1_200;
/** The launch writes `Tone: … • CTA: … • Style: …` here (80 + 120 + 1,000 plus labels: 1,224). */
export const MOODBOARD_STYLE_NOTES_MAX_CHARS = 1_300;

const tagArraySchema = z.array(z.string().min(1).max(80)).max(5);

export const updateProjectMoodboardSchema = z.object({
    inheritFromUser: z.boolean().optional(),

    visualTags: tagArraySchema.optional(),
    paletteTags: tagArraySchema.optional(),
    typographyTags: tagArraySchema.optional(),
    layoutTags: tagArraySchema.optional(),
    toneTags: tagArraySchema.optional(),
    audienceTags: tagArraySchema.optional(),
    featureTags: tagArraySchema.optional(),
    sectorTags: tagArraySchema.optional(),
    referenceTags: tagArraySchema.optional(),
    eraTags: tagArraySchema.optional(),

    /** Holds the launch's canonical brief, so it shares the brief's bound. */
    projectBrief: z.string().max(CANONICAL_BRIEF_MAX_CHARS).optional(),
    targetBusiness: z.string().max(MOODBOARD_TARGET_BUSINESS_MAX_CHARS).optional(),
    styleNotes: z.string().max(MOODBOARD_STYLE_NOTES_MAX_CHARS).optional(),
});

export type UpdateProjectMoodboardInput = z.infer<typeof updateProjectMoodboardSchema>;

export interface ProjectMoodboardDto {
    id: string;
    projectId: string;
    userId: string;
    inheritFromUser: boolean;

    visualTags: string[];
    paletteTags: string[];
    typographyTags: string[];
    layoutTags: string[];
    toneTags: string[];
    audienceTags: string[];
    featureTags: string[];
    sectorTags: string[];
    referenceTags: string[];
    eraTags: string[];

    projectBrief?: string;
    targetBusiness?: string;
    styleNotes?: string;

    updatedAt: string;
    createdAt: string;
}
