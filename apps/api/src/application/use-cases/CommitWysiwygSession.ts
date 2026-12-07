import type { WysiwygEditSession } from "../../domain/entities/WysiwygEditSession";
import type { WysiwygEditSessionRepository } from "../../domain/repositories/WysiwygEditSessionRepository";
import { HttpError } from "../../presentation/http/errors/httpError";
import type { CommitArtifactVersion, RuntimePreviewSnapshot } from "./CommitArtifactVersion";

export class CommitWysiwygSession {
    constructor(
        private readonly wysiwygRepo: WysiwygEditSessionRepository,
        private readonly commitArtifactVersion: Pick<CommitArtifactVersion, "execute">,
    ) { }

    /**
     * Commits the session's working copy as a new version, through the one version pipeline every
     * other edit takes (AL-047): `CommitArtifactVersion` — ingestion, repair, stable ids, form
     * activation, scan, thumbnail. It used to call `CreatePreviewSnapshot` directly and skip all of
     * that, which is how a serialised preview was stored as a version (2026-12-07).
     *
     * When the edit changed nothing, the origin comes back with `created: false` (AL-045).
     */
    async execute(input: {
        sessionId: string;
        projectId: string;
        userId: string;
        description?: string;
        baseContentHash?: string;
    }): Promise<{ session: WysiwygEditSession; snapshot: RuntimePreviewSnapshot; created: boolean } | null> {
        const session = await this.wysiwygRepo.findById(input.sessionId, input.projectId);
        if (!session || session.status !== "active") return null;
        if (session.engine !== "ops-v1") {
            throw new HttpError("Edit session predates the source-based editor", {
                statusCode: 409,
                code: "WYSIWYG_SESSION_OUTDATED",
                userMessage: "Questa sessione di modifica è di una versione precedente dell'editor. Riapri la modifica visuale.",
            });
        }

        const { snapshot, created } = await this.commitArtifactVersion.execute({
            projectId: session.projectId,
            userId: input.userId,
            request: {
                conversationId: session.conversationId,
                parentSnapshotId: session.originSnapshotId,
                baseContentHash: input.baseContentHash,
                artifacts: {
                    html: session.currentHtml,
                    css: session.currentCss,
                    js: session.currentJs,
                },
                metadata: {
                    finishReason: "wysiwyg-edit-light",
                    wysiwygSessionId: session.id,
                    wysiwygDescription: input.description,
                },
                activate: true,
            },
        });

        const committed = await this.wysiwygRepo.commit(
            session.id,
            session.projectId,
            snapshot.id
        );

        return { session: committed ?? session, snapshot, created };
    }
}
