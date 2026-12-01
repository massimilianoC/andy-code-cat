import { describe, expect, it } from "vitest";
import { MAX_REFERRERS, SiteVisitCounter, referrerDomain, visitPath } from "../SiteVisitCounter";
import { SiteVisitReport } from "../SiteVisitReport";
import type { SiteVisitDay, SiteVisitIncrement } from "../../../domain/analytics/SiteVisits";

const CHROME = "Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/131 Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Mobile/15E148 Safari/604.1";
const site = { ownerUserId: "o", projectId: "p", publishId: "abc123", path: "/", host: "demo.example.test" };

function counter(now: () => Date) {
    const flushed: SiteVisitIncrement[][] = [];
    const instance = new SiteVisitCounter({ repository: { apply: async (batch) => { flushed.push(batch); } }, appHosts: ["app.example.test"], now });
    return { instance, flushed };
}

describe("SiteVisitCounter", () => {
    it("counts views and daily unique visitors, devices and referring domains; skips bots", async () => {
        const { instance, flushed } = counter(() => new Date("2026-12-01T10:00:00Z"));
        instance.count({ ...site, ip: "1.1.1.1", userAgent: CHROME, referrer: "https://www.google.com/search?q=x" });
        instance.count({ ...site, ip: "1.1.1.1", userAgent: CHROME, referrer: "https://demo.example.test/#menu" });
        instance.count({ ...site, ip: "2.2.2.2", userAgent: IPHONE });
        instance.count({ ...site, ip: "3.3.3.3", userAgent: "Googlebot/2.1" });
        instance.count({ ...site, ip: "4.4.4.4", userAgent: "" });
        expect(await instance.flush()).toBe(1);
        expect(flushed[0]![0]).toMatchObject({
            projectId: "p", publishId: "abc123", day: "2026-12-01", path: "/",
            views: 3, internalViews: 0, uniques: 2, ips: 2, returning: 1, devices: { mobile: 1, desktop: 2 },
            referrers: { "www.google.com": 1, site: 1, direct: 1 },
        });
        // Nothing that identifies a visitor leaves the counter.
        expect(JSON.stringify(flushed)).not.toMatch(/1\.1\.1\.1|2\.2\.2\.2|Chrome|iPhone/);
        expect(await instance.flush()).toBe(0);
    });

    it("counts views from the owner's own network as internal, outside visitors, sources and devices", async () => {
        const { instance, flushed } = counter(() => new Date("2026-12-01T10:00:00Z"));
        instance.rememberOwnerNetwork("o", "9.9.9.9");
        instance.rememberOwnerNetwork("someone-else", "1.1.1.1");
        instance.count({ ...site, ip: "9.9.9.9", userAgent: CHROME, referrer: "https://app.example.test/workspace/p" });
        instance.count({ ...site, ip: "9.9.9.9", userAgent: IPHONE });
        // Another owner's network is not this owner's: an external visitor.
        instance.count({ ...site, ip: "1.1.1.1", userAgent: CHROME, referrer: "https://app.example.test/" });
        instance.count({ ...site, ip: "1.1.1.1", userAgent: IPHONE });
        await instance.flush();
        expect(flushed[0]![0]).toMatchObject({
            views: 4, internalViews: 2, uniques: 2, ips: 1, returning: 0,
            referrers: { app: 1, direct: 1 }, devices: { mobile: 1, desktop: 1 },
        });
        expect(JSON.stringify(flushed)).not.toMatch(/9\.9\.9\.9|1\.1\.1\.1/);
    });

    it("forgets owner networks at the day change, like visitors", async () => {
        let now = new Date("2026-12-01T23:59:00Z");
        const { instance, flushed } = counter(() => now);
        instance.rememberOwnerNetwork("o", "9.9.9.9");
        now = new Date("2026-12-02T00:01:00Z");
        instance.count({ ...site, ip: "9.9.9.9", userAgent: CHROME });
        await instance.flush();
        expect(flushed[0]![0]).toMatchObject({ views: 1, internalViews: 0, uniques: 1 });
    });

    it("forgets every visitor at the day change: the same person counts again the next day", async () => {
        let now = new Date("2026-12-01T23:59:00Z");
        const { instance, flushed } = counter(() => now);
        instance.count({ ...site, ip: "1.1.1.1", userAgent: CHROME });
        instance.count({ ...site, ip: "1.1.1.1", userAgent: CHROME });
        expect(instance.rememberedVisitors).toBe(1);
        now = new Date("2026-12-02T00:01:00Z");
        instance.count({ ...site, ip: "1.1.1.1", userAgent: CHROME });
        expect(instance.rememberedVisitors).toBe(1);
        await instance.flush();
        const byDay = Object.fromEntries(flushed[0]!.map((entry) => [entry.day, [entry.views, entry.uniques]]));
        expect(byDay).toEqual({ "2026-12-01": [2, 1], "2026-12-02": [1, 1] });
    });

    it("keeps at most 20 referring domains per page and day, the rest as other", async () => {
        const { instance, flushed } = counter(() => new Date("2026-12-01T10:00:00Z"));
        for (let i = 0; i < MAX_REFERRERS + 5; i += 1) instance.count({ ...site, ip: `10.0.0.${i}`, userAgent: CHROME, referrer: `https://site${i}.test/` });
        await instance.flush();
        const referrers = flushed[0]![0]!.referrers;
        expect(Object.keys(referrers)).toHaveLength(MAX_REFERRERS + 1);
        expect(referrers.other).toBe(5);
    });

    it("keeps the counts when a flush fails, for the next one", async () => {
        let fail = true;
        const applied: SiteVisitIncrement[][] = [];
        const instance = new SiteVisitCounter({
            repository: { apply: async (batch) => { if (fail) throw new Error("db down"); applied.push(batch); } },
            now: () => new Date("2026-12-01T10:00:00Z"),
        });
        instance.count({ ...site, ip: "1.1.1.1", userAgent: CHROME });
        await expect(instance.flush()).rejects.toThrow("db down");
        instance.count({ ...site, ip: "2.2.2.2", userAgent: CHROME });
        fail = false;
        await instance.flush();
        expect(applied[0]![0]).toMatchObject({ views: 2, uniques: 2 });
    });

    it("reduces referrers to a domain and paths to their path", () => {
        expect(referrerDomain("https://Example.COM/a?b", "site.test")).toBe("example.com");
        expect(referrerDomain("https://site.test/x", "site.test:8443")).toBe("site");
        expect(referrerDomain("https://app.test/workspace", "site.test", ["app.test"])).toBe("app");
        expect(referrerDomain("javascript:alert(1)", "site.test")).toBe("direct");
        expect(referrerDomain("not a url", undefined)).toBe("direct");
        expect(visitPath("/menu?utm=x#y")).toBe("/menu");
    });
});

