import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { ANDY_RUNTIME_MODULES, decompilePlatformForms, type ServiceManifestV1 } from "@andy-code-cat/contracts";
import { canonicaliseArtifacts } from "../../artifacts/artifactContentHash";
import { prepareArtifactServices } from "../../platform-runtime/prepareArtifactServices";

/**
 * Production, 2026-12-07: a visual-editor save stored the preview's live DOM — the runtime tag and
 * the compiled contact form already marked mounted. The published site served that form as stored,
 * the runtime skipped it as mounted, and the browser submitted it natively, by GET, with the
 * visitor's answers in the URL.
 */
const manifest: ServiceManifestV1 = {
    version: "service-manifest-v1",
    forms: [{
        id: "contact",
        kind: "contact",
        title: "Contact",
        purposeKey: "contact-request",
        submitLabel: "Send",
        successMessage: "Thanks",
        privacyNoticeRef: "project-default",
        steps: [{ id: "one", title: "One", fields: [{ id: "email", type: "email", label: "Email", required: true, dataCategory: "contact" }] }],
    }],
};
const privacyNotice = { version: "2026-11-01", url: "https://example.com/privacy", controllerName: "Example SRL", contactEmail: "privacy@example.com" };
const capture = { enabled: true, mode: "capture" as const, recipientEmail: "owner@example.com", privacyNotice };

const SAVED_FROM_PREVIEW = [
    "<html><head><script data-andy-runtime=\"9baf12dbbced\" data-andy-modules=\"core,forms-ui\" data-andy-config=\"{}\">/* runtime */</script></head><body>",
    "<section id=\"contatti\"><h2>Contatti</h2>",
    "<form class=\"pf-form\" data-pf-form-runtime=\"service-manifest-v1\" data-pf-form-id=\"contact\" novalidate=\"\" data-pf-mounted=\"true\" data-pf-state=\"unavailable\">",
    "<fieldset data-pf-step=\"0\"><input name=\"email\" type=\"email\"></fieldset><button type=\"submit\">Invia</button></form>",
    "<p>Dopo il form</p></section></body></html>",
].join("\n");

describe("a compiled form stored in a version", () => {
    it("goes back to its empty slot, and only the platform form does", () => {
        const html = `${SAVED_FROM_PREVIEW}<form id="search" action="/cerca"><input name="q"></form>`;
        const { html: out, restored } = decompilePlatformForms(html);
        expect(restored).toEqual(["contact"]);
        expect(out).toContain("<section id=\"contatti\"><h2>Contatti</h2>\n<div data-andy-form=\"contact\"></div>\n<p>Dopo il form</p>");
        expect(out).not.toContain("data-pf-mounted");
        expect(out).toContain("<form id=\"search\" action=\"/cerca\"><input name=\"q\"></form>");
        expect(decompilePlatformForms("<main>nothing</main>")).toEqual({ html: "<main>nothing</main>", restored: [] });
    });

    it("is never stored: every save path loses the runtime tag and the compiled form", () => {
        const { html } = canonicaliseArtifacts({ html: SAVED_FROM_PREVIEW, css: "", js: "" });
        expect(html).not.toContain("data-andy-runtime");
        expect(html).not.toContain("<form");
        expect(html).toContain("<div data-andy-form=\"contact\"></div>");
    });

    it("is rendered fresh at delivery, for versions already stored that way, with a POST fallback", () => {
        const result = prepareArtifactServices({
            artifacts: { html: SAVED_FROM_PREVIEW, css: "", js: "" },
            serviceManifest: manifest, formSettings: capture, delivery: "external-files", publishId: "ab12cd34",
        });
        const forms = result.artifacts.html.match(/<form\b[^>]*>/g) ?? [];
        expect(forms).toHaveLength(1);
        expect(forms[0]).toContain("data-pf-form-id='contact'");
        expect(forms[0]).toContain("method='post'");
        expect(result.artifacts.html).not.toContain("data-pf-mounted");
        expect(result.artifacts.html).not.toContain("data-pf-state=\"unavailable\"");
    });
});

describe("forms-ui mount", () => {
    it("binds a form whose markup says data-pf-mounted=\"true\": the marker is the runtime's own property", () => {
        const source = ANDY_RUNTIME_MODULES.find((module) => module.id === "forms-ui")!.source;
        const modules: Array<{ mount(): void }> = [];
        const listeners: string[] = [];
        const form = {
            dataset: { pfFormId: "contact", pfMounted: "true" } as Record<string, string>,
            querySelectorAll: () => [],
            querySelector: () => null,
            addEventListener: (type: string) => { listeners.push(type); },
        };
        const core = {
            config: () => ({ forms: { enabled: true, mode: "capture", definitions: [{ id: "contact" }] } }),
            getAdapter: () => ({ deliver: async () => undefined }),
            registerModule: (module: { mount(): void }) => { modules.push(module); },
            emit: () => true,
        };
        vm.runInNewContext(`(function (core, Andy) {\n${source}\n})(core, {});`, {
            core,
            document: { documentElement: { lang: "it" }, querySelectorAll: () => [form] },
            Element: class {},
        });
        modules.forEach((module) => module.mount());
        expect(listeners).toEqual(["click", "submit"]);

        listeners.length = 0;
        modules.forEach((module) => module.mount());
        expect(listeners).toEqual([]);
    });
});
