import { z } from "zod";
import { llmChatPreviewSchema } from "./llm";
import type { WebReferenceOutcomeDto } from "./webReference";

/**
 * Background runs — the Vibe flow carried by the server, detached from the browser
 * (docs/specs/BACKGROUND_RUNS.md). One run = one project, worked through these steps in order.
 */
export const BACKGROUND_RUN_STEPS = [
    /** The links of the prompt, read as style references first (STYLE_FROM_URL.md §8); instant without links. */
    "reading_links",
    "classifying",
    "briefing",
    "launching",
    "generating",
    "snapshotting",
    "publishing",
] as const;

/**
 * What a run carries out. `vibe`: a new project from a home prompt, every step above. `turn`: one
 * chat turn of the workspace, on a project and conversation that already exist — the same
 * generation, detached from the page so the user can leave it (BACKGROUND_RUNS.md §8).
 */
export const BACKGROUND_RUN_KINDS = ["vibe", "turn"] as const;
export type BackgroundRunKind = (typeof BACKGROUND_RUN_KINDS)[number];

const STEPS_BY_KIND: Record<BackgroundRunKind, readonly BackgroundRunStep[]> = {
    vibe: BACKGROUND_RUN_STEPS,
    turn: ["generating", "snapshotting"],
};

/** The steps a run of `kind` goes through, in order. Runs stored before kinds existed are `vibe`. */
export function backgroundRunStepsOf(kind: BackgroundRunKind | undefined): readonly BackgroundRunStep[] {
    return STEPS_BY_KIND[kind ?? "vibe"];
}

export const BACKGROUND_RUN_TERMINAL_STATUSES = ["done", "failed", "cancelled"] as const;

export const backgroundRunStatusSchema = z.enum([
    "queued",
    ...BACKGROUND_RUN_STEPS,
    ...BACKGROUND_RUN_TERMINAL_STATUSES,
]);

export type BackgroundRunStep = (typeof BACKGROUND_RUN_STEPS)[number];
export type BackgroundRunStatus = z.infer<typeof backgroundRunStatusSchema>;

/** Same ceiling as the Vibe prompt (vibecoreRoutes VIBE_PROMPT_MAX_CHARS). */
export const BACKGROUND_RUN_PROMPT_MAX_CHARS = 12000;

/** Shortest description an auto-mode run accepts (trimmed): the home checks it before sending. */
export const BACKGROUND_RUN_PROMPT_MIN_CHARS = 10;

/** Attachments one auto-mode run carries (the Vibe attachment policy allows at most this). */
export const BACKGROUND_RUN_MAX_ATTACHMENTS = 10;

export const createBackgroundRunSchema = z.object({
    prompt: z.string().trim().min(BACKGROUND_RUN_PROMPT_MIN_CHARS).max(BACKGROUND_RUN_PROMPT_MAX_CHARS),
    /** BCP-47 UI language, as Vibe sends it. */
    uiLanguage: z.string().min(2).max(10).optional(),
    /** Pipeline model override, as Vibe sends it; resolved against the catalog like any other request. */
    provider: z.string().min(1).max(80).optional(),
    model: z.string().min(1).max(200).optional(),
    /** The Vibe generation mode selector, as Vibe sends it to classify and prefill. */
    generationMode: z.enum(["auto", "website", "data_dashboard"]).optional(),
    /**
     * Auto-mode with attachments: the project the home created and uploaded the files to (owned
     * by the caller). Without it the run creates its own project, as before.
     */
    projectId: z.string().trim().min(1).max(64).optional(),
    /** The uploaded attachments, in that project: the run waits for their analysis before the brief. */
    attachmentAssetIds: z.array(z.string().trim().min(1).max(64)).max(BACKGROUND_RUN_MAX_ATTACHMENTS).optional(),
    /**
     * A preset the run is pinned to (a generator's format wheel, docs/specs/KIOSK_MODE.md §9.2):
     * set on the project at start, and the classification step asks no model. Unknown → 400.
     */
    presetId: z.string().trim().regex(/^[a-z0-9][a-z0-9_-]{0,59}$/).optional(),
    /**
     * The guide project the run's project inherits from (docs/specs/KIOSK_MODE.md §9.1). `null`:
     * none, said explicitly — inside a kiosk the kiosk's guide applies only when this is absent.
     */
    parentProjectId: z.string().trim().regex(/^[a-f0-9]{24}$/).nullable().optional(),
    /**
     * The owner creating inside one of their kiosks (KIOSK_MODE.md §12.7): the run records the
     * kiosk as its origin (its costs carry the kiosk's id) and the item joins a hand-picked shelf.
     */
    kioskId: z.string().trim().regex(/^[a-f0-9]{24}$/).optional(),
}).strict().refine((input) => !input.attachmentAssetIds?.length || Boolean(input.projectId), {
    message: "attachmentAssetIds need the projectId they were uploaded to",
    path: ["attachmentAssetIds"],
});

