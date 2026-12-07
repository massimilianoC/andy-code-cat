import type { WysiwygEditSession } from "../../domain/entities/WysiwygEditSession";
import type { PreviewSnapshotRepository } from "../../domain/repositories/PreviewSnapshotRepository";
import type { WysiwygEditSessionRepository } from "../../domain/repositories/WysiwygEditSessionRepository";

export class CreateWysiwygEditSession {
    constructor(
        private readonly repo: WysiwygEditSessionRepository,
        private readonly snapshots: Pick<PreviewSnapshotRepository, "findById">,
    ) { }

    /**
     * Returns an existing active session for the same origin snapshot if one
     * already exists (idempotent), otherwise creates a new one.
     *
     * The working copy starts as the origin version's STORED source, read here: never what the
     * client shows, which is the delivered page (WYSIWYG_EDIT_MODE_SPEC.md, "Edits are operations").
     * Null when the origin version does not exist in this project.
     */
    async execute(input: {
        projectId: string;
        userId: string;
        conversationId: string;
        originSnapshotId: string;
    }): Promise<{ session: WysiwygEditSession; resumed: boolean } | null> {
        const existing = await this.repo.findActive(
            input.projectId,
            input.conversationId,
            input.originSnapshotId
        );
        if (existing) {
            return { session: existing, resumed: true };
        }
        const origin = await this.snapshots.findById(input.projectId, input.originSnapshotId);
        if (!origin) return null;
        const session = await this.repo.create({
            ...input,
            currentHtml: origin.artifacts.html ?? "",
            currentCss: origin.artifacts.css ?? "",
            currentJs: origin.artifacts.js ?? "",
        });
        return { session, resumed: false };
    }
}
