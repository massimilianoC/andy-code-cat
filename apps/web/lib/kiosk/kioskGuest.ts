/**
 * The guest page's plain logic (docs/specs/KIOSK_MODE.md §12.6 K3, K4): which view shows, what a
 * visitor may do, the kiosk's items as the Arcade shell reads them, and the guest's own runs kept for
 * the visit. Pure (sessionStorage aside), so the page's rules are tested without a browser.
 */
import {
    ARCADE_GENERATOR,
    KIOSK_GUEST_RUN_PHASES,
    type GeneratorConfig,
    type KioskExperienceDto,
    type KioskGuestRunPhase,
    type KioskPublicItemDto,
    type KioskView,
    type LeaderboardProjectSummaryDto,
} from "@andy-code-cat/contracts";
import type { Project } from "@/lib/api/projects";

/** What the visitor may do in the kiosk. "improve" and "saves" are never a guest's. */
export interface KioskGuestFeatures {
    create: boolean;
    surprise: boolean;
    leaderboards: boolean;
    controls: boolean;
}

/**
 * Crea shows when guests may create now, or for the signed-in owner of the kiosk (who creates
 * without the guest caps); Sorprendimi only with Crea and its own switch.
 */
export function kioskGuestFeatures(experience: Pick<KioskExperienceDto, "functions" | "guestCanCreate">, owner: boolean): KioskGuestFeatures {
    const on = (name: KioskExperienceDto["functions"][number]) => experience.functions.includes(name);
    const create = experience.guestCanCreate || owner;
    return { create, surprise: create && on("surprise"), leaderboards: on("leaderboards"), controls: on("controls") };
}

/** The view shown: the visitor's choice only when the owner lets guests switch. */
export function kioskViewOf(experience: Pick<KioskExperienceDto, "view" | "guestCanSwitchView">, chosen: KioskView | null): KioskView {
    return experience.guestCanSwitchView && chosen ? chosen : experience.view;
}

/** The kiosk's generator (its own copy, else the library default: the Arcade's). */
export function kioskGeneratorOf(experience: Pick<KioskExperienceDto, "generator">): GeneratorConfig {
    return experience.generator ?? ARCADE_GENERATOR;
}

/** The call to action: the owner's text, else the default one. */
export function kioskCreateLabel(experience: Pick<KioskExperienceDto, "createLabel">, fallback: string): string {
    return experience.createLabel.trim() || fallback;
}

/**
 * A kiosk item as the Arcade shell lists a game: the public fields only. The publish date stands in
 * for the creation date (empty when the kiosk does not show dates), the ledger total for the cost.
 */
export function kioskItemAsProject(item: KioskPublicItemDto): Project {
    return {
        id: item.projectId,
        name: item.title,
        ownerUserId: "",
        createdAt: item.publishedAt ?? "",
        ...(typeof item.costEur === "number" ? { totalCostEur: item.costEur } : {}),
        siteMeta: { synopsis: item.synopsis, tags: item.tags, source: "brief", updatedAt: item.publishedAt ?? "" },
    };
}

/** The records the kiosk sends (the record card field), as the Arcade's best-score summary. */
export function kioskItemRecords(items: readonly KioskPublicItemDto[]): Map<string, LeaderboardProjectSummaryDto> {
    const records = new Map<string, LeaderboardProjectSummaryDto>();
    for (const item of items) {
        if (!item.record) continue;
        records.set(item.projectId, { projectId: item.projectId, boardId: "default", entries: 1, best: { ...item.record, createdAt: "" } });
    }
    return records;
}

/** A Libreria cell: the Crea card first (when the visitor may create), then the items. */
export type KioskShelfEntry = { kind: "create" } | { kind: "item"; item: KioskPublicItemDto };

export function kioskShelfEntries(items: readonly KioskPublicItemDto[], canCreate: boolean): KioskShelfEntry[] {
    return [...(canCreate ? [{ kind: "create" as const }] : []), ...items.map((item) => ({ kind: "item" as const, item }))];
}

