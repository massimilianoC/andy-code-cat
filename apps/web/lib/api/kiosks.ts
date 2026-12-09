/**
 * Kiosks (docs/specs/KIOSK_MODE.md §5, §12.6): the public shelf, scores and guest creation, the
 * owner's kiosks and editors. The owner creates inside a kiosk through startBackgroundRun with `kioskId`.
 */
import type {
    AddKioskEditorInput,
    CreateKioskInput,
    KioskDto,
    KioskEditorDto,
    KioskGuestProposalDto,
    KioskGuestProposalInput,
    KioskGuestRunDto,
    KioskGuestRunInput,
    KioskGuestRunStateDto,
    KioskPublicDto,
    LeaderboardEntryDto,
    LeaderboardSubmitResultDto,
    UpdateKioskEditorInput,
    UpdateKioskInput,
} from "@andy-code-cat/contracts";
import { call, getApiBaseUrl } from "./call";

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const slugPath = (slug: string) => `/v1/kiosks/${encodeURIComponent(slug)}`;
const GUEST_PROPOSAL_TIMEOUT_MS = 3 * 60 * 1000;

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

// ── Guest creation (no account; the owner pays, within the kiosk's caps) ────────────────────

/** Sorprendimi: Andy's title and summary for the drawn reels and the guest's own text. */
export function proposeAsKioskGuest(slug: string, input: KioskGuestProposalInput) {
    // Andy writes it while the guest waits: the prefill's own bound, not the default one.
    return call<{ proposal: KioskGuestProposalDto }>("POST", `${slugPath(slug)}/guest-proposals`, input, undefined, false, GUEST_PROPOSAL_TIMEOUT_MS);
}

export function startKioskGuestRun(slug: string, input: KioskGuestRunInput) {
    return call<{ run: KioskGuestRunDto }>("POST", `${slugPath(slug)}/guest-runs`, input);
}

/** A guest run's progress, with the ticket its start returned. */
export function getKioskGuestRun(slug: string, runId: string, ticket: string) {
    return call<{ run: KioskGuestRunStateDto }>("GET", `${slugPath(slug)}/guest-runs/${encodeURIComponent(runId)}?ticket=${encodeURIComponent(ticket)}`);
}

// ── Owner screens ────────────────────────────────────────────────────────────────────────────

export function listMyKiosks(token: string) {
    return call<{ kiosks: KioskDto[] }>("GET", "/v1/users/me/kiosks", undefined, bearer(token));
}

/** The account's default kiosk (Arcade): its functions, generator and button text. */
export function getMyDefaultKiosk(token: string) {
    return call<{ kiosk: KioskDto }>("GET", "/v1/users/me/kiosks/default", undefined, bearer(token));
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
