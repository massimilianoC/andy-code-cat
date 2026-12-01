import { describe, expect, it } from "vitest";
import { MAX_EVENT_ERRORS, SiteEventCounter } from "../SiteEventCounter";
import { SiteEventReport } from "../SiteEventReport";
import type { SiteEventDay, SiteEventIncrement } from "../../../domain/analytics/SiteEvents";

const site = { ownerUserId: "o", projectId: "p", publishId: "abc123" };
const now = () => new Date("2026-12-01T10:00:00Z");

function counter() {
    const flushed: SiteEventIncrement[][] = [];
    return { flushed, instance: new SiteEventCounter({ repository: { apply: async (batch) => { flushed.push(batch); } }, now }) };
}

describe("SiteEventCounter", () => {
    it("counts pages and forms of visitors, errors and refusals of everyone", async () => {
        const { flushed, instance } = counter();
        instance.count({ t: "page", p: "menu" }, { ...site, internal: false });
        instance.count({ t: "page", p: "menu" }, { ...site, internal: true });
        instance.count({ t: "form", s: "stored" }, { ...site, internal: false });
        instance.count({ t: "form", s: "failed" }, { ...site, internal: true });
        instance.count({ t: "error", m: "x is not defined", f: "script.js", l: 3 }, { ...site, internal: true });
        instance.count({ t: "error", m: "x is not defined", f: "script.js", l: 3 }, { ...site, internal: false });
        instance.count({ t: "refused", c: "data.DATA_UNAVAILABLE" }, { ...site, internal: false });
        await instance.flush();
        const entry = flushed[0]![0]!;
        expect(entry).toMatchObject({ day: "2026-12-01", pages: { menu: 1 }, forms: { stored: 1, failed: 0 }, refused: { "data.DATA_UNAVAILABLE": 1 } });
        expect(Object.values(entry.errors)).toEqual([{ message: "x is not defined", file: "script.js", line: 3, count: 2 }]);
    });

    it("keeps at most 30 distinct errors a day", async () => {
        const { flushed, instance } = counter();
        for (let i = 0; i < MAX_EVENT_ERRORS + 5; i += 1) instance.count({ t: "error", m: `e${i}` }, { ...site, internal: false });
        await instance.flush();
        expect(Object.keys(flushed[0]![0]!.errors)).toHaveLength(MAX_EVENT_ERRORS);
    });
});

describe("SiteEventReport", () => {
    it("sums pages, forms, refusals and errors over the days, most frequent first", async () => {
        const days: SiteEventDay[] = [
            { projectId: "p", publishId: "a", day: "2026-11-30", pages: { home: 3, menu: 1 }, forms: { stored: 1, failed: 0 }, refused: {}, errors: { k: { message: "boom", file: "script.js", line: 9, count: 2 } } },
            { projectId: "p", publishId: "a", day: "2026-12-01", pages: { menu: 4 }, forms: { stored: 2, failed: 1 }, refused: { "x.Y": 1 }, errors: { k: { message: "boom", file: "script.js", line: 9, count: 1 } } },
        ];
        const report = await new SiteEventReport({ repository: { listForProject: async () => days }, now }).execute({ ownerUserId: "o", projectId: "p" }, {});
        expect(report.pages).toEqual([{ page: "menu", views: 5 }, { page: "home", views: 3 }]);
        expect(report.forms).toEqual({ stored: 3, failed: 1 });
        expect(report.refused).toEqual([{ code: "x.Y", count: 1 }]);
        expect(report.errors).toEqual([{ message: "boom", file: "script.js", line: 9, count: 3, lastDay: "2026-12-01" }]);
        expect([report.from, report.to]).toEqual(["2026-11-02", "2026-12-01"]);
    });
});
