import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { KioskCostMonthDto } from "@andy-code-cat/contracts";
import {
    KIOSK_HUB_SECTIONS, KIOSK_OWN_SECTIONS, KIOSK_PROJECT_SECTIONS, isKioskHubSection, isKioskProjectSection, kioskAnalyticsScope, kioskCapMeter, kioskCostView,
} from "../kioskHubSections";

describe("Kiosk Hub project sections (KIOSK_MODE.md §11)", () => {
    it("offers the kiosk's own sections, then Brief e stile, Media, Analytics and Costi", () => {
        expect(KIOSK_HUB_SECTIONS).toEqual([...KIOSK_OWN_SECTIONS, "brief", "media", "analytics", "costs"]);
        for (const key of KIOSK_PROJECT_SECTIONS) {
            expect(isKioskHubSection(key)).toBe(true);
            expect(isKioskProjectSection(key)).toBe(true);
        }
        expect(isKioskProjectSection("info")).toBe(false);
        // The Project Hub's artifact sections are never a kiosk's: no workspace, data or publishing.
        for (const key of ["dati", "data", "workspace", "publish", "export", "", null, 3]) expect(isKioskHubSection(key)).toBe(false);
    });

    it("counts the page's visits and plays only while the kiosk is public at its address", () => {
        expect(kioskAnalyticsScope({ status: "active", path: "/k/fiera" })).toBe("page");
        expect(kioskAnalyticsScope({ status: "paused", path: "/k/fiera" })).toBe("noPage");
        // The personal Arcade (/arcade) has no kiosk page of its own.
        expect(kioskAnalyticsScope({ status: "active", path: null })).toBe("noPage");
    });

    it("measures the guests' month against a cap: ok, near from 80 %, reached at the cap", () => {
        expect(kioskCapMeter(1, 10)).toEqual({ share: 0.1, state: "ok" });
        expect(kioskCapMeter(8, 10)).toEqual({ share: 0.8, state: "near" });
        expect(kioskCapMeter(12, 10)).toEqual({ share: 1, state: "reached" });
        // A zero cap: guests cannot create, so any use reads as reached.
        expect(kioskCapMeter(0, 0)).toEqual({ share: 0, state: "ok" });
        expect(kioskCapMeter(1, 0)).toEqual({ share: 1, state: "reached" });
    });

    it("has the same texts in both languages, a label for every section and both Analytics scopes", () => {
        const keys = (value: unknown, prefix = ""): string[] => typeof value === "object" && value !== null
            ? Object.entries(value).flatMap(([key, inner]) => keys(inner, `${prefix}${key}.`))
            : [prefix.slice(0, -1)];
        const [italian, english] = ["it.json", "en.json"].map((name) => (JSON.parse(readFileSync(path.resolve(__dirname, "../../../i18n", name), "utf8")) as { kioskSections: { nav: Record<string, string> } }).kioskSections);
        expect(keys(italian).sort()).toEqual(keys(english).sort());
        for (const key of KIOSK_PROJECT_SECTIONS) expect(italian!.nav[key]).toBeTruthy();
        expect(keys(italian)).toEqual(expect.arrayContaining(["analytics.visits.page", "analytics.visits.noPage", "nav.group"]));
    });

    it("links Costi to the month's report", () => {
        const month: KioskCostMonthDto = {
            month: "2026-12", totalEur: 3, guestEur: 2, ownerEur: 1, guestMonthlySpendCapEur: 2, guestMonthlyCreations: 20, guestCreationsUsed: 5,
        };
        expect(kioskCostView(month)).toEqual({
            spend: { share: 1, state: "reached" },
            creations: { share: 0.25, state: "ok" },
            reportHref: "/dashboard/reports/costs/2026-12",
        });
    });
});
