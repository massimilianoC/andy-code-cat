import type { BackgroundRunDto, CreateBackgroundRunInput, CreateWorkspaceTurnRunInput, LlmChatPreviewResult } from "@andy-code-cat/contracts";
import { call } from "./call";

/** Starts a background run (docs/specs/BACKGROUND_RUNS.md): returns at once with the queued run. */
export function startBackgroundRun(token: string, input: CreateBackgroundRunInput) {
    return call<{ run: BackgroundRunDto }>("POST", "/v1/background-runs", input, {
        Authorization: `Bearer ${token}`,
    });
}

/** How many runs the user has in flight, and how many they may have (superadmin setting). */
export interface BackgroundRunUserLimits {
    maxPerUser: number;
    active: number;
}

export function listBackgroundRuns(token: string, limit = 10) {
    return call<{ runs: BackgroundRunDto[]; limits: BackgroundRunUserLimits }>("GET", `/v1/background-runs?limit=${limit}`, undefined, {
        Authorization: `Bearer ${token}`,
    });
}

export function cancelBackgroundRun(token: string, runId: string) {
    return call<{ run: BackgroundRunDto }>("POST", `/v1/background-runs/${encodeURIComponent(runId)}/cancel`, undefined, {
        Authorization: `Bearer ${token}`,
    });
}

export function getBackgroundRun(token: string, runId: string) {
    return call<{ run: BackgroundRunDto }>("GET", `/v1/background-runs/${encodeURIComponent(runId)}`, undefined, {
        Authorization: `Bearer ${token}`,
    });
}

// ── Workspace turns (BACKGROUND_RUNS.md §8) ─────────────────────────────────────────────────────

export function startWorkspaceTurnRun(token: string, projectId: string, input: CreateWorkspaceTurnRunInput, workSessionId?: string) {
    return call<{ run: BackgroundRunDto }>("POST", `/v1/projects/${projectId}/background-runs/turn`, input, {
        Authorization: `Bearer ${token}`,
        "x-project-id": projectId,
        ...(workSessionId ? { "x-work-session-id": workSessionId } : {}),
    });
}

export function getActiveWorkspaceTurn(token: string, projectId: string, conversationId: string) {
    return call<{ run: BackgroundRunDto | null }>(
        "GET",
        `/v1/projects/${projectId}/background-runs/turn?conversationId=${encodeURIComponent(conversationId)}`,
        undefined,
        { Authorization: `Bearer ${token}`, "x-project-id": projectId },
    );
}

export function getBackgroundRunResult(token: string, runId: string) {
    return call<{ result: LlmChatPreviewResult }>("GET", `/v1/background-runs/${encodeURIComponent(runId)}/result`, undefined, {
        Authorization: `Bearer ${token}`,
    });
}
