import { randomUUID } from "crypto";
import type { GuidedLaunchInput } from "@andy-code-cat/contracts";
import type { ProjectMoodboardRepository } from "../../domain/repositories/ProjectMoodboardRepository";
import type { ConversationRepository } from "../../domain/repositories/ConversationRepository";
import { PrepareGenerationWorkspace } from "./PrepareGenerationWorkspace";
import type { GenerationWorkspace } from "../../domain/entities/GenerationWorkspace";
import { buildCanonicalGenerationBrief } from "../prompting/buildCanonicalGenerationBrief";

/**
 * Thin string accessor kept for existing callers/tests that only need the brief text.
 * The actual brief-building logic lives in `buildCanonicalGenerationBrief` (I9 of the SSOT
 * program) — see that module's doc comment for why this used to be duplicated client-side.
 */
export function buildNormalizedBrief(input: GuidedLaunchInput): string {
    return buildCanonicalGenerationBrief(input).content;
}

function buildStyleNotes(input: GuidedLaunchInput): string | undefined {
    const parts = [
        input.tone ? `Tone: ${input.tone}` : undefined,
        input.primaryCta ? `CTA: ${input.primaryCta}` : undefined,
        input.styleHint ? `Style: ${input.styleHint}` : undefined,
    ].filter(Boolean);

    return parts.length > 0 ? parts.join(" • ") : undefined;
}

export class LaunchGuidedProject {
    constructor(
        private readonly moodboardRepository: ProjectMoodboardRepository,
        private readonly conversationRepository: ConversationRepository,
        private readonly prepareGenerationWorkspace: PrepareGenerationWorkspace,
    ) { }

    async execute(input: {
        userId: string;
        projectId: string;
        intake: GuidedLaunchInput;
        /**
         * The brief this launch certifies, when the caller already built it (the edited one, from
         * `briefOverride`). The moodboard then holds the same text the run certifies (B5 audit D2);
         * without it the brief is derived from the intake.
         */
        brief?: string;
    }): Promise<{
        conversationId: string;
        jobId: string;
        normalizedBrief: string;
        suggestedNextActions: string[];
        workspace: GenerationWorkspace;
    }> {
        const normalizedBrief = input.brief ?? buildNormalizedBrief(input.intake);
        const styleNotes = buildStyleNotes(input.intake);

        await this.moodboardRepository.upsert(input.projectId, input.userId, {
            inheritFromUser: true,
            projectBrief: normalizedBrief,
            targetBusiness: `${input.intake.businessName} — ${input.intake.audience}`,
            ...(styleNotes ? { styleNotes } : {}),
        });

        // The conversation starts EMPTY on purpose. The brief reaches the model as the first
        // user message sent by the workspace, from `PipelineRun.canonicalBrief` — the copy whose
        // contentHash the run certifies. Seeding the same text here as well put the identical
        // 2 591-character brief in the conversation twice: once written by the launch, once by
        // the send. The user saw their brief duplicated before the assistant's reply.
        //
        // It was invisible before the strict cutover only because the legacy path sent an
        // *optimized* rewrite as the second message, so the two looked like different steps.
        const conversation = await this.conversationRepository.create({
            projectId: input.projectId,
            userId: input.userId,
            title: `Guided Mode · ${input.intake.businessName}`,
        });

        const jobId = randomUUID();
        const workspace = await this.prepareGenerationWorkspace.execute({
            userId: input.userId,
            projectId: input.projectId,
            jobId,
            conversationId: conversation.id,
        });

        return {
            conversationId: conversation.id,
            jobId,
            normalizedBrief,
            suggestedNextActions: [
                "Review the generated brief in Guided Mode if you want deeper control.",
                "Start the next automated generation stage from the prepared workspace.",
                "Add visual assets or a logo to improve the first output.",
            ],
            workspace,
        };
    }
}
