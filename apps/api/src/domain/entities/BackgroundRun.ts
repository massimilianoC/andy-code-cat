/**
 * BackgroundRun — one Vibe flow carried by the server for one user, in one project
 * (docs/specs/BACKGROUND_RUNS.md §3.2).
 *
 *   queued ─▶ reading_links ─▶ classifying ─▶ briefing ─▶ launching ─▶ generating ─▶ snapshotting ─▶ publishing ─▶ done
 *      └───────────────┴────────────────┴──────────────┴────────────┴─────────────┴──────────────┴──────────────┴─▶ failed | cancelled
 *
 * `status` always names the step that has NOT completed yet. Completing a step and entering the
 * next are one write, so a worker that dies at any point leaves a run whose status is exactly the
 * step to (re)start, with every earlier step's output already stored in `outputs`.
 */
import {
    BACKGROUND_RUN_TERMINAL_STATUSES,
    backgroundRunStepsOf,
    type BackgroundRunKind,
    type BackgroundRunPublishHeldDto,
    type BackgroundRunStatus,
    type BackgroundRunStep,
    type WorkspaceTurnRun,
    type LaunchWorkspacePipelineInput,
    type WebReferenceOutcomeDto,
} from "@andy-code-cat/contracts";

export type { BackgroundRunKind, BackgroundRunStatus, BackgroundRunStep };

export type BackgroundRunTransitionPhase = "started" | "completed" | "failed" | "cancelled" | "deferred";

export interface BackgroundRunTransition {
    status: BackgroundRunStatus;
    phase: BackgroundRunTransitionPhase;
    at: Date;
    workerId?: string;
    detail?: string;
}

/** What each completed step left behind — the resume point of a restarted worker. */
export interface BackgroundRunOutputs {
    /** The prompt's links, read first (STYLE_FROM_URL.md §8); the readings live on the url_reference assets. */
    webReferences?: {
        references: WebReferenceOutcomeDto[];
        ignoredUrls: string[];
    };
    classification?: {
        templateId: string | null;
        formatHint: string | null;
        confidence: number;
        skipped: boolean;
        resolvedMode?: "website" | "data_dashboard";
        workSessionId?: string;
    };
    brief?: {
        /** The intake that was auto-approved, exactly as the launch received it. */
        intake: LaunchWorkspacePipelineInput;
        warnings?: string[];
    };
    launch?: {
        pipelineRunId: string;
        conversationId: string;
    };
    generation?: {
        promptExecutionId: string;
        userMessageId: string;
        assistantMessageId?: string;
        snapshotId?: string;
    };
    snapshot?: {
        snapshotId: string;
    };
    publish?: {
        deploymentId: string;
        publishId: string;
        publicUrl: string;
        proposedSlug?: string;
    };
    /**
     * The publishing step ended without publishing because the site's data waits for the owner
     * (D3b): the run is done, the generation is kept, nothing was published or imported.
     */
    publishHeld?: BackgroundRunPublishHeldDto;
}

/** Live output of the step in flight, written by the worker while it streams (not a transition). */
export interface BackgroundRunLiveProgress {
    /** Characters streamed so far by the generation (answer and reasoning). */
    generatedChars: number;
    /** The latest characters of the streamed text, for the workspace to show while it waits. */
    previewText?: string;
    updatedAt: Date;
}

export interface BackgroundRunLease {
    workerId: string;
    expiresAt: Date;
    heartbeatAt: Date;
}

export interface BackgroundRunInput {
    /** What the user wrote (a turn: its message), shown with the run. */
    prompt: string;
    uiLanguage?: string;
    provider?: string;
    model?: string;
    generationMode?: "auto" | "website" | "data_dashboard";
    /** A `vibe` run started with files: the assets uploaded to its project, awaited before the brief. */
    attachmentAssetIds?: string[];
    /** A `vibe` run pinned to a preset (a generator's format wheel): no classification call. */
    presetId?: string;
    /**
     * `false`: the publishing step publishes nothing and the run ends done with its version only. Set
     * by the server alone (never from a request body): a kiosk guest's creation that waits for the
     * owner's approval is published by the approval (KIOSK_MODE.md §12.8).
     */
    publish?: false;
    /** A `turn` run: the workspace's generation request and the user message it answers. */
    turn?: WorkspaceTurnRun;
    /** A `turn` run: the work session the workspace was in (resolved like chat-preview resolves it). */
    workSessionId?: string;
}

