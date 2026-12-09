/**
 * What the Kiosk Hub's Analytics and Costi read about a kiosk (docs/specs/KIOSK_MODE.md §11,
 * "Hub project sections"). The kiosk is a project (§12.4): its visits and plays are the anonymous
 * analytics of published sites (PROJECT_HUB_SPEC.md §7), counted on the kiosk's project id.
 */
import { z } from "zod";

/**
 * The kiosk page's beacon (`POST /v1/kiosks/:slug/beacon`, sendBeacon, text body): a visit of the
 * page, or a guest opening an item (a play). Nothing else is sent: no identifier, no cookie.
 */
export const kioskBeaconSchema = z.discriminatedUnion("t", [
    z.object({ t: z.literal("visit") }).strict(),
    z.object({ t: z.literal("play"), i: z.string().regex(/^[a-f0-9]{24}$/) }).strict(),
]);
export type KioskBeacon = z.infer<typeof kioskBeaconSchema>;

export const KIOSK_BEACON_MAX_BYTES = 256;

/** The beacon's path for a kiosk's slug. */
export function kioskBeaconPath(slug: string): string {
    return `/v1/kiosks/${encodeURIComponent(slug)}/beacon`;
}

/** The kiosk's activity (`GET /v1/projects/:projectId/analytics/kiosk`, owner only). */
export interface KioskActivityDto {
    from: string;
    to: string;
    /** Plays per item in the window (a guest opened it on the kiosk page), most played first. */
    plays: Array<{ projectId: string; title: string; plays: number }>;
    /** Guests' creations: this month's proposals and runs, all-time run outcomes, the owner's decisions. */
    creations: {
        month: string;
        proposalsThisMonth: number;
        runsThisMonth: number;
        guestRuns: { working: number; done: number; failed: number };
        ownerRuns: { working: number; done: number; failed: number };
        pending: number;
        approved: number;
        rejected: number;
    };
    /** Scores guests posted on the kiosk's boards, per item, most first. */
    leaderboard: { entries: number; byItem: Array<{ projectId: string; title: string; entries: number }> };
}

/** The Costi section's kiosk part (`GET /v1/projects/:projectId/cost` on a kiosk). */
export interface KioskCostMonthDto {
    /** "YYYY-MM", UTC: the window of the guests' caps and of the monthly statement. */
    month: string;
    /** Every settled row carrying the kiosk's id since the first of the month. */
    totalEur: number;
    /** The guests' part (`kioskGuest`): what the spending cap compares against. */
    guestEur: number;
    /** The owner's own runs inside the kiosk. */
    ownerEur: number;
    guestMonthlySpendCapEur: number;
    guestMonthlyCreations: number;
    /** Guest creations taken this month (the hard count). */
    guestCreationsUsed: number;
}
