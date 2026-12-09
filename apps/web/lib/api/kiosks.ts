/**
 * Kiosks (docs/specs/KIOSK_MODE.md §5, §12): the public shelf, scores and guest creation, the
 * owner's kiosks and their approval queue (the Kiosk Hub). The owner creates inside a kiosk
 * through startBackgroundRun with `kioskId`.
 */
import type {
    CreateKioskInput,
    KioskDto,
    KioskOwnerUpdateInput,
    KioskGuestProposalDto,
    KioskGuestProposalInput,
    KioskGuestRunDto,
    KioskGuestRunInput,
    KioskGuestRunStateDto,
    KioskBeacon,
    KioskInProgressItemDto,
    KioskPublicDto,
    LeaderboardEntryDto,
    LeaderboardSubmitResultDto,
} from "@andy-code-cat/contracts";
import { KIOSK_GUEST_TICKET_HEADER, kioskBeaconPath } from "@andy-code-cat/contracts";
import { call, getApiBaseUrl } from "./call";
import { resolveAgainstApi } from "./apiBase";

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
    return resolveAgainstApi(publicUrl, apiBase);
}

/**
 * The kiosk page's analytics beacon (KIOSK_MODE.md §11): a visit, or a guest opening an item. The
 * same anonymous counting as a published site's (no cookie, no identifier); fire and forget.
 */
export function sendKioskBeacon(slug: string, beacon: KioskBeacon, apiBase: string = getApiBaseUrl()): void {
    try {
        const url = `${apiBase.replace(/\/+$/, "")}${kioskBeaconPath(slug)}`;
        const body = JSON.stringify(beacon);
        if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function" && navigator.sendBeacon(url, body)) return;
        void fetch(url, { method: "POST", body, keepalive: true, headers: { "Content-Type": "text/plain" } }).catch(() => undefined);
    } catch {
        // analytics never break the kiosk
    }
}

/** Same for a public cover image (`/p/media/{assetId}`). */
export function resolveKioskMediaUrl(path: string | null, apiBase: string = getApiBaseUrl()): string | null {
    return path ? resolveAgainstApi(path, apiBase) : null;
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

/**
 * A guest run's progress, with the ticket its start returned. The ticket travels in a header, never
 * in the URL, so no access log on the way records it.
 */
export function getKioskGuestRun(slug: string, runId: string, ticket: string) {
    return call<{ run: KioskGuestRunStateDto }>("GET", `${slugPath(slug)}/guest-runs/${encodeURIComponent(runId)}`, undefined, { [KIOSK_GUEST_TICKET_HEADER]: ticket });
}

// ── Owner screens ────────────────────────────────────────────────────────────────────────────

export function listMyKiosks(token: string) {
    return call<{ kiosks: KioskDto[] }>("GET", "/v1/users/me/kiosks", undefined, bearer(token));
}

/** The account's default kiosk (Arcade): its functions, generator and button text. */
export function getMyDefaultKiosk(token: string) {
    return call<{ kiosk: KioskDto }>("GET", "/v1/users/me/kiosks/default", undefined, bearer(token));
}

/** The owner's work in progress in one of their kiosks ("In sviluppo" on the shelf): never a guest's read. */
export function listKioskInProgress(token: string, kioskId: string) {
    return call<{ items: KioskInProgressItemDto[] }>("GET", `/v1/users/me/kiosks/${encodeURIComponent(kioskId)}/in-progress`, undefined, bearer(token));
}

/** One kiosk of the owner, as stored now (the Hub reloads it when its shelf changed meanwhile). */
export function getMyKiosk(token: string, kioskId: string) {
    return call<{ kiosk: KioskDto }>("GET", `/v1/users/me/kiosks/${encodeURIComponent(kioskId)}`, undefined, bearer(token));
}

export function createKiosk(token: string, input: CreateKioskInput) {
    return call<{ kiosk: KioskDto }>("POST", "/v1/users/me/kiosks", input, bearer(token));
}

export function updateKiosk(token: string, kioskId: string, input: KioskOwnerUpdateInput) {
    return call<{ kiosk: KioskDto }>("PATCH", `/v1/users/me/kiosks/${encodeURIComponent(kioskId)}`, input, bearer(token));
}

export function deleteKiosk(token: string, kioskId: string) {
    return call<void>("DELETE", `/v1/users/me/kiosks/${encodeURIComponent(kioskId)}`, undefined, bearer(token));
}

/** A guest creation waiting for approval goes to the end of the shelf, or off the queue. */
export function decidePendingItem(token: string, kioskId: string, projectId: string, decision: "approve" | "reject") {
    return call<{ kiosk: KioskDto }>(
        "POST",
        `/v1/users/me/kiosks/${encodeURIComponent(kioskId)}/pending/${encodeURIComponent(projectId)}/${decision}`,
        undefined,
        bearer(token),
    );
}