export interface BackgroundRunError {
    code: string;
    message: string;
    step?: BackgroundRunStatus;
    /**
     * Structured facts of a refusal the client acts on (e.g. ARTIFACT_CONTEXT_TOO_LARGE carries the
     * tokens needed and available, to offer a model that fits). Small plain objects only.
     */
    details?: Record<string, unknown>;
}

/**
 * Where a run was started from, when it ran for a kiosk: a kiosk run is the owner's run
 * (`userId` = owner, one ledger) with the kiosk recorded here, so its costs carry the kiosk and the
 * run's author stays knowable (docs/specs/KIOSK_MODE.md §5, §12.6).
 */
export interface BackgroundRunOrigin {
    kioskId: string;
    /** The signed-in account that asked for the run: the owner creating in their own kiosk (or, on
     *  runs stored before 2026-12-09, an editor). Absent for a guest. */
    editorUserId?: string;
    /** Started by an anonymous guest of the kiosk (access "guests"), within the kiosk's caps. */
    guest?: true;
    /** The guest's network as an opaque salted hash (never the IP): its rows count toward the per-IP cap (C2 §10.8). */
    guestIpKey?: string;
}

export interface BackgroundRun {
    id: string;
    /** Absent on runs stored before kinds existed: those are `vibe`. */
    kind?: BackgroundRunKind;
    /** Absent for runs the owner started in person. */
    origin?: BackgroundRunOrigin;
    userId: string;
    projectId: string;
    status: BackgroundRunStatus;
    input: BackgroundRunInput;
    outputs: BackgroundRunOutputs;
    transitions: BackgroundRunTransition[];
    lease: BackgroundRunLease | null;
    /** Number of times a worker claimed the run. */
    attempts: number;
    cancelRequested: boolean;
    /** Not claimable before this instant (a deferred step waiting on something in flight). */
    notBefore?: Date;
    progress?: BackgroundRunLiveProgress;
    /** Cost recorded so far, EUR, from the journal rows of this run's project. */
    costEur: number;
    error?: BackgroundRunError;
    createdAt: Date;
    updatedAt: Date;
    startedAt?: Date;
    finishedAt?: Date;
}

const TERMINAL = new Set<BackgroundRunStatus>(BACKGROUND_RUN_TERMINAL_STATUSES);

export function isTerminalStatus(status: BackgroundRunStatus): boolean {
    return TERMINAL.has(status);
}

/** The step a run of `kind` in `status` executes next (queued → its first step), or null when terminal. */
export function stepToRun(status: BackgroundRunStatus, kind?: BackgroundRunKind): BackgroundRunStep | null {
    const steps = backgroundRunStepsOf(kind);
    if (status === "queued") return steps[0]!;
    if (isTerminalStatus(status)) return null;
    // A status that is not a step of this kind is a defect, never a step to run.
    return steps.includes(status as BackgroundRunStep) ? status as BackgroundRunStep : null;
}

/** The status a run of `kind` enters when `step` completes. */
export function statusAfter(step: BackgroundRunStep, kind?: BackgroundRunKind): BackgroundRunStatus {
    const steps = backgroundRunStepsOf(kind);
    const index = steps.indexOf(step);
    if (index < 0) throw new Error(`${step} is not a step of a ${kind ?? "vibe"} run`);
    return index === steps.length - 1 ? "done" : steps[index + 1]!;
}

/** Legal edges of the state machine. Anything else is a defect and is refused by the repository. */
export function canTransition(from: BackgroundRunStatus, to: BackgroundRunStatus, kind?: BackgroundRunKind): boolean {
    if (isTerminalStatus(from)) return false;
    if (to === "failed" || to === "cancelled") return true;
    const step = stepToRun(from, kind);
    if (!step) return false;
    // entering the current step (queued → its first step) or completing it (step → next)
    return to === step || to === statusAfter(step, kind);
}

/**
 * Why publishing was held, unless a later attempt of the same run published after all (a resumed
 * run keeps the outputs of its earlier attempt; only the publish output proves the site is live).
 */
export function pendingPublishHold(outputs: Pick<BackgroundRunOutputs, "publish" | "publishHeld">): BackgroundRunPublishHeldDto | undefined {
    return outputs.publish ? undefined : outputs.publishHeld;
}
