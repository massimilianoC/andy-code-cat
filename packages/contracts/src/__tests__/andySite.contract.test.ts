import { describe, expect, it } from "vitest";
import { applyAndyRuntime, resolveAndyRuntimePlan, stripAndyRuntime } from "../andyRuntime";
import { ANDY_ERROR_CODES } from "../andyRuntimeErrors";
import { ANDY_SITE_PROMPT_BLOCK, ANDY_SITE_SOURCE, addSitePageAnchors, stripSitePageAnchors } from "../andySite";
import { runtimePlanSchema } from "../runtimePlan";

const PAGES_HTML = [
    "<!doctype html><html lang=\"it\"><head><title>Studio</title></head><body>",
    "<header><button data-andy-menu-toggle aria-controls='site-menu'>Menu</button>",
    "<nav id='site-menu'><a href='#/home'>Home</a> <a href='#/servizi'>Servizi</a></nav></header>",
    "<main><section data-andy-page='home'><h1>Studio</h1></section>",
    "<section class=\"x\" data-andy-page=\"servizi\" data-andy-title=\"Servizi\"><h2>Servizi</h2></section></main>",
    "</body></html>",
].join("");

describe("Andy.site — registry and delivery", () => {
    it("is in the plan when the markup carries a page or menu marker, and only then", () => {
        const plan = resolveAndyRuntimePlan({ sources: [PAGES_HTML] })!;
        expect(plan.modules.map((m) => m.id)).toEqual(["core", "site"]);
        expect(plan.capabilities).toEqual([{ id: "site" }]);
        expect(runtimePlanSchema.parse(plan)).toEqual(plan);
        expect(resolveAndyRuntimePlan({ sources: ["<button data-andy-menu-toggle aria-controls='m'></button><nav id='m'></nav>"] })!.modules.map((m) => m.id))
            .toEqual(["core", "site"]);
        expect(resolveAndyRuntimePlan({ sources: ["<main><section id='home'><a href='#home'>x</a></section></main>"] })).toBeNull();
    });

    it("adds one anchor per page for preview, publish and ZIP, none in the workspace reference", () => {
        for (const delivery of ["inline-preview", "external-files"] as const) {
            const html = applyAndyRuntime(PAGES_HTML, { delivery }).html;
            expect(html).toContain("<section data-andy-page='home'><a data-andy-anchor id=\"/home\"></a><h1>");
            expect(html).toContain("data-andy-title=\"Servizi\"><a data-andy-anchor id=\"/servizi\"></a><h2>");
            expect(stripAndyRuntime(html)).toBe(PAGES_HTML);
        }
        const reference = applyAndyRuntime(PAGES_HTML, { delivery: "reference" }).html;
        expect(reference).not.toContain("data-andy-anchor");
        expect(stripAndyRuntime(reference)).toBe(PAGES_HTML);
    });

    it("never anchors an invalid id and removes exactly what it added", () => {
        const html = "<section data-andy-page='Bad Id'></section><section data-andy-page=ok-1></section><div data-andy-page-x='y'></div>";
        const anchored = addSitePageAnchors(html);
        expect(anchored).toBe("<section data-andy-page='Bad Id'></section><section data-andy-page=ok-1><a data-andy-anchor id=\"/ok-1\"></a></section><div data-andy-page-x='y'></div>");
        expect(stripSitePageAnchors(anchored)).toBe(html);
        // Re-delivering a delivered document does not stack anchors.
        const once = applyAndyRuntime(PAGES_HTML, { delivery: "inline-preview" }).html;
        expect(applyAndyRuntime(once, { delivery: "inline-preview" }).html).toBe(once);
    });

    it("ships a module that parses and refuses only with codes from the closed list", () => {
        expect(() => new Function("core", "Andy", ANDY_SITE_SOURCE)).not.toThrow();
        const codes = [...ANDY_SITE_SOURCE.matchAll(/"(SITE_[A-Z_]+)"/g)].map((m) => m[1]!);
        expect(codes.length).toBeGreaterThan(0);
        for (const code of codes) expect(ANDY_ERROR_CODES).toContain(code);
    });

    it("teaches the markers in a short block that writes no routing", () => {
        expect(ANDY_SITE_PROMPT_BLOCK).toContain("data-andy-page='id'");
        expect(ANDY_SITE_PROMPT_BLOCK).toContain("<a href='#/id'>");
        expect(ANDY_SITE_PROMPT_BLOCK).toContain("data-andy-menu-toggle");
        expect(ANDY_SITE_PROMPT_BLOCK).toMatch(/write no routing/);
        expect(ANDY_SITE_PROMPT_BLOCK.length).toBeLessThan(1000);
    });
});
