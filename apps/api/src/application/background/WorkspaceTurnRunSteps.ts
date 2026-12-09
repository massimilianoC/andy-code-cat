/**
 * Background steps of a workspace chat turn (BACKGROUND_RUNS.md §8): the generation the workspace
 * used to stream from the page, carried by the worker so the user can leave the page.
 *
 *   generating   → GenerateArtifact with the workspace's own request (same schema, same engine, the
 *                  run's idempotency key); the result is kept for the workspace to apply. A version
 *                  the commit refused (invalid JavaScript, sandbox, stale base…) fails the turn with
 *                  the refusal as the user reads it: the answer stays in the conversation, the
 *                  version does not exist, and saying nothing would leave the user waiting for it
 *   snapshotting → the version the turn committed, verified against preview_snapshots (a turn that
 *                  answered without a site has none, and that is a valid turn)
 *
 * No publish: a turn changes the workspace, never the live site. The workspace already stored the
 * user message; this run answers it.
 */
import {
    BACKGROUND_RUN_PREVIEW_TEXT_MAX_CHARS,
    BACKGROUND_TURN_VERSION_REFUSED_DETAIL,
    type LlmChatPreviewResult,
} from "@andy-code-cat/contracts";
import type { BackgroundRun, BackgroundRunOutputs, BackgroundRunStep } from "../../domain/entities/BackgroundRun";
import type { Project } from "../../domain/entities/Project";
import type { BackgroundRunRepository } from "../../domain/repositories/BackgroundRunRepository";
import type { ConversationRepository } from "../../domain/repositories/ConversationRepository";
import type { PreviewSnapshotRepository } from "../../domain/repositories/PreviewSnapshotRepository";
import type { ProjectRepository } from "../../domain/repositories/ProjectRepository";
import type { PromptExecutionLogRepository } from "../../domain/repositories/PromptExecutionLogRepository";
import type { UserRepository } from "../../domain/repositories/UserRepository";
import { PROMPT_EXECUTION_IDEMPOTENCY_STALE_MS, type GenerateArtifact } from "../use-cases/GenerateArtifact";
import type { AddMessage } from "../use-cases/AddMessage";
import {
    BackgroundRunDeferred,
    BackgroundRunStepError,
    RunInterrupt,
    type BackgroundRunStepContext,
    type BackgroundRunSteps,
    type RunCostLedger,
} from "./BackgroundRunEngine";

const PROGRESS_WRITE_EVERY_MS = 2_000;
const GENERATION_IN_FLIGHT_RETRY_MS = 30_000;
/** Journal rows of a turn are looked up without a staleness cut: a succeeded call is never paid twice. */
const NEVER_STALE_MS = Number.MAX_SAFE_INTEGER;

export interface WorkspaceTurnRunDependencies {
    runs: BackgroundRunRepository;
    users: UserRepository;
    projects: ProjectRepository;
    conversations: ConversationRepository;
    /** Records a failed turn in the conversation, as the workspace did when it streamed the turn itself. */
    addMessage: Pick<AddMessage, "execute">;
    generateArtifact: GenerateArtifact;
    snapshots: PreviewSnapshotRepository;
    journal: PromptExecutionLogRepository;
    /** What the cost cap reads. */
    costLedger: RunCostLedger;
    notifyFinished: (run: BackgroundRun, project: Project | null) => Promise<void>;
    generationTimeoutMs: number;
}

/** Idempotency key of a turn's generation: one per run. */
export function workspaceTurnGenerationKey(runId: string): string {
    return `bgturn-${runId}`;
}

/**
 * The refusal of the version a turn generated, as a run failure: the code of the refusal and its
 * normalized user message (never its internal details). The kept result still carries the answer,
 * which the workspace applies (`isBackgroundTurnVersionRefused`).
 */
