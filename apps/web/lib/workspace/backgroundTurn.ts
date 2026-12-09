/**
 * A workspace chat turn carried by the server's worker (docs/specs/BACKGROUND_RUNS.md §8).
 *
 * The workspace starts the run and follows it: every two seconds it reads the run and shows the
 * latest generated text; when the run is done it fetches the result — the same object the stream
 * used to end with — and applies it as before. Leaving the page does not stop the run: the
 * worker carries it, the result is persisted, and a workspace opened later finds it.
 */
import {
    isBackgroundTurnVersionRefused,
    type BackgroundRunDto,
    type CreateWorkspaceTurnRunInput,
    type LlmChatPreviewResult,
} from "@andy-code-cat/contracts";
import { ApiError } from "../api/call";

export const TURN_POLL_MS = 2_000;

export interface BackgroundTurnApi {
    start(input: CreateWorkspaceTurnRunInput): Promise<{ run: BackgroundRunDto }>;
    get(runId: string): Promise<{ run: BackgroundRunDto }>;
    result(runId: string): Promise<{ result: LlmChatPreviewResult }>;
    cancel(runId: string): Promise<unknown>;
}

/** An error the server already recorded on the run (and in the conversation). */
export class BackgroundTurnError extends ApiError {
    readonly recordedByServer = true;
}

/** The run finished, but its result is no longer kept: the turn is in the conversation and the versions. */
export class BackgroundTurnResultGone extends Error {
    constructor(readonly runId: string) {
        super("The turn finished; its result is no longer kept");
        this.name = "BackgroundTurnResultGone";
    }
}

function abortError(): DOMException {
    return new DOMException("The turn was cancelled", "AbortError");
}

function wait(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
        if (signal.aborted) { reject(abortError()); return; }
        const timer = setTimeout(() => { signal.removeEventListener("abort", onAbort); resolve(); }, ms);
        const onAbort = () => { clearTimeout(timer); reject(abortError()); };
        signal.addEventListener("abort", onAbort, { once: true });
    });
}

/**
 * Follows a run until it ends. `onUpdate` receives every read (progress, preview text). Aborting
 * `signal` cancels the run on the server and rejects with an AbortError.
 */
export async function followBackgroundTurn(
    api: BackgroundTurnApi,
    run: BackgroundRunDto,
    signal: AbortSignal,
    onUpdate: (run: BackgroundRunDto) => void,
    pollMs = TURN_POLL_MS,
): Promise<LlmChatPreviewResult> {
    let current = run;
    onUpdate(current);
    try {
        while (current.status !== "done" && current.status !== "failed" && current.status !== "cancelled") {
            await wait(pollMs, signal);
            current = (await api.get(current.id)).run;
            onUpdate(current);
        }
    } catch (error) {
        if (signal.aborted) {
            await api.cancel(current.id).catch(() => undefined);
            throw abortError();
        }
        throw error;
    }
    if (current.status === "cancelled") throw abortError();
    if (current.status === "failed") {
        const code = current.error?.code ?? "BACKGROUND_RUN_FAILED";
        const message = current.error?.message ?? "The generation did not finish.";
        const failure = new BackgroundTurnError(502, { error: message, code, userMessage: message, details: current.error?.details });
        // The model answered but its version was refused: the kept result carries the answer and
        // the refusal (persisted.snapshotError), and the workspace applies it as any turn — the
        // answer in the chat, the refusal said. Without the result, the failure is all there is.
        if (isBackgroundTurnVersionRefused(current.error)) {
            const kept = await api.result(current.id).catch(() => null);
            if (kept?.result.persisted?.snapshotError) return kept.result;
        }
        throw failure;
    }
    try {
        return (await api.result(current.id)).result;
    } catch (error) {
        if (error instanceof ApiError && error.status === 404) throw new BackgroundTurnResultGone(current.id);
        throw error;
    }
}

/** Starts a turn and follows it to its result. */
export async function runWorkspaceTurn(
    api: BackgroundTurnApi,
    input: CreateWorkspaceTurnRunInput,
    signal: AbortSignal,
    onUpdate: (run: BackgroundRunDto) => void,
    pollMs = TURN_POLL_MS,
): Promise<LlmChatPreviewResult> {
    if (signal.aborted) throw abortError();
    const { run } = await api.start(input);
    return followBackgroundTurn(api, run, signal, onUpdate, pollMs);
}
