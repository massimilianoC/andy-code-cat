import { describe, expect, it } from "vitest";
import type { EmailDailyQuotaDto } from "@andy-code-cat/contracts";
import { emailQuotaState, emailQuotaWatch, parseDailyCap } from "../emailQuota";
import { buildWatchItems } from "../overviewWatch";

function quota(total: number, extra: Partial<EmailDailyQuotaDto> = {}): EmailDailyQuotaDto {
    return {
        day: "2026-12-09", timeZone: "Europe/Rome", cap: 90, capSource: "default",
        limits: { critical: 90, transactional: 70, bulk: 50 },
        sent: { total, critical: 0, transactional: total, bulk: 0 },
        queued: { critical: 0, transactional: 2, bulk: 5 },
        criticalHeld: 0, resetsAt: "2026-12-09T23:00:00.000Z",
        ...extra,
    };
}

describe("daily e-mail cap, superadmin view", () => {
    it("names the state of the day from the limits", () => {
        expect(emailQuotaState(quota(0))).toBe("open");
        expect(emailQuotaState(quota(50))).toBe("bulkPaused");
        expect(emailQuotaState(quota(70))).toBe("criticalOnly");
        expect(emailQuotaState(quota(90))).toBe("full");
    });

    it("accepts a whole number 0–100000 as the cap", () => {
        expect(parseDailyCap(" 80 ")).toBe(80);
        expect(parseDailyCap("0")).toBe(0);
        expect(parseDailyCap("100000")).toBe(100000);
        expect(parseDailyCap("100001")).toBeNull();
        expect(parseDailyCap("-1")).toBeNull();
        expect(parseDailyCap("7.5")).toBeNull();
        expect(parseDailyCap("")).toBeNull();
    });

    it("puts held critical mail first in Da guardare, and a full day with its queue", () => {
        const held = emailQuotaWatch(quota(90, { criticalHeld: 2, queued: { critical: 2, transactional: 2, bulk: 5 } }));
        expect(held).toEqual({ criticalHeld: 2, full: true, queued: 9 });
        const items = buildWatchItems({ blockedUsers: 1, providersWithoutKey: ["x"], emailQuota: held });
        expect(items.map((item) => item.key)).toEqual(["emailCritical", "keys", "emailCap", "users"]);
        expect(items[0]).toMatchObject({ count: 2, href: "/admin/records?tab=emails" });
        expect(items[2]).toMatchObject({ count: 9 });
    });

    it("says nothing while the day is not full and nothing critical was held", () => {
        expect(buildWatchItems({ blockedUsers: 0, emailQuota: emailQuotaWatch(quota(70)) })).toEqual([]);
        expect(buildWatchItems({ blockedUsers: 0, emailQuota: emailQuotaWatch(quota(90, { queued: { critical: 0, transactional: 0, bulk: 0 } })) })).toEqual([]);
    });
});
