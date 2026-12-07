import type { WysiwygEditOp } from "@andy-code-cat/contracts";
import type { WysiwygEditSession } from "../entities/WysiwygEditSession";

export interface WysiwygEditSessionRepository {
    create(input: {
        projectId: string;
        userId: string;
        conversationId: string;
        originSnapshotId: string;
        currentHtml: string;
        currentCss: string;
        currentJs: string;
    }): Promise<WysiwygEditSession>;
    // Sessions are created with engine "ops-v1" and no edits.

    /** Return an existing active "ops-v1" session for the same project/conversation/snapshot, if any. */
    findActive(
        projectId: string,
        conversationId: string,
        originSnapshotId: string
    ): Promise<WysiwygEditSession | null>;

    /** Fetch a session by id, scoped to the project (sandbox). */
    findById(sessionId: string, projectId: string): Promise<WysiwygEditSession | null>;

    /**
     * Persist the session's edits and the working copy derived from them.
     * Increments operationCount.
     * Returns null if sessionId not found or already committed.
     */
    saveState(
        sessionId: string,
        projectId: string,
        state: { ops: WysiwygEditOp[]; html: string; css: string; js: string },
    ): Promise<WysiwygEditSession | null>;

    /**
     * Mark the session as committed and record the resulting snapshot id.
     * Returns null if not found.
     */
    commit(
        sessionId: string,
        projectId: string,
        committedSnapshotId: string
    ): Promise<WysiwygEditSession | null>;

    /** Delete-project cascade — removes every edit session for a project. Returns the number removed. */
    deleteByProject(projectId: string): Promise<number>;
}
