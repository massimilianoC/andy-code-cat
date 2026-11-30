import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
    ANDY_MODULE_IDS, ANDY_RUNTIME_MODULES, applyAndyRuntime, buildAndyRuntimeBundle, readAndyRuntimeConfig, resolveAndyRuntimePlan,
    stripAndyRuntime, type AndyFormsRuntimeConfig,
} from "../andyRuntime";
import { ANDY_ERROR_CODES } from "../andyRuntimeErrors";
import { runtimePlanSchema } from "../runtimePlan";
import { sha256Hex } from "../sha256";

const GAME_HTML = "<!doctype html><html><head><title>x</title><script>AndyArcade.configure({});</script></head><body><canvas></canvas></body></html>";
const SITE_HTML = "<!doctype html><html lang=\"it\"><head><title>Sito</title></head><body><main><div data-andy-form=\"contact\"></div></main></body></html>";
const capture: AndyFormsRuntimeConfig = {
    enabled: true,
    mode: "capture",
    submitUrls: { contact: "/p/ab12cd34/_pf/forms/contact/submit" },
    definitions: [{ id: "contact", title: "Contatti", fields: [{ id: "email", type: "email", label: "Email \"<b>\" & co" }] }],
};

/** A browser just large enough for the core: a script tag carrying the config, events, timers. */
function runBundle(source: string, options: { config?: string | null; framed?: boolean } = {}) {
    const events: Array<{ type: string; detail: unknown }> = [];
    const script = { getAttribute: (name: string) => (name === "data-andy-config" ? options.config ?? null : null) };
    const document = {
        currentScript: script,
        readyState: "complete",
        documentElement: { lang: "it" },
        body: { appendChild() { /* splash, controls */ } },
        head: {},
        createElement: () => ({ style: {}, setAttribute() { /* */ }, appendChild() { /* */ }, addEventListener() { /* */ } }),
        addEventListener() { /* */ },
        querySelectorAll: () => [],
        dispatchEvent(event: { type: string; detail: unknown }) { events.push({ type: event.type, detail: event.detail }); return true; },
    };
    const window: Record<string, unknown> = {
        addEventListener() { /* */ },
        matchMedia: () => ({ matches: false }),
        innerWidth: 800,
        innerHeight: 600,
    };
    window.parent = options.framed ? { postMessage() { /* */ } } : window;
    new Function("window", "document", "navigator", "KeyboardEvent", source)(window, document, { maxTouchPoints: 0 }, class {});
    return { window, events };
}

describe("sha256Hex", () => {
    it("matches node:crypto, multibyte text included", () => {
        for (const text of ["", "abc", "x".repeat(1000), "città è più — 🎮", buildAndyRuntimeBundle(["arcade"]).source]) {
            expect(sha256Hex(text)).toBe(createHash("sha256").update(text, "utf8").digest("hex"));
        }
    });
});

describe("resolveAndyRuntimePlan", () => {
    it("returns no plan when the document uses no platform capability", () => {
        expect(resolveAndyRuntimePlan({ sources: ["<html><head></head><body>Hi</body></html>", "console.log(1)"] })).toBeNull();
        expect(resolveAndyRuntimePlan({ sources: [SITE_HTML], forms: { ...capture, enabled: false } })).toBeNull();
    });

    it("activates the Arcade by reference, in html or js, or because the shell forces it", () => {
        const byHtml = resolveAndyRuntimePlan({ sources: [GAME_HTML] })!;
        expect(byHtml.modules.map((module) => module.id)).toEqual(["core", "arcade", "kit-transport"]);
        expect(byHtml.capabilities).toEqual([{ id: "arcade", activation: "reference" }]);
        expect(resolveAndyRuntimePlan({ sources: ["<canvas></canvas>", "if (window.Andy && Andy.arcade) Andy.arcade.fit(c, 320, 240);"] })!.modules.map((m) => m.id))
            .toEqual(["core", "arcade", "kit-transport"]);
        const forced = resolveAndyRuntimePlan({ sources: ["<canvas></canvas>"], force: ["arcade"] })!;
        expect(forced.capabilities).toEqual([{ id: "arcade", activation: "forced" }]);
        expect(runtimePlanSchema.parse(forced)).toEqual(forced);
    });

    it("loads the form modules of the configured mode only", () => {
        expect(resolveAndyRuntimePlan({ sources: [SITE_HTML], forms: capture })!.modules.map((m) => m.id)).toEqual(["core", "forms-ui", "forms-capture", "kit-transport"]);
        expect(resolveAndyRuntimePlan({ sources: [SITE_HTML], forms: { ...capture, mode: "mailto" } })!.modules.map((m) => m.id)).toEqual(["core", "forms-ui", "forms-mailto"]);
        expect(() => resolveAndyRuntimePlan({ sources: [SITE_HTML], forms: { ...capture, mode: "relay" as never } })).toThrow("Unsupported form runtime mode 'relay'");
    });

    it("does not read the platform's own code as a reference", () => {
        const delivered = applyAndyRuntime(SITE_HTML, { forms: capture, force: ["arcade"], delivery: "inline-preview" }).html;
        expect(delivered).toContain("AndyArcade");
        expect(resolveAndyRuntimePlan({ sources: [delivered] })).toBeNull();
    });
});

