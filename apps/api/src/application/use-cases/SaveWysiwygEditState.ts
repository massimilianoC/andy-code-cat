import type { WysiwygEditOp, WysiwygRejectedOp } from "@andy-code-cat/contracts";
import type { WysiwygEditSession } from "../../domain/entities/WysiwygEditSession";
import type { PreviewSnapshotRepository } from "../../domain/repositories/PreviewSnapshotRepository";
import type { WysiwygEditSessionRepository } from "../../domain/repositories/WysiwygEditSessionRepository";
import { applyEditOps, mergeEditOps } from "../artifacts/applyEditOps";

export class SaveWysiwygEditState {
    constructor(
        private readonly repo: WysiwygEditSessionRepository,
        private readonly snapshots: Pick<PreviewSnapshotRepository, "findById">,
    ) { }

    /**
     * Records the session's edits and derives its working copy: the origin version's stored source
     * with every edit applied by `applyEditOps`, recomputed from the origin each time — so the
     * result depends only on (origin, edits), never on what the client holds.
     *
     * An edit the source refuses (the element moved, or its text is not the one the editor saw)
     * is returned in `rejected` and not kept. Null when the session is not an active "ops-v1"
     * session of this project, or its origin is gone.
     */
    async execute(input: {
        sessionId: string;
        projectId: string;
        ops: WysiwygEditOp[];
    }): Promise<{ session: WysiwygEditSession; rejected: WysiwygRejectedOp[] } | null> {
        const session = await this.repo.findById(input.sessionId, input.projectId);
        if (!session || session.status !== "active" || session.engine !== "ops-v1") return null;
        const origin = await this.snapshots.findById(input.projectId, session.originSnapshotId);
        if (!origin) return null;

        const merged = mergeEditOps(session.ops ?? [], input.ops);
        const result = applyEditOps(origin.artifacts.html ?? "", merged);
        const refused = new Set(result.rejected.map((item) => JSON.stringify(item.target)));
        const kept = merged.filter((op) => !refused.has(JSON.stringify(op.target)));

        const saved = await this.repo.saveState(input.sessionId, input.projectId, {
            ops: kept,
            html: result.html,
            css: origin.artifacts.css ?? "",
            js: origin.artifacts.js ?? "",
        });
        return saved ? { session: saved, rejected: result.rejected } : null;
    }
}
