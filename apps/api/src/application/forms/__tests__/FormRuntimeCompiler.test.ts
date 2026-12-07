import { describe, expect, it } from "vitest";
import { decompilePlatformForms, stripAndyRuntime, type ProjectFormSettingsInput, type ServiceManifestV1 } from "@andy-code-cat/contracts";
import { prepareArtifactServices } from "../../platform-runtime/prepareArtifactServices";
import type { FormRuntimeArtifacts, PlatformRuntimeDelivery } from "../FormRuntimeAdapter";
import { stripLegacyConcatenatedMailtoRuntime } from "../FormRuntimeCompiler";

/** Forms compiled and the platform runtime applied, as every API delivery does it. */
function compileMailtoForms(
    artifacts: FormRuntimeArtifacts,
    manifest: ServiceManifestV1,
    settings: ProjectFormSettingsInput,
    options: { delivery?: PlatformRuntimeDelivery } = {},
) {
    return prepareArtifactServices({ artifacts, serviceManifest: manifest, formSettings: settings, delivery: options.delivery ?? "inline-preview" });
}

function bundleOf(files: Record<string, string>): string {
    const names = Object.keys(files);
    expect(names).toHaveLength(1);
    expect(names[0]).toMatch(/^pf-runtime\.[a-f0-9]{12}\.js$/);
    return files[names[0]!]!;
}

const manifest: ServiceManifestV1 = {
    version: "service-manifest-v1",
    forms: [{
        id: "contact",
        kind: "contact",
        title: "Contattaci",
        purposeKey: "contact-request",
        submitLabel: "Apri email",
        successMessage: "La bozza è stata aperta.",
        privacyNoticeRef: "project-default",
        steps: [{
            id: "details",
            title: "Dettagli",
            fields: [
                { id: "email", type: "email", label: "Email", required: true, dataCategory: "contact" },
                { id: "message", type: "textarea", label: "Messaggio", required: true, dataCategory: "request" },
            ],
        }],
    }],
};

const settings = {
    enabled: true as const,
    mode: "mailto" as const,
    recipientEmail: "owner@example.test",
    privacyNotice: {
        version: "2026-07-14",
        url: "https://example.test/privacy",
        controllerName: "Example SRL",
        contactEmail: "privacy@example.test",
    },
};