describe("SiteVisitReport", () => {
    const docs: SiteVisitDay[] = [
        { projectId: "p", publishId: "a", day: "2026-11-30", path: "/", views: 6, internalViews: 1, uniques: 3, ips: 2, returning: 1, referrers: { direct: 4, "x.test": 1 }, devices: { mobile: 2, desktop: 3 } },
        { projectId: "p", publishId: "a", day: "2026-12-01", path: "/", views: 2, internalViews: 0, uniques: 2, ips: 2, returning: 0, referrers: { "x.test": 2 }, devices: { mobile: 1, desktop: 1 } },
    ];

    it("fills every day of the range and sums totals, referrers and paths", async () => {
        const asked: Array<[string, string]> = [];
        const report = new SiteVisitReport({
            repository: { listForProject: async (_scope, from, to) => { asked.push([from, to]); return docs; } },
            now: () => new Date("2026-12-01T12:00:00Z"),
        });
        const result = await report.execute({ ownerUserId: "o", projectId: "p" }, { from: "2026-11-29", to: "2026-12-01" });
        expect(asked).toEqual([["2026-11-29", "2026-12-01"]]);
        expect(result.days).toEqual([
            { day: "2026-11-29", views: 0, internalViews: 0, uniques: 0 },
            { day: "2026-11-30", views: 6, internalViews: 1, uniques: 3 },
            { day: "2026-12-01", views: 2, internalViews: 0, uniques: 2 },
        ]);
        expect(result.totals).toEqual({ views: 8, internalViews: 1, uniques: 5, ips: 4, returning: 1, mobile: 3, desktop: 4 });
        expect(result.referrers).toEqual([{ domain: "direct", views: 4 }, { domain: "x.test", views: 3 }]);
        expect(result.paths).toEqual([{ path: "/", views: 8 }]);
    });

    it("defaults to the last 30 days and refuses an inverted or too long range", async () => {
        const report = new SiteVisitReport({ repository: { listForProject: async () => [] }, now: () => new Date("2026-12-01T12:00:00Z") });
        const result = await report.execute({ ownerUserId: "o", projectId: "p" }, {});
        expect([result.from, result.to, result.days.length]).toEqual(["2026-11-02", "2026-12-01", 30]);
        await expect(report.execute({ ownerUserId: "o", projectId: "p" }, { from: "2026-12-02", to: "2026-12-01" })).rejects.toMatchObject({ statusCode: 400 });
        await expect(report.execute({ ownerUserId: "o", projectId: "p" }, { from: "2025-01-01", to: "2026-12-01" })).rejects.toMatchObject({ statusCode: 400 });
    });
});
