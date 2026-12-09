/**
 * The Kiosk Hub's project sections (docs/specs/KIOSK_MODE.md §11): Brief e stile, Media, Analytics
 * and Costi — the Project Hub's own sections, on the kiosk's id (a kiosk is a project, §12.4).
 * Which ones a kiosk shows, and what each one tells the owner it cannot count yet. Pure.
 */
import type { KioskCostMonthDto, KioskDto } from "@andy-code-cat/contracts";
import { costReportHref } from "@/lib/api/costStatements";
import { kioskReach } from "./kioskHub";

/** The kiosk's own sections (KioskHubDialog), then the Project Hub's, in the sidebar's order. */
export const KIOSK_OWN_SECTIONS = ["info", "experience", "projects", "access", "create"] as const;
export const KIOSK_PROJECT_SECTIONS = ["brief", "media", "analytics", "costs"] as const;
export const KIOSK_HUB_SECTIONS = [...KIOSK_OWN_SECTIONS, ...KIOSK_PROJECT_SECTIONS] as const;
export type KioskHubSection = (typeof KIOSK_HUB_SECTIONS)[number];
export type KioskProjectSection = (typeof KIOSK_PROJECT_SECTIONS)[number];

export function isKioskHubSection(value: unknown): value is KioskHubSection {
    return typeof value === "string" && (KIOSK_HUB_SECTIONS as readonly string[]).includes(value);
}

export function isKioskProjectSection(value: unknown): value is KioskProjectSection {
    return typeof value === "string" && (KIOSK_PROJECT_SECTIONS as readonly string[]).includes(value);
}

/**
 * What Analytics can count for this kiosk: its page's visits and plays only while the page is
 * public at its address ("online"); the personal Arcade (/arcade) and a paused kiosk send none.
 * Creations and scores are counted in every case.
 */
export function kioskAnalyticsScope(kiosk: Pick<KioskDto, "status" | "path">): "page" | "noPage" {
    return kioskReach(kiosk) === "online" ? "page" : "noPage";
}

export type KioskCapState = "ok" | "near" | "reached";

/** The guests' month against a cap: share used (0–1, capped) and a state (near from 80 %). */
export function kioskCapMeter(used: number, cap: number): { share: number; state: KioskCapState } {
    if (cap <= 0) return { share: used > 0 ? 1 : 0, state: used > 0 ? "reached" : "ok" };
    const share = Math.min(1, Math.max(0, used / cap));
    return { share, state: used >= cap ? "reached" : share >= 0.8 ? "near" : "ok" };
}

/** Costi's kiosk block: the guests' spending and creations against their caps, and the month's report. */
export function kioskCostView(month: KioskCostMonthDto): {
    spend: { share: number; state: KioskCapState };
    creations: { share: number; state: KioskCapState };
    reportHref: string;
} {
    return {
        spend: kioskCapMeter(month.guestEur, month.guestMonthlySpendCapEur),
        creations: kioskCapMeter(month.guestCreationsUsed, month.guestMonthlyCreations),
        reportHref: costReportHref(month.month),
    };
}