export type CreateBackgroundRunInput = z.infer<typeof createBackgroundRunSchema>;

/**
 * A workspace chat turn carried by the worker: the generation request exactly as the workspace
 * sends it to chat-preview (validated by the same schema), on the conversation it names. The
 * workspace has already stored the user message; the idempotency key is the run's own.
 */
export const createWorkspaceTurnRunSchema = z.object({
    request: llmChatPreviewSchema
        .omit({ idempotencyKey: true, resumedFromPromptExecutionId: true })
        .extend({ conversationId: z.string().min(1).max(120) })
        .strict(),
    userMessageId: z.string().min(1).max(120),
}).strict();

/** What a client sends (defaults not applied yet). */
export type CreateWorkspaceTurnRunInput = z.input<typeof createWorkspaceTurnRunSchema>;
/** The turn as validated and stored on the run. */
export type WorkspaceTurnRun = z.infer<typeof createWorkspaceTurnRunSchema>;

/** Characters of the streamed answer the worker keeps for the workspace to show while it waits. */
export const BACKGROUND_RUN_PREVIEW_TEXT_MAX_CHARS = 1200;

export interface BackgroundRunTransitionDto {
    status: BackgroundRunStatus;
    phase: "started" | "completed" | "failed" | "cancelled" | "deferred";
    at: string;
    detail?: string;
}

/** Where a step's expected duration comes from (BACKGROUND_RUNS.md §3.5). */
export type BackgroundRunEstimateBasis = "runs" | "journal" | "default";

/**
 * Expected duration of each step, from what the platform measured: completed background runs
 * first, the prompt-execution journal of every Andy project next, a fixed default when neither
 * has enough samples. Medians, not means — one stuck call must not move every estimate.
 */
export interface BackgroundRunEstimateDto {
    steps: Record<BackgroundRunStep, { expectedMs: number; basis: BackgroundRunEstimateBasis; samples: number }>;
    totalMs: number;
    /** Median completion tokens of a first generation — the scale of the live generation bar. */
    generationExpectedTokens: number;
}

/**
 * Why a finished Vibe run left its site unpublished although the generation succeeded: the version
 * reads data collections the owner has not approved (`DATA_COLLECTIONS_NOT_APPROVED`), or would
 * retype a stored field (`DATA_SCHEMA_CONFLICT`). Nothing was published or imported; the owner acts
 * in the Workspace (D3b, PROJECT_DATA_STORE.md §9.2).
 */
export const BACKGROUND_RUN_PUBLISH_HELD_CODES = ["DATA_COLLECTIONS_NOT_APPROVED", "DATA_SCHEMA_CONFLICT"] as const;
export type BackgroundRunPublishHeldCode = (typeof BACKGROUND_RUN_PUBLISH_HELD_CODES)[number];

export interface BackgroundRunPublishHeldDto {
    code: BackgroundRunPublishHeldCode;
    snapshotId: string;
    /** Ids of the collections concerned. */
    collections: string[];
}

/** Query parameter of the Workspace deep link that opens the data approval of a version. */
export const WORKSPACE_APPROVE_DATA_PARAM = "approveData";

/** The Workspace deep link of a project; with a held publish for approval, it opens the approval dialog. */
export function backgroundRunWorkspacePath(projectId: string, conversationId: string | undefined, held?: BackgroundRunPublishHeldDto): string {
    const params: string[] = [];
    if (conversationId) params.push(`conv=${encodeURIComponent(conversationId)}`);
    if (held?.code === "DATA_COLLECTIONS_NOT_APPROVED") params.push(`${WORKSPACE_APPROVE_DATA_PARAM}=${encodeURIComponent(held.snapshotId)}`);
    return `/workspace/${projectId}${params.length ? `?${params.join("&")}` : ""}`;
}

export interface BackgroundRunDto {
    id: string;
    /** Queued while no worker is running: it will not start until one is (shown to the person). */
    waitingForWorker?: boolean;
    kind: BackgroundRunKind;
    /**
     * The kiosk the run was started for (the owner's run inside a kiosk, a guest's run, the Arcade's
     * own runs since 2026.12.10): how a kiosk's screens recognise their runs (KIOSK_MODE.md §11).
     */
    kioskId?: string;
    projectId: string;
    /** The project's name as it is now (it is renamed from the brief during the run). */
    projectName?: string;
    status: BackgroundRunStatus;
    prompt: string;
    /** The conversation the run generated into — the workspace deep link opens it. */
    conversationId?: string;
    estimate: BackgroundRunEstimateDto;
    /** Live output of the step in flight: the generation's streamed size and its latest text. */
    progress?: { generatedChars: number; previewText?: string; updatedAt: string };
    createdAt: string;
    updatedAt: string;
    startedAt?: string;
    finishedAt?: string;
    costEur: number;
    cancelRequested: boolean;
    transitions: BackgroundRunTransitionDto[];
    /** Present once the site is live. */
    site?: {
        publishId: string;
        publicUrl: string;
        /** A free, valid slug the user may adopt with one click (nothing is reserved). */
        proposedSlug?: string;
    };
    /** Done without a site: the publish waits for the owner (data approval). Never an error. */
    publishHeld?: BackgroundRunPublishHeldDto;
    /** The prompt's links as the reading step left them (a link that cannot be read never fails the run). */
    webReferences?: WebReferenceOutcomeDto[];
    /** `details`: structured facts of a refusal the client acts on (e.g. ARTIFACT_CONTEXT_TOO_LARGE). */
    error?: { code: string; message: string; step?: BackgroundRunStatus; details?: Record<string, unknown> };
}

