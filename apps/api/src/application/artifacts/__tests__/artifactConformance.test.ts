import { describe, expect, it } from "vitest";
import { stripPlatformDelivery, type ServiceManifestV1 } from "@andy-code-cat/contracts";
import { prepareArtifactServices } from "../../platform-runtime/prepareArtifactServices";
import { assertArtifactConformance, checkArtifactConformance } from "../checkArtifactConformance";
import { ingestArtifactSource } from "../ingestArtifactSource";

/**
 * The conformance gate and the property it rests on: for every delivery mode,
 * stripPlatformDelivery(render(source)) === source. A new SDK product written into the page
 * without its inverse in stripPlatformDelivery fails here (add it to this fixture).
 */
const manifest: ServiceManifestV1 = {
    version: "service-manifest-v1",
    forms: [{
        id: "contact", kind: "contact", title: "Contatto", purposeKey: "contact-request", submitLabel: "Invia",
        successMessage: "Grazie", privacyNoticeRef: "project-default",
        steps: [{ id: "one", title: "Dati", fields: [{ id: "email", type: "email", label: "Email", required: true, dataCategory: "contact" }] }],
    }],
};
const settings = {
    enabled: true, mode: "capture" as const, recipientEmail: "owner@example.com",
    privacyNotice: { version: "2026-11-01", url: "https://example.com/privacy", controllerName: "Example SRL", contactEmail: "privacy@example.com" },
};
const RICH = ingestArtifactSource({
    html: [
        "<!doctype html><html lang=\"it\"><head><title>T</title><link rel=\"stylesheet\" href=\"style.css\"></head><body>",
        "<nav><a href=\"#/home\">Home</a><a href=\"#/contatti\">Contatti</a></nav>",
        "<main><section id=\"home\"><h1>Home</h1></section>",
        "<section id=\"contatti\"><h2>Contatti</h2><div data-andy-form=\"contact\" class=\"panel wide\"></div></section></main>",
        "<footer><a data-andy-legal=\"privacy\">Privacy</a> <a data-andy-legal=\"ai\" class=\"small\">AI</a></footer>",
        "<script src=\"script.js\"></script></body></html>",
    ].join(""),
    css: "body{margin:0}",
    js: "console.log('ok');",
}).artifacts;

describe("delivery round trip — the property the gate rests on", () => {
    for (const delivery of ["reference", "inline-preview", "external-files"] as const) {
        for (const mode of ["capture", "mailto"] as const) {
            it(`strip(render(source)) === source — ${delivery}, ${mode} forms`, () => {
                const rendered = prepareArtifactServices({
                    artifacts: RICH, serviceManifest: manifest, formSettings: { ...settings, mode } as never, delivery,
                    publishId: delivery === "external-files" ? "ab12cd34" : undefined,
                });
                expect(rendered.artifacts.html).toContain("data-pf-form-runtime");
                expect(stripPlatformDelivery(rendered.artifacts.html).html).toBe(RICH.html);
                expect(rendered.artifacts.css).toContain(".pf-form{");
                expect(ingestArtifactSource(rendered.artifacts).artifacts.css).toBe(RICH.css);
                // And the source an editor saves back from that view is the same version (AL-045).
                expect(ingestArtifactSource({ ...RICH, html: rendered.artifacts.html }).artifacts.html).toBe(RICH.html);
            });
        }
    }

    it("legal links: the preview's inert marks never pile up or reach a published page", () => {
        const preview = prepareArtifactServices({ artifacts: RICH, serviceManifest: manifest, formSettings: settings, delivery: "reference" }).artifacts.html;
        const savedBack = ingestArtifactSource({ ...RICH, html: preview }).artifacts.html;
        const published = prepareArtifactServices({ artifacts: { ...RICH, html: savedBack }, serviceManifest: manifest, formSettings: settings, delivery: "external-files", publishId: "ab12cd34" }).artifacts.html;
        expect(published).toMatch(/<a data-andy-legal="privacy" data-pf-id="[a-f0-9]{6}" href="\/p\/ab12cd34\/_pf\/legal#privacy" target="_blank" rel="noopener">/);
        expect(published).not.toContain("aria-disabled");
        expect(published.match(/title="Informativa/g) ?? []).toHaveLength(0);
    });
});

describe("checkArtifactConformance", () => {
    it("passes a source", () => {
        expect(checkArtifactConformance(RICH, manifest)).toEqual({ version: 1, passed: true, failures: [] });
    });

    it("blocks a page saved after the runtime ran in it (Cooperativa v4, 2026-12-07)", () => {
        const executed = RICH.html
            .replace("<html lang=\"it\">", "<html lang=\"it\" data-andy-js=\"\" data-andy-site-ready=\"\">")
            .replace("<section id=\"home\"", "<section hidden id=\"home\"");
        const verdict = checkArtifactConformance({ ...RICH, html: executed }, manifest);
        expect(verdict.passed).toBe(false);
        expect(verdict.failures[0]).toMatchObject({ code: "SOURCE_HAS_RUNTIME_STATE", severity: "block" });
        expect(() => assertArtifactConformance({ ...RICH, html: executed }, manifest)).toThrow(expect.objectContaining({ statusCode: 422, code: "ARTIFACT_NONCONFORMANT" }));
    });

    it("warns about delivery left in a source (healed at delivery), blocks a missing slot and broken js", () => {
        const delivered = prepareArtifactServices({ artifacts: RICH, serviceManifest: manifest, formSettings: settings, delivery: "reference" }).artifacts.html;
        const healed = checkArtifactConformance({ ...RICH, html: delivered }, manifest);
        expect(healed.passed).toBe(true);
        expect(healed.failures.map((failure) => failure.code)).toEqual(["SOURCE_HAS_DELIVERY"]);

        const noSlot = checkArtifactConformance({ ...RICH, html: RICH.html.replace(/<div data-andy-form="contact"[^>]*><\/div>/, "") }, manifest);
        expect(noSlot.failures.map((failure) => failure.code)).toContain("FORM_SLOTS");
        const badJs = checkArtifactConformance({ ...RICH, js: "function (" }, manifest);
        expect(badJs.failures.map((failure) => failure.code)).toContain("JS_SYNTAX");
        expect(badJs.passed).toBe(false);
    });

    it("warns about an inline copy of the css (a serialised preview)", () => {
        const css = "body{margin:0;padding:0;font-family:system-ui,-apple-system,sans-serif;color:#222;background:#fafafa}.panel{display:grid}";
        const verdict = checkArtifactConformance({ ...RICH, css, html: RICH.html.replace("</head>", `<style>${css}</style></head>`) }, manifest);
        expect(verdict.failures.map((failure) => failure.code)).toContain("SOURCE_HAS_INLINE_COPY");
    });
});
