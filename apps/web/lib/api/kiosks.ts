/**
 * Kiosks (docs/specs/KIOSK_MODE.md §5): the public shelf and scores, the signed-in visitor's role
 * and runs, the owner's kiosks and editors.
 */
import type {
    AddKioskEditorInput,
    CreateKioskInput,
    KioskCreateRunInput,
    KioskDto,
    KioskEditorDto,
    KioskPublicDto,
    KioskRunDto,
    KioskViewerDto,
    LeaderboardEntryDto,
    LeaderboardSubmitResultDto,
    UpdateKioskEditorInput,
    UpdateKioskInput,
} from "@andy-code-cat/contracts";
import { call, getApiBaseUrl } from "./call";

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const slugPath = (slug: string) => `/v1/kiosks/${encodeURIComponent(slug)}`;

// ── Public (no account) ──────────────────────────────────────────────────────────────────────

export function getPublicKiosk(slug: string) {
    return call<{ kiosk: KioskPublicDto }>("GET", slugPath(slug));
}

export function getKioskLeaderboard(slug: string, projectId: string, boardId = "default", limit = 10) {
    return call<{ boardId: string; entries: LeaderboardEntryDto[] }>(
        "GET",
        `${slugPath(slug)}/items/${encodeURIComponent(projectId)}/leaderboard?boardId=${encodeURIComponent(boardId)}&limit=${limit}`,
    );
}

/** `hp` is the honeypot: always empty from this page. */
export function submitKioskScore(slug: string, projectId: string, input: { player: string; score: number; boardId?: string }) {
    return call<LeaderboardSubmitResultDto>("POST", `${slugPath(slug)}/items/${encodeURIComponent(projectId)}/scores`, input);
}

/**
 * A published address as the frame loads it: absolute addresses as they are, origin-relative ones
 * (`/p/{publishId}/`) against the API origin, which serves published pages.
 */
export function resolveKioskItemUrl(publicUrl: string, apiBase: string = getApiBaseUrl()): string {
    return new URL(publicUrl, apiBase).toString();
}

/** Same for a public cover image (`/p/media/{assetId}`). */
export function resolveKioskMediaUrl(path: string | null, apiBase: string = getApiBaseUrl()): string | null {
    return path ? new URL(path, apiBase).toString() : null;
}

// ── Signed-in visitor (owner, editors) ───────────────────────────────────────────────────────

export function getKioskViewer(token: string, slug: string) {
    return call<{ viewer: KioskViewerDto }>("GET", `${slugPath(slug)}/viewer`, undefined, bearer(token));
}

export function startKioskRun(token: string, slug: string, input: KioskCreateRunInput) {
    return call<{ run: KioskRunDto; onShelf: boolean }>("POST", `${slugPath(slug)}/runs`, input, bearer(token));
}

// ── Owner screens ────────────────────────────────────────────────────────────────────────────

export function listMyKiosks(token: string) {
    return call<{ kiosks: KioskDto[] }>("GET", "/v1/users/me/kiosks", undefined, bearer(token));
}

export function createKiosk(token: string, input: CreateKioskInput) {
    return call<{ kiosk: KioskDto }>("POST", "/v1/users/me/kiosks", input, bearer(token));
}

export function updateKiosk(token: string, kioskId: string, input: UpdateKioskInput) {
    return call<{ kiosk: KioskDto }>("PATCH", `/v1/users/me/kiosks/${encodeURIComponent(kioskId)}`, input, bearer(token));
}

export function deleteKiosk(token: string, kioskId: string) {
    return call<void>("DELETE", `/v1/users/me/kiosks/${encodeURIComponent(kioskId)}`, undefined, bearer(token));
}

export function listKioskEditors(token: string) {
    return call<{ editors: KioskEditorDto[] }>("GET", "/v1/users/me/kiosk-editors", undefined, bearer(token));
}

export function addKioskEditor(token: string, input: AddKioskEditorInput) {
    return call<{ editor: KioskEditorDto }>("POST", "/v1/users/me/kiosk-editors", input, bearer(token));
}

export function updateKioskEditor(token: string, editorUserId: string, input: UpdateKioskEditorInput) {
    return call<{ editor: KioskEditorDto }>("PATCH", `/v1/users/me/kiosk-editors/${encodeURIComponent(editorUserId)}`, input, bearer(token));
}

export function removeKioskEditor(token: string, editorUserId: string) {
    return call<void>("DELETE", `/v1/users/me/kiosk-editors/${encodeURIComponent(editorUserId)}`, undefined, bearer(token));
}