/**
 * Marker in `error.details` of a workspace turn whose generated version was refused when it was
 * committed (invalid JavaScript, sandbox, stale base…). The answer is saved in the conversation and
 * the turn's result is kept, so the workspace applies it as it applies any turn and shows the
 * refusal; `error.message` is the refusal as the user reads it.
 */
export const BACKGROUND_TURN_VERSION_REFUSED_DETAIL = "versionRefused";

export function isBackgroundTurnVersionRefused(error: { details?: Record<string, unknown> } | undefined | null): boolean {
    return error?.details?.[BACKGROUND_TURN_VERSION_REFUSED_DETAIL] === true;
}

export const BACKGROUND_RUN_STEP_COUNT = BACKGROUND_RUN_STEPS.length;

/** Steps of a run of this kind, for counters like "step 1/2". */
export function backgroundRunStepCount(kind: BackgroundRunKind | undefined): number {
    return backgroundRunStepsOf(kind).length;
}

export interface BackgroundRunProgress {
    /** 0–100. Reaches 100 only when the run is done. */
    percent: number;
    /** The step in flight (or the last one reached, once terminal). */
    step: BackgroundRunStep | null;
    /** 1-based position of `step`. */
    stepNumber: number;
    /** Expected time still to go, ms; null once terminal. */
    remainingMs: number | null;
}

/** Characters of streamed answer per completion token, for the live generation bar. */
const CHARS_PER_TOKEN = 3.5;
/** A step in flight never shows as complete before it actually completes. */
const IN_STEP_CAP = 0.95;

/**
 * How far a run is, from its transitions and the per-step estimate. Each completed step counts
 * its expected duration in full; the step in flight counts the time spent in it (or, while
 * generating, the share of the expected output already streamed), capped below completion.
 * Pure — the web computes it on every tick, the API never stores it.
 */
export function computeBackgroundRunProgress(
    run: Pick<BackgroundRunDto, "status" | "transitions" | "estimate" | "progress"> & { kind?: BackgroundRunKind },
    now: number,
): BackgroundRunProgress {
    const steps = backgroundRunStepsOf(run.kind);
    const total = Math.max(1, steps.reduce((sum, step) => sum + run.estimate.steps[step].expectedMs, 0));
    const lastReached = [...run.transitions].reverse()
        .find((transition) => (steps as readonly string[]).includes(transition.status))?.status as BackgroundRunStep | undefined;

    if (run.status === "done") {
        return { percent: 100, step: steps[steps.length - 1]!, stepNumber: steps.length, remainingMs: null };
    }
    if (run.status === "failed" || run.status === "cancelled") {
        const step = lastReached ?? null;
        const index = step ? steps.indexOf(step) : 0;
        const done = steps.slice(0, index).reduce((sum, s) => sum + run.estimate.steps[s].expectedMs, 0);
        return { percent: Math.round((done / total) * 100), step, stepNumber: index + 1, remainingMs: null };
    }

    const step: BackgroundRunStep = run.status === "queued" ? steps[0]! : run.status as BackgroundRunStep;
    const index = steps.indexOf(step);
    const completedMs = steps.slice(0, index).reduce((sum, s) => sum + run.estimate.steps[s].expectedMs, 0);
    const expected = run.estimate.steps[step].expectedMs;

    let fraction = 0;
    const started = [...run.transitions].reverse()
        .find((transition) => transition.status === step && transition.phase === "started");
    if (run.status !== "queued" && started) {
        fraction = (now - new Date(started.at).getTime()) / Math.max(1, expected);
        if (step === "generating" && run.progress && run.estimate.generationExpectedTokens > 0) {
            const byOutput = run.progress.generatedChars / (run.estimate.generationExpectedTokens * CHARS_PER_TOKEN);
            fraction = Math.max(fraction * 0.5, byOutput);
        }
    }
    fraction = Math.min(IN_STEP_CAP, Math.max(0, fraction));
    const doneMs = completedMs + expected * fraction;
    return {
        percent: Math.min(99, Math.round((doneMs / total) * 100)),
        step,
        stepNumber: index + 1,
        remainingMs: Math.max(0, Math.round(total - doneMs)),
    };
}
