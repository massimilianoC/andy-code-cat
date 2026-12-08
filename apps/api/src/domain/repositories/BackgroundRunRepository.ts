import type { LlmChatPreviewResult } from "@andy-code-cat/contracts";
import type {
    BackgroundRun,
    BackgroundRunKind,
    BackgroundRunError,
    BackgroundRunInput,
    BackgroundRunOrigin,
    BackgroundRunOutputs,
    BackgroundRunStatus,
    BackgroundRunTransitionPhase,
} from "../entities/BackgroundRun";

export interface RecordBackgroundRunTransition {
    /** The status the run moves to (or stays in, for "started" / "deferred"). */
    status: BackgroundRunStatus;
    /** What happened, recorded in the transition log. */
    phase: BackgroundRunTransitionPhase;
    /** The status the log entry names, when it differs from the new status (a step completing). */
    loggedAs?: BackgroundRunStatus;
    /** The status the run must currently be in — the write is refused otherwise. */
    expectedStatus: BackgroundRunStatus;
    /** The run's kind: which steps exist, so which moves are legal. */
    kind?: BackgroundRunKind;
    /** Merged into `outputs` (shallow, per step key). */
    outputs?: Partial<BackgroundRunOutputs>;
    costEur?: number;
    error?: BackgroundRunError;
    detail?: string;
}

/**
 * Every method that changes a claimed run takes the worker id and only writes while that worker
 * still holds the lease: a worker whose lease expired (and whose run another worker picked up)
 * can no longer move it. Reads for users are always scoped by `userId` — an id alone finds nothing.
 */
export interface BackgroundRunRepository {
    create(input: { userId: string; projectId: string; kind: BackgroundRunKind; input: BackgroundRunInput; origin?: BackgroundRunOrigin }): Promise<BackgroundRun>;
    /** Runs a kiosk started for one account of an owner (the editor's own progress view), newest first. */
    listByKioskAuthor(ownerUserId: string, editorUserId: string, since: Date, limit: number): Promise<BackgroundRun[]>;
    findByIdForUser(id: string, userId: string): Promise<BackgroundRun | null>;
    listForUser(userId: string, limit: number): Promise<BackgroundRun[]>;
    /** New-project (vibe) runs of the user that are not terminal; workspace turns are not counted. */
    countActiveForUser(userId: string): Promise<number>;
    /** The workspace turn not yet terminal on one conversation, if any (one at a time per conversation). */
    findActiveTurn(userId: string, projectId: string, conversationId: string): Promise<BackgroundRun | null>;
    /** Runs currently held by a live lease, whole installation. */
    countLeased(now: Date): Promise<number>;
    deleteById(id: string, userId: string): Promise<boolean>;

    /**
     * Atomically takes the next claimable run (not terminal, no live lease, not deferred): workspace
     * turns first — someone is waiting for them in the page — then the oldest.
     */
    claimNext(input: { workerId: string; leaseMs: number; now: Date }): Promise<BackgroundRun | null>;
    /** Extends the lease; null when the worker no longer holds it. */
    renewLease(id: string, workerId: string, leaseMs: number, now: Date): Promise<BackgroundRun | null>;
    /** Gives the run back to the queue, optionally not before `notBefore`. */
    releaseLease(id: string, workerId: string, notBefore?: Date, detail?: string): Promise<boolean>;
    /** Appends a transition and applies it; null when the lease is lost or the status moved. */
    recordTransition(id: string, workerId: string, transition: RecordBackgroundRunTransition): Promise<BackgroundRun | null>;

    /** Stores the live progress of the step in flight; false when the lease is lost. */
    recordProgress(id: string, workerId: string, progress: { generatedChars: number; previewText?: string }, now: Date): Promise<boolean>;

    /**
     * The owner asks to stop. A queued run nobody holds is cancelled at once; a run in progress
     * is flagged and the worker stops it at its next heartbeat or step boundary.
     */
    requestCancel(id: string, userId: string, now: Date): Promise<BackgroundRun | null>;

    /**
     * Keeps the result of a workspace turn for the workspace to apply (24 h); false when the lease
     * is lost. Removed with the run's project or account.
     */
    saveTurnResult(id: string, workerId: string, result: LlmChatPreviewResult): Promise<boolean>;
    /** The kept result of one of the user's turns; null when absent or expired. */
    findTurnResult(id: string, userId: string): Promise<LlmChatPreviewResult | null>;
    /** Remove every run of a project, whatever its status (project deletion). */
    deleteByProject(projectId: string, userId: string): Promise<number>;
    /** Remove every run of an account (account deletion). */
    deleteByUser(userId: string): Promise<number>;
}
