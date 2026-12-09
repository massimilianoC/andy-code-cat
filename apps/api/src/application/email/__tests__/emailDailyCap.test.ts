import { describe, expect, it } from "vitest";
import { EMAIL_PRIORITIES, EMAIL_TYPES } from "@andy-code-cat/contracts";
import {
    emailCapDay,
    emailDailyLimits,
    emailTierReserve,
    nextEmailCapDayStart,
    resolveEmailSendingSettings,
    sendablePriorities,
} from "../emailDailyCap";
import { EMAIL_PRIORITY_RANK, emailPriorityOf, emailPriorityOfRank } from "../../../domain/email/emailPriority";

describe("e-mail priority of every kind", () => {
    it("gives each kind the platform queues an explicit priority", () => {
        for (const type of EMAIL_TYPES) expect(EMAIL_PRIORITIES, `kind ${type} is unmapped`).toContain(emailPriorityOf(type));
    });

    it("refuses a kind without priority instead of guessing one", () => {
        expect(() => emailPriorityOf("newsletter" as never)).toThrow(/without priority/);
    });

    it("ranks critical first, bulk last, both ways", () => {
        expect(EMAIL_PRIORITY_RANK).toEqual({ critical: 0, transactional: 1, bulk: 2 });
        for (const priority of EMAIL_PRIORITIES) expect(emailPriorityOfRank(EMAIL_PRIORITY_RANK[priority])).toBe(priority);
        expect(emailPriorityOfRank(3)).toBeUndefined();
    });
});

describe("daily limits and reserves", () => {
    it("keeps the last 20 of the default 90 for critical, the 20 before for transactional", () => {
        expect(emailDailyLimits(90)).toEqual({ critical: 90, transactional: 70, bulk: 50 });
    });

    it("scales the reserve down for a small cap and caps it at 20 for a large one", () => {
        expect(emailTierReserve(10)).toBe(2);
        expect(emailDailyLimits(10)).toEqual({ critical: 10, transactional: 8, bulk: 6 });
        expect(emailDailyLimits(3)).toEqual({ critical: 3, transactional: 3, bulk: 3 });
        expect(emailDailyLimits(1000)).toEqual({ critical: 1000, transactional: 980, bulk: 960 });
    });

    it("stops bulk first, then transactional, then everything at the cap", () => {
        const limits = emailDailyLimits(90);
        expect(sendablePriorities(0, limits)).toEqual(["critical", "transactional", "bulk"]);
        expect(sendablePriorities(49, limits)).toEqual(["critical", "transactional", "bulk"]);
        expect(sendablePriorities(50, limits)).toEqual(["critical", "transactional"]);
        expect(sendablePriorities(69, limits)).toEqual(["critical", "transactional"]);
        expect(sendablePriorities(70, limits)).toEqual(["critical"]);
        expect(sendablePriorities(89, limits)).toEqual(["critical"]);
        expect(sendablePriorities(90, limits)).toEqual([]);
        expect(sendablePriorities(120, limits)).toEqual([]);
    });
});

describe("cap setting", () => {
    it("takes the default when absent or 0, the saved value otherwise", () => {
        expect(resolveEmailSendingSettings(null)).toEqual({ dailyCap: 90, source: "default" });
        expect(resolveEmailSendingSettings({})).toEqual({ dailyCap: 90, source: "default" });
        expect(resolveEmailSendingSettings({ email: { dailyCap: 0 } })).toEqual({ dailyCap: 90, source: "default" });
        expect(resolveEmailSendingSettings({ email: { dailyCap: 60 } })).toEqual({ dailyCap: 60, source: "config" });
    });
});

describe("Europe/Rome day", () => {
    it("changes day at local midnight, winter and summer", () => {
        expect(emailCapDay(new Date("2026-12-09T22:59:59.999Z"))).toBe("2026-12-09");
        expect(emailCapDay(new Date("2026-12-09T23:00:00.000Z"))).toBe("2026-12-10");
        expect(emailCapDay(new Date("2026-07-01T21:59:59.999Z"))).toBe("2026-07-01");
        expect(emailCapDay(new Date("2026-07-01T22:00:00.000Z"))).toBe("2026-07-02");
        expect(emailCapDay(new Date("2026-12-31T23:30:00.000Z"))).toBe("2027-01-01");
    });

    it("resets at the next local midnight, across the clock changes", () => {
        const next = (iso: string) => nextEmailCapDayStart(new Date(iso)).toISOString();
        expect(next("2026-12-09T10:00:00.000Z")).toBe("2026-12-09T23:00:00.000Z");
        expect(next("2026-12-09T23:00:00.000Z")).toBe("2026-12-10T23:00:00.000Z");
        expect(next("2026-12-09T22:59:59.000Z")).toBe("2026-12-09T23:00:00.000Z");
        // Summer time starts on 29 March 2026 and ends on 25 October 2026.
        expect(next("2026-03-28T12:00:00.000Z")).toBe("2026-03-28T23:00:00.000Z");
        expect(next("2026-03-29T12:00:00.000Z")).toBe("2026-03-29T22:00:00.000Z");
        expect(next("2026-10-24T12:00:00.000Z")).toBe("2026-10-24T22:00:00.000Z");
        expect(next("2026-10-25T12:00:00.000Z")).toBe("2026-10-25T23:00:00.000Z");
        expect(next("2026-12-31T12:00:00.000Z")).toBe("2026-12-31T23:00:00.000Z");
    });
});