describe("buildAndyRuntimeBundle", () => {
    it("is content-addressed and deterministic, dependencies first", () => {
        const one = buildAndyRuntimeBundle(["forms-capture", "arcade"]);
        const two = buildAndyRuntimeBundle(["arcade", "forms-capture", "forms-ui"]);
        expect(one).toEqual(two);
        expect(one.fileName).toBe(`pf-runtime.${one.sha256.slice(0, 12)}.js`);
        expect(one.sha256).toBe(createHash("sha256").update(one.source).digest("hex"));
        expect(one.source.indexOf("id: \"forms-ui\"")).toBeLessThan(one.source.indexOf("core.registerAdapter(\"capture\""));
        expect(() => new Function(one.source)).not.toThrow();
    });

    it("keeps every module within its weight budget", () => {
        for (const module of ANDY_RUNTIME_MODULES) {
            expect(Buffer.byteLength(module.source, "utf8"), module.id).toBeLessThanOrEqual(module.budgetBytes);
        }
        expect(ANDY_RUNTIME_MODULES.map((module) => module.id)).toEqual([...ANDY_MODULE_IDS]);
    });
});

describe("applyAndyRuntime — the one injection point", () => {
    it("inserts one tag right after <head>, never in <header>, and strips back to the input", () => {
        const html = "<!doctype html><html><head>\n<title>x</title></head><body><header>AndyArcade</header></body></html>";
        const delivered = applyAndyRuntime(html, { delivery: "inline-preview" });
        expect(delivered.html.indexOf("<script data-andy-runtime=")).toBe(html.indexOf("<head>") + "<head>".length);
        expect(delivered.html.match(/data-andy-runtime=/g)).toHaveLength(1);
        expect(stripAndyRuntime(delivered.html)).toBe(html);
        expect(applyAndyRuntime(delivered.html, { delivery: "inline-preview" }).html).toBe(delivered.html);
        expect(applyAndyRuntime("<canvas></canvas><script>AndyArcade.fit()</script>", { delivery: "inline-preview" }).html.startsWith("<script data-andy-runtime=")).toBe(true);
    });

    it("leaves a document that needs nothing byte-for-byte unchanged", () => {
        const html = "<!doctype html><html><head><title>x</title></head><body><a href=\"#\">x</a></body></html>";
        expect(applyAndyRuntime(html, { forms: null, delivery: "external-files" })).toEqual({ html, plan: null, files: {} });
    });

    it("delivers a file for publish and ZIP, with no platform inline script", () => {
        const delivered = applyAndyRuntime(SITE_HTML, { forms: capture, delivery: "external-files" });
        const fileName = delivered.plan!.bundle.fileName;
        expect(Object.keys(delivered.files)).toEqual([fileName]);
        expect(delivered.html).toContain(`<script src="${fileName}" data-andy-runtime=`);
        const platformTags = delivered.html.match(/<script\b[^>]*data-andy-runtime[^>]*>([\s\S]*?)<\/script>/g)!;
        expect(platformTags).toHaveLength(1);
        expect(platformTags[0]).toMatch(/><\/script>$/);
    });

    it("carries the config in an attribute and reads it back intact", () => {
        const delivered = applyAndyRuntime(SITE_HTML, { forms: capture, delivery: "external-files" });
        expect(readAndyRuntimeConfig(delivered.html)).toEqual({ version: "andy-config-v1", forms: capture });
        expect(delivered.html).not.toMatch(/data-andy-config="[^"]*<b>/);
    });

    it("replaces legacy platform tags instead of stacking a second runtime", () => {
        const legacy = "<!doctype html><html><head><script data-andy-arcade-runtime=\"v4\">(function(){})()</script></head><body>"
            + "<div data-pf-form-id='contact'></div>\n<script data-pf-runtime-module='runtime-core' src='pf-runtime-core.v1.js?v=1'></script>\n"
            + "<script>AndyArcade.configure({})</script></body></html>";
        const delivered = applyAndyRuntime(legacy, { delivery: "inline-preview" }).html;
        expect(delivered).not.toContain("data-andy-arcade-runtime");
        expect(delivered).not.toContain("data-pf-runtime-module");
        expect(delivered.match(/data-andy-runtime=/g)).toHaveLength(1);
    });

    it("answers the workspace with a reference tag the browser fills in", () => {
        const reference = applyAndyRuntime(GAME_HTML, { delivery: "reference" });
        expect(reference.html).toMatch(/<head><script data-andy-runtime="[a-f0-9]{12}" data-andy-modules="core,arcade,kit-transport"><\/script><title>/);
        expect(reference.files).toEqual({});
        const filled = applyAndyRuntime(reference.html, { delivery: "inline-preview" });
        expect(filled).toEqual(applyAndyRuntime(GAME_HTML, { delivery: "inline-preview" }));
        const form = applyAndyRuntime(SITE_HTML, { forms: capture, delivery: "reference" });
        expect(applyAndyRuntime(form.html, { delivery: "inline-preview" }).plan).toEqual(form.plan);
    });

    it("gives the web the same plan the API computed (plan parity across deliveries)", () => {
        const html = SITE_HTML.replace("</body>", "<script>if (window.AndyArcade) AndyArcade.vibrate(10)</script></body>");
        const apiPreview = applyAndyRuntime(html, { forms: capture, delivery: "inline-preview" });
        const apiReadView = applyAndyRuntime(html, { forms: capture, delivery: "reference" });
        const publish = applyAndyRuntime(html, { forms: capture, delivery: "external-files" });
        const zip = applyAndyRuntime(html, { forms: { ...capture, submitUrls: null }, delivery: "external-files" });
        // The web receives the API's preview and re-applies with the config the document carries.
        const webPreview = applyAndyRuntime(apiPreview.html, { delivery: "inline-preview" });
        expect(webPreview.plan).toEqual(apiPreview.plan);
        expect(publish.plan).toEqual(apiPreview.plan);
        expect(zip.plan).toEqual(apiPreview.plan);
        expect(webPreview.html).toBe(apiPreview.html);
        expect(applyAndyRuntime(apiReadView.html, { delivery: "inline-preview" }).html).toBe(apiPreview.html);
    });
});

