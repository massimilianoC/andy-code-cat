import { describe, expect, it } from "vitest";
import { applyAndyRuntime, readAndyRuntimeConfig } from "../andyRuntime";
import { ANDY_ANALYTICS_SOURCE, siteEventSchema, siteEventsPath } from "../andyAnalytics";

const PLAIN = "<!doctype html><html><head><title>x</title></head><body><h1>Hi</h1></body></html>";

describe("analytics runtime module", () => {
    it("is never picked from the document, only when publish forces it with its endpoint", () => {
        expect(applyAndyRuntime(PLAIN, { delivery: "external-files", forms: null }).plan).toBeNull();
        const preview = applyAndyRuntime(PLAIN.replace("Hi", "analytics Andy.analytics"), { delivery: "inline-preview", forms: null });
        expect(preview.plan).toBeNull();

        const published = applyAndyRuntime(PLAIN, {
            delivery: "external-files",
            forms: null,
            force: ["analytics"],
            analytics: { endpoint: siteEventsPath("abc12345") },
        });
        expect(published.plan?.modules.map((module) => module.id)).toEqual(["core", "analytics"]);
        expect(readAndyRuntimeConfig(published.html)?.analytics).toEqual({ endpoint: "/p/abc12345/_pf/events" });
        expect(Object.keys(published.files)).toHaveLength(1);
    });

    it("is valid JavaScript as a module body", () => {
        expect(() => new Function("core", "Andy", ANDY_ANALYTICS_SOURCE)).not.toThrow();
    });

    it("accepts only the bounded event shapes", () => {
        expect(siteEventSchema.safeParse({ t: "page", p: "menu" }).success).toBe(true);
        expect(siteEventSchema.safeParse({ t: "form", s: "stored" }).success).toBe(true);
        expect(siteEventSchema.safeParse({ t: "error", m: "x is not defined", f: "script.js", l: 12 }).success).toBe(true);
        expect(siteEventSchema.safeParse({ t: "page", p: "menu", email: "a@b.it" }).success).toBe(false);
        expect(siteEventSchema.safeParse({ t: "form", s: "ada@example.com" }).success).toBe(false);
        expect(siteEventSchema.safeParse({ t: "error", m: "x".repeat(500) }).success).toBe(false);
    });
});