describe("compileMailtoForms", () => {
    it("replaces declared slots and keeps platform behaviour separate from generated JavaScript", () => {
        const result = compileMailtoForms({
            html: "<main><div data-pf-form-id='contact'></div></main>",
            css: ".host{display:block}",
            js: "window.generatedArtifact = true;",
        }, manifest, settings, { delivery: "external-files" });

        expect(result.compiledFormIds).toEqual(["contact"]);
        expect(result.artifacts.html).toContain("data-pf-form-runtime=\"service-manifest-v1\"");
        expect(result.artifacts.html).toContain("https://example.test/privacy");
        expect(result.artifacts.html).not.toContain("mailto:");
        expect(result.artifacts.html).toContain(`<script src="${result.runtimePlan!.bundle.fileName}"`);
        expect(result.artifacts.js).toBe("window.generatedArtifact = true;");
        expect(bundleOf(result.runtimeFiles)).toContain("window.location.assign(uri)");
        // The recipient is public config, carried by the tag — not baked into the shared bundle.
        expect(result.artifacts.html).toContain("owner@example.test");
        expect(bundleOf(result.runtimeFiles)).not.toContain("owner@example.test");
        expect(result.runtimePlan?.modules.map((module) => module.id)).toEqual(["core", "forms-ui", "forms-mailto"]);
    });

    it("accepts the slot taught since the platform runtime and the older spelling", () => {
        const taught = compileMailtoForms({ html: "<main><div data-andy-form=\"contact\"></div></main>", css: "", js: "" }, manifest, settings);
        const older = compileMailtoForms({ html: "<main><div data-pf-form-id='contact'></div></main>", css: "", js: "" }, manifest, settings);
        expect(taught.compiledFormIds).toEqual(["contact"]);
        expect(older.compiledFormIds).toEqual(["contact"]);
        // Rendered inside the slot, which keeps its own spelling: emptying it gives the source back.
        expect(taught.artifacts.html).toMatch(/<div data-andy-form="contact"><form class='pf-form'/);
        expect(older.artifacts.html).toMatch(/<div data-pf-form-id='contact'><form class='pf-form'/);
        expect(decompilePlatformForms(stripAndyRuntime(taught.artifacts.html)).html).toBe("<main><div data-andy-form=\"contact\"></div></main>");
        expect(decompilePlatformForms(stripAndyRuntime(older.artifacts.html)).html).toBe("<main><div data-pf-form-id='contact'></div></main>");
    });

    it("is idempotent and leaves artifacts without enabled settings untouched", () => {
        const input = { html: "<main><div data-pf-form-id='contact'></div></main>", css: "", js: "" };
        const first = compileMailtoForms(input, manifest, settings);
        const second = compileMailtoForms(first.artifacts, manifest, settings);
        const disabled = compileMailtoForms(input, manifest, { ...settings, enabled: false });

        expect(second.artifacts).toEqual(first.artifacts);
        expect(disabled.artifacts).toEqual(input);
    });

    it("renders phone-friendly fields: the right keyboard and autofill, without overriding the model", () => {
        const phoneManifest: ServiceManifestV1 = {
            ...manifest,
            forms: [{
                ...manifest.forms[0]!,
                steps: [{
                    id: "details", title: "Dettagli", fields: [
                        { id: "email", type: "email", label: "Email", required: true, dataCategory: "contact" },
                        { id: "phone", type: "tel", label: "Telefono", required: false, dataCategory: "contact", autocomplete: "tel-national" },
                        { id: "guests", type: "number", label: "Ospiti", required: false, dataCategory: "request" },
                    ],
                }],
            }],
        };
        const html = compileMailtoForms({ html: "<div data-pf-form-id='contact'></div>", css: "", js: "" }, phoneManifest, settings).artifacts.html;
        expect(html).toMatch(/name='email'[^>]*autocomplete='email'[^>]*inputmode='email'[^>]*autocapitalize='off'/);
        expect(html).toMatch(/name='phone'[^>]*autocomplete='tel-national'[^>]*inputmode='tel'/);
        expect(html).not.toContain("autocomplete='tel'");
        expect(html).toMatch(/name='guests'[^>]*inputmode='decimal'/);
    });

    it("adds the phone CSS layer once, also to a stylesheet that already has the base form CSS", () => {
        const input = { html: "<div data-pf-form-id='contact'></div>", css: "", js: "" };
        const first = compileMailtoForms(input, manifest, settings).artifacts.css;
        expect(first).toContain("/* pf-form-mobile-v1 */");
        expect(first).toContain("font-size:max(16px,1em)");
        expect(first.split("/* pf-form-mobile-v1 */").length).toBe(2);

        const older = compileMailtoForms({ ...input, css: ".pf-form{display:grid}" }, manifest, settings).artifacts.css;
        expect(older.startsWith(".pf-form{display:grid}")).toBe(true);
        expect(older.split("/* pf-form-mobile-v1 */").length).toBe(2);
    });

    it("fails closed when a configured manifest has no matching declarative slot", () => {
        expect(() => compileMailtoForms({ html: "<main></main>", css: "", js: "" }, manifest, settings)).toThrow("Form slot missing");
    });

    it("renders deterministic multi-step navigation and an interceptable delivery event", () => {
        const multiStepManifest: ServiceManifestV1 = {
            ...manifest,
            forms: [{
                ...manifest.forms[0]!,
                steps: [
                    manifest.forms[0]!.steps[0]!,
                    {
                        id: "request",
                        title: "Richiesta",
                        fields: [{ id: "topic", type: "text", label: "Argomento", required: true, dataCategory: "request" }],
                    },
                ],
            }],
        };
        const result = compileMailtoForms(
            { html: "<div data-pf-form-id='contact'></div>", css: "", js: "" },
            multiStepManifest,
            settings,
        );

        expect(result.artifacts.html).toContain("data-pf-step='1' hidden");
        expect(result.artifacts.html).toContain("data-pf-next");
        expect(result.artifacts.html).toContain("data-pf-back");
        expect(result.artifacts.html).toContain("form.checkValidity()");
        expect(result.artifacts.html).toContain("pf:mailto");
        expect(result.artifacts.html).not.toContain("detail: { formId: definition.id, uri }");
    });

    it("isolates the platform runtime even when generated JavaScript is invalid", () => {
        const invalidGeneratedJs = "const ok = true;\n{ \"version\": \"media-manifest-v1\" }";
        const result = compileMailtoForms({
            html: "<div data-pf-form-id='contact'></div>",
            css: "",
            js: invalidGeneratedJs,
        }, manifest, settings);

        expect(result.artifacts.js).toBe(invalidGeneratedJs);
        expect(result.artifacts.html.match(/data-andy-runtime=/g)).toHaveLength(1);
        expect(result.artifacts.html.indexOf("data-andy-runtime=")).toBeLessThan(result.artifacts.html.indexOf("class='pf-form'"));
    });

    it("repackages a prepared preview into external files without carrying inline runtime code", () => {
        const preview = compileMailtoForms({
            html: "<div data-pf-form-id='contact'></div>",
            css: "",
            js: "window.generated = true;",
        }, manifest, settings, { delivery: "inline-preview" });
        const published = compileMailtoForms(
            preview.artifacts,
            manifest,
            settings,
            { delivery: "external-files" },
        );

        expect(published.artifacts.html).toContain(`<script src="${published.runtimePlan!.bundle.fileName}"`);
        expect(published.artifacts.html).not.toContain("var adapters = {}");
        expect(published.runtimePlan).toEqual(preview.runtimePlan);
        expect(published.artifacts.js).toBe("window.generated = true;");
    });

    it("migrates only a complete legacy mailto runtime suffix out of generated JavaScript", () => {
        const generatedJs = "window.generated = true;";
        const legacySuffix = `
;(() => {
  const config = {"version":"form-runtime-v1","mode":"mailto","recipientEmail":"owner@example.test","forms":[]};
  document.querySelectorAll("form[data-pf-form-runtime='service-manifest-v1']").forEach((form) => {
    form.dataset.pfMounted = "true";
    window.location.assign(uri);
  });
})();`;
        const migrated = compileMailtoForms({
            html: `<form data-pf-form-runtime="service-manifest-v1" data-pf-form-id="contact"></form>`,
            css: "",
            js: generatedJs + legacySuffix,
        }, manifest, settings, { delivery: "external-files" });

        expect(migrated.artifacts.js).toBe(generatedJs);
        expect(bundleOf(migrated.runtimeFiles)).toContain("core.registerAdapter(\"mailto\"");
        expect(stripLegacyConcatenatedMailtoRuntime(generatedJs + legacySuffix + "\nwindow.after = true;"))
            .toBe(generatedJs + legacySuffix + "\nwindow.after = true;");
        expect(stripLegacyConcatenatedMailtoRuntime(`${generatedJs}\nconst config = {"version":"form-runtime-v1"};`))
            .toBe(`${generatedJs}\nconst config = {"version":"form-runtime-v1"};`);
    });
});
