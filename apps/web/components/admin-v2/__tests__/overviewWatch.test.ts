import { describe, expect, it } from "vitest";
import { buildWatchItems, costPeriodFrom, pagedCount } from "../overviewWatch";

describe("costPeriodFrom", () => {
    const now = Date.parse("2026-12-04T12:00:00.000Z");
    it("goes back 7 or 30 days, none for Sempre", () => {
        expect(costPeriodFrom("7d", now)).toBe("2026-11-27T12:00:00.000Z");
        expect(costPeriodFrom("30d", now)).toBe("2026-11-04T12:00:00.000Z");
        expect(costPeriodFrom("all", now)).toBeUndefined();
    });
});

describe("buildWatchItems", () => {
    it("is empty when nothing needs a look", () => {
        expect(buildWatchItems({ blockedUsers: 0, failedEmails: pagedCount(0, false), blockedSites: pagedCount(0, false), providersWithoutKey: [], failedImages: 0 })).toEqual([]);
    });

    it("lists only real counts, keys first, with links", () => {
        const items = buildWatchItems({
            blockedUsers: 2,
            failedEmails: pagedCount(100, true),
            blockedSites: pagedCount(1, false),
            providersWithoutKey: ["siliconflow", "openrouter"],
            failedImages: 3,
        });
        expect(items.map((i) => i.key)).toEqual(["keys", "emails", "users", "sites", "images"]);
        expect(items[0]).toMatchObject({ count: 2, names: ["openrouter", "siliconflow"], href: "/admin/models" });
        expect(items[1]).toMatchObject({ count: 100, more: true, href: "/admin/records?tab=emails" });
        expect(items[2].href).toBe("/admin/users?blocked=true");
        expect(items[4].href).toBeUndefined();
    });

    it("skips sources that did not load", () => {
        expect(buildWatchItems({ blockedUsers: 0, failedEmails: null, blockedSites: null, providersWithoutKey: null, failedImages: null })).toEqual([]);
    });
});