/** The plain message of a refused proposal or start, by the API's code (never the server's text). */
export function kioskGuestErrorKey(code: string): string {
    switch (code) {
        case "KIOSK_GUEST_QUOTA_REACHED": return "kioskGuest.error.quota";
        case "KIOSK_GUEST_SPEND_CAP_REACHED": return "kioskGuest.error.budget";
        case "KIOSK_GUEST_BUSY":
        case "KIOSK_RATE_LIMITED": return "kioskGuest.error.busy";
        case "KIOSK_GUEST_CREATION_OFF":
        case "KIOSK_GUEST_SURPRISE_OFF":
        case "KIOSK_NOT_FOUND":
        case "KIOSK_PAUSED": return "kioskGuest.error.off";
        case "KIOSK_GUEST_TICKET_INVALID": return "kioskGuest.error.expired";
        case "KIOSK_GUEST_QUEUE_FULL": return "kioskGuest.error.full";
        default: return "kioskGuest.error.generic";
    }
}

/**
 * The banner line of a run the visitor started (KIOSK_MODE.md §12.8): its text, its mark, and
 * whether it can be closed. "ready" is said only when guests see the item now (the server decides).
 */
export function kioskGuestRunBanner(phase: KioskGuestRunPhase): { key: string; mark: string; dismissible: boolean } {
    const key = `kioskGuest.phase.${phase}`;
    switch (phase) {
        case "working": return { key, mark: "⏳", dismissible: false };
        case "pending": return { key, mark: "🕓", dismissible: true };
        case "ready": return { key, mark: "✨", dismissible: true };
        case "rejected":
        case "unavailable": return { key, mark: "ℹ️", dismissible: true };
        case "failed": return { key, mark: "⚠️", dismissible: true };
    }
}

// ── The guest's own runs, for this visit ─────────────────────────────────────────────────────

/** A run a guest started here, with the signed ticket that reads its progress. */
export interface KioskGuestRunRef {
    runId: string;
    ticket: string;
    phase: KioskGuestRunPhase;
    title?: string;
}

const RUNS_KEY = (slug: string) => `andy-kiosk-guest-runs:v1:${slug}`;
const MAX_KEPT_RUNS = 5;

const PHASES = new Set<string>(KIOSK_GUEST_RUN_PHASES);

export function readKioskGuestRuns(slug: string, storage: Pick<Storage, "getItem"> | null = safeSessionStorage()): KioskGuestRunRef[] {
    try {
        const parsed = JSON.parse(storage?.getItem(RUNS_KEY(slug)) ?? "[]") as unknown;
        if (!Array.isArray(parsed)) return [];
        return parsed
            .filter((run): run is KioskGuestRunRef => Boolean(run) && typeof run.runId === "string" && typeof run.ticket === "string" && typeof run.phase === "string")
            // A run kept by an earlier page ("awaitingApproval") is still waiting: polled again.
            .map((run) => (PHASES.has(run.phase) ? run : { ...run, phase: "pending" as const }))
            .slice(0, MAX_KEPT_RUNS);
    } catch {
        return [];
    }
}

export function saveKioskGuestRuns(slug: string, runs: readonly KioskGuestRunRef[], storage: Pick<Storage, "setItem"> | null = safeSessionStorage()): void {
    try { storage?.setItem(RUNS_KEY(slug), JSON.stringify(runs.slice(0, MAX_KEPT_RUNS))); } catch { /* this visit only */ }
}

/** A run's progress replaces the one kept; a new run goes first. */
export function upsertKioskGuestRun(runs: readonly KioskGuestRunRef[], next: KioskGuestRunRef): KioskGuestRunRef[] {
    return [next, ...runs.filter((run) => run.runId !== next.runId)].slice(0, MAX_KEPT_RUNS);
}

/** Still to poll: a run the worker has not finished, or one waiting for the owner's approval. */
export function kioskGuestRunPending(run: Pick<KioskGuestRunRef, "phase">): boolean {
    return run.phase === "working" || run.phase === "pending";
}

function safeSessionStorage(): Storage | null {
    try { return typeof window === "undefined" ? null : window.sessionStorage; } catch { return null; }
}
