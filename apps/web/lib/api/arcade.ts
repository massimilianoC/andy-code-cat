import type {
    ArcadeStateEntryDto, ArcadeStateListDto, ArcadeStateValueDto,
    LeaderboardEntryDto, LeaderboardProjectSummaryDto, LeaderboardSubmitResultDto, SubmitLeaderboardScoreInput,
} from "@andy-code-cat/contracts";
import { call } from "./call";
import type { PreviewSnapshot } from "./snapshots";

const headers = (token: string, projectId: string) => ({ Authorization: `Bearer ${token}`, "x-project-id": projectId });

export function getPreviewSnapshot(token: string, projectId: string, snapshotId: string) {
    return call<{ snapshot: PreviewSnapshot }>(
        "GET",
        `/v1/projects/${projectId}/preview-snapshots/${encodeURIComponent(snapshotId)}`,
        undefined,
        headers(token, projectId),
    );
}

export function getLeaderboard(token: string, projectId: string, boardId = "default", limit = 10) {
    const qs = `?boardId=${encodeURIComponent(boardId)}&limit=${limit}`;
    return call<{ boardId: string; entries: LeaderboardEntryDto[] }>(
        "GET",
        `/v1/projects/${projectId}/leaderboard${qs}`,
        undefined,
        headers(token, projectId),
    );
}

export function submitLeaderboardScore(token: string, projectId: string, input: Partial<SubmitLeaderboardScoreInput> & { player: string; score: number }) {
    return call<LeaderboardSubmitResultDto>(
        "POST",
        `/v1/projects/${projectId}/leaderboard`,
        input,
        headers(token, projectId),
    );
}

/** Best score of every game of the caller, for the shelf: one request instead of one per game. */
export function getLeaderboardSummary(token: string, boardId = "default") {
    return call<{ boardId: string; games: LeaderboardProjectSummaryDto[] }>(
        "GET",
        `/v1/leaderboards/summary?boardId=${encodeURIComponent(boardId)}`,
        undefined,
        { Authorization: `Bearer ${token}` },
    );
}

// ── Saves (docs/specs/ARCADE_SDK.md "Saves") ─────────────────────────────────────────────────────

export function listArcadeSaves(token: string, projectId: string) {
    return call<ArcadeStateListDto>("GET", `/v1/projects/${projectId}/arcade/saves`, undefined, headers(token, projectId));
}

export function loadArcadeSave(token: string, projectId: string, key: string) {
    return call<ArcadeStateValueDto>("GET", `/v1/projects/${projectId}/arcade/saves/${encodeURIComponent(key)}`, undefined, headers(token, projectId));
}

export function putArcadeSave(token: string, projectId: string, key: string, value: unknown, revision: number) {
    return call<ArcadeStateEntryDto>("PUT", `/v1/projects/${projectId}/arcade/saves/${encodeURIComponent(key)}`, { value, revision }, headers(token, projectId));
}

export function deleteArcadeSave(token: string, projectId: string, key: string, revision: number) {
    return call<void>("DELETE", `/v1/projects/${projectId}/arcade/saves/${encodeURIComponent(key)}?revision=${revision}`, undefined, headers(token, projectId));
}