describe("window.Andy core", () => {
    it("exposes a frozen Andy with Andy.arcade === AndyArcade and the modules it carries", () => {
        const { window } = runBundle(buildAndyRuntimeBundle(["arcade"]).source, { framed: true });
        const Andy = window.Andy as { arcade: unknown; modules: string[]; version: number };
        expect(Andy.arcade).toBe(window.AndyArcade);
        expect(Andy.modules).toEqual(["core", "arcade"]);
        expect(Object.isFrozen(Andy)).toBe(true);
        expect(Object.isFrozen(window.AndyArcade)).toBe(true);
    });

    it("rejects every public async SDK call with a code from the closed list, and announces it", async () => {
        const { window, events } = runBundle(buildAndyRuntimeBundle(["arcade"]).source, { framed: false });
        const sdk = window.AndyArcade as Record<string, unknown>;
        const asyncMethods = ["save", "load", "remove"];
        for (const name of asyncMethods) {
            const call = (sdk[name] as (key: string, value?: unknown) => Promise<unknown>)("slot", 1);
            const error = await call.then(() => null, (e: unknown) => e) as { code?: string } | null;
            expect(error, name).toBeInstanceOf(Error);
            expect(ANDY_ERROR_CODES as readonly string[]).toContain(error!.code);
        }
        expect(events.filter((event) => event.type === "andy:refused").map((event) => event.detail))
            .toEqual(asyncMethods.map((op) => ({ capability: "state", op, code: "STATE_UNAVAILABLE" })));
    });

    it("reads its config from its own tag and boots once even if loaded twice", () => {
        const config = JSON.stringify({ version: "andy-config-v1", forms: capture });
        const bundle = buildAndyRuntimeBundle(["forms-capture"]).source;
        const { window } = runBundle(bundle, { config });
        const first = window.Andy;
        new Function("window", "document", bundle)(window, { currentScript: null, readyState: "complete" });
        expect(window.Andy).toBe(first);
    });
});
