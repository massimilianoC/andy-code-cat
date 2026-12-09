import type { BackgroundRunStatus } from "../entities/BackgroundRun";

/** A run started in a kiosk, as the kiosk's activity counts it (no prompt, no cost). */
export interface KioskRunSummary {
    projectId: string;
    status: BackgroundRunStatus;
    guest: boolean;
    createdAt: Date;
}

/**
 * Read-only counts of what happened in one kiosk of an owner (KIOSK_MODE.md §11, Hub Analytics):
 * the runs that carry its id and the scores guests posted through it. Owner-scoped by construction.
 */
export interface KioskActivitySource {
    /** The newest runs started in the kiosk (guests' and the owner's), at most `limit`. */
    runs(ownerUserId: string, kioskId: string, limit: number): Promise<KioskRunSummary[]>;
    /** Leaderboard entries posted by the kiosk's guests (`source.kioskId`), per item. */
    scoresByItem(ownerUserId: string, kioskId: string): Promise<Array<{ projectId: string; entries: number }>>;
}