export function refusedVersionError(result: Pick<LlmChatPreviewResult, "persisted"> | null | undefined): BackgroundRunStepError | null {
    const refusal = result?.persisted?.snapshotError;
    if (!refusal) return null;
    return new BackgroundRunStepError(
        refusal.code || "BACKGROUND_RUN_VERSION_REFUSED",
        refusal.userMessage?.trim() || "La nuova versione non è stata salvata.",
        { [BACKGROUND_TURN_VERSION_REFUSED_DETAIL]: true },
    );
}

function turnOf(run: BackgroundRun) {
    const turn = run.input.turn;
    if (!turn) throw new BackgroundRunStepError("BACKGROUND_RUN_TURN_MISSING", "The run does not carry a workspace turn.");
    return turn;
}

export class WorkspaceTurnRunSteps implements BackgroundRunSteps {
    constructor(private readonly deps: WorkspaceTurnRunDependencies) { }

    async guard({ run }: BackgroundRunStepContext): Promise<void> {
        const owner = await this.deps.users.findById(run.userId);
        if (!owner) throw new BackgroundRunStepError("BACKGROUND_RUN_OWNER_GONE", "The account that started this run no longer exists.");
        if (owner.isBlocked) throw new BackgroundRunStepError("BACKGROUND_RUN_OWNER_BLOCKED", "The account that started this run is blocked.");
        const project = await this.deps.projects.findByIdForUser(run.projectId, run.userId);
        if (!project) {
            throw new BackgroundRunStepError("BACKGROUND_RUN_PROJECT_GONE", "The run's project no longer exists or is no longer owned by its starter.");
        }
    }

    async execute(step: BackgroundRunStep, ctx: BackgroundRunStepContext): Promise<Partial<BackgroundRunOutputs>> {
        if (step === "generating") return this.generate(ctx);
        if (step === "snapshotting") return this.verifySnapshot(ctx);
        throw new BackgroundRunStepError("BACKGROUND_RUN_STEP_UNKNOWN", `A workspace turn has no ${step} step.`);
    }

    /**
     * A turn costs what its own generation cost (the project's earlier history is not this run's):
     * the ledger rows written for the turn's journal row.
     */
    async measureCostEur({ run }: BackgroundRunStepContext): Promise<number> {
        const row = await this.deps.journal.findActiveByIdempotencyKey(run.projectId, run.userId, workspaceTurnGenerationKey(run.id), NEVER_STALE_MS);
        if (!row) return 0;
        await this.deps.costLedger.flush();
        return this.deps.costLedger.sumCost({ projectId: run.projectId, userId: run.userId, promptExecutionLogId: row.id });
    }

    async onFinished(run: BackgroundRun): Promise<void> {
        if (run.status === "failed" && run.input.turn) {
            // The answer the user waited for is an error: it goes in the conversation (role "error",
            // never fed back as history), whether or not the page is still open.
            await this.deps.addMessage.execute({
                conversationId: run.input.turn.request.conversationId,
                projectId: run.projectId,
                role: "error",
                content: run.error?.message ?? "La generazione non è riuscita.",
            }).catch((error: unknown) => console.error(`[background-run] ${run.id}: could not record the failed turn`, error));
        }
        const project = await this.deps.projects.findByIdForUser(run.projectId, run.userId).catch(() => null);
        await this.deps.notifyFinished(run, project);
    }

    private async generate({ run, workerId, signal }: BackgroundRunStepContext): Promise<Partial<BackgroundRunOutputs>> {
        const turn = turnOf(run);
        const conversation = await this.deps.conversations.findById(turn.request.conversationId, run.projectId);
        if (!conversation) throw new BackgroundRunStepError("BACKGROUND_RUN_CONVERSATION_MISSING", "The conversation of this turn is gone.");
        if (!conversation.messages.some((message) => message.id === turn.userMessageId && message.role === "user")) {
            throw new BackgroundRunStepError("BACKGROUND_RUN_MESSAGE_MISSING", "The message this turn answers is gone.");
        }

        // Resume: a call of an earlier attempt still in flight waits; one that succeeded is not paid twice.
        const idempotencyKey = workspaceTurnGenerationKey(run.id);
        const previous = await this.deps.journal.findActiveByIdempotencyKey(run.projectId, run.userId, idempotencyKey, PROMPT_EXECUTION_IDEMPOTENCY_STALE_MS);
        if (previous?.status === "pending") {
            throw new BackgroundRunDeferred("The generation of an earlier attempt is still in flight.", GENERATION_IN_FLIGHT_RETRY_MS);
        }
        if (previous?.status === "succeeded") {
            // A version refused by that call is said now, not lost in the resume.
            const refused = refusedVersionError(await this.deps.runs.findTurnResult(run.id, run.userId));
            if (refused) throw refused;
            // GenerateArtifact persisted the turn with that call; the workspace reloads it from the store.
            return { generation: { promptExecutionId: previous.id, userMessageId: turn.userMessageId } };
        }

        let generatedChars = 0;
        let answer = "";
        let thinking = "";
        let lastWrite = 0;
        const report = () => {
            const now = Date.now();
            if (now - lastWrite < PROGRESS_WRITE_EVERY_MS) return;
            lastWrite = now;
            const previewText = (answer || thinking).slice(-BACKGROUND_RUN_PREVIEW_TEXT_MAX_CHARS);
            void this.deps.runs.recordProgress(run.id, workerId, { generatedChars, previewText }, new Date(now)).catch(() => false);
        };

        const timeout = AbortSignal.timeout(this.deps.generationTimeoutMs);
        const outcome = await this.deps.generateArtifact.execute({
            userId: run.userId,
            projectId: run.projectId,
            workSessionId: run.input.workSessionId,
            transport: "stream",
            abortSignal: AbortSignal.any([signal, timeout]),
            sink: {
                thinking: (chunk) => {
                    generatedChars += chunk.length;
                    thinking = (thinking + chunk).slice(-BACKGROUND_RUN_PREVIEW_TEXT_MAX_CHARS);
                    report();
                },
                answer: (chunk) => {
                    generatedChars += chunk.length;
                    answer = (answer + chunk).slice(-BACKGROUND_RUN_PREVIEW_TEXT_MAX_CHARS);
                    report();
                },
            },
            rawBody: { ...turn.request, idempotencyKey },
        });

        if (signal.aborted) throw signal.reason instanceof RunInterrupt ? signal.reason : new RunInterrupt("shutdown");
        if (outcome.kind !== "completed") {
            const timedOut = timeout.aborted;
            throw new BackgroundRunStepError(
                timedOut ? "BACKGROUND_RUN_GENERATION_TIMEOUT" : "BACKGROUND_RUN_GENERATION_INTERRUPTED",
                timedOut
                    ? `The generation did not finish within ${Math.round(this.deps.generationTimeoutMs / 60_000)} minutes.`
                    : "The generation stopped before the model finished answering.",
            );
        }
        // Kept for the workspace: it applies the turn exactly as it applied a streamed one — a
        // refused version included, so the page shows the answer next to the refusal.
        await this.deps.runs.saveTurnResult(run.id, workerId, outcome.result);
        const refused = refusedVersionError(outcome.result);
        if (refused) throw refused;
        const persisted = outcome.result.persisted;
        return {
            generation: {
                promptExecutionId: outcome.result.promptExecutionId ?? "",
                userMessageId: turn.userMessageId,
                assistantMessageId: persisted?.assistantMessage.id,
                snapshotId: persisted?.snapshot?.id,
            },
        };
    }

    private async verifySnapshot({ run }: BackgroundRunStepContext): Promise<Partial<BackgroundRunOutputs>> {
        const snapshotId = run.outputs.generation?.snapshotId;
        // A turn that answered without a site has no version: valid. A refused version never gets
        // here: it failed the generating step.
        if (!snapshotId) return {};
        const snapshot = await this.deps.snapshots.findById(run.projectId, snapshotId);
        if (!snapshot) throw new BackgroundRunStepError("BACKGROUND_RUN_SNAPSHOT_MISSING", "The generated version is not in the store.");
        return { snapshot: { snapshotId } };
    }
}
