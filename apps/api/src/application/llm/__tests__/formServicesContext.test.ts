import { describe, expect, it } from "vitest";
import type { LlmFocusContext, ServiceManifest } from "@andy-code-cat/contracts";
import { buildFocusedModeSystemAddendum } from "../focusedPrompt";

process.env.MONGODB_URI ??= "mongodb://localhost:27017/test";
process.env.JWT_ACCESS_SECRET ??= "test-access-secret";
process.env.JWT_REFRESH_SECRET ??= "test-refresh-secret";

// llmMessageBuilder reads the environment at load: imported after it is set.
const loadBuilder = () => import("../llmMessageBuilder");

const PAGE = `<main><h2>Contatti</h2><div data-andy-form="contact" data-pf-id="1d78f7"></div></main>`;
const MANIFEST: ServiceManifest = {
    version: "service-manifest-v1",
    forms: [{
        id: "contact",
        kind: "contact",
        title: "Scrivici",
        purposeKey: "contact-request",
        steps: [{ id: "one", title: "Dati", fields: [{ id: "email", type: "email", label: "Email", required: true, dataCategory: "contact" }] }],
        submitLabel: "Invia",
        successMessage: "Ricevuto.",
        privacyNoticeRef: "project-default",
    }],
};

describe("follow-up context — the version's platform services", () => {
    it("hands the model the form definition the page only holds a slot for", async () => {
        const { artifactViewOf, buildWholeArtifactBlock } = await loadBuilder();
        const block = buildWholeArtifactBlock(artifactViewOf({ html: PAGE, css: "", js: "" }, { manifest: MANIFEST }));
        expect(block).toContain("=== serviceManifest");
        expect(block).toContain(JSON.stringify(MANIFEST));
        expect(block).toContain("return serviceManifest whole");
        expect(block).not.toContain("have no valid form");
    });

    it("names a slot without a definition and the reason the last manifest was refused", async () => {
        const { artifactViewOf, buildServicesBlock } = await loadBuilder();
        const block = buildServicesBlock(artifactViewOf(
            { html: PAGE, css: "", js: "" },
            { issues: ["collections.0.fields.2.indexed: Required"] },
        ));
        expect(block).toContain("'contact' have no valid form in serviceManifest");
        expect(block).toContain("was refused by the platform: collections.0.fields.2.indexed: Required");
        expect(block).not.toContain("=== serviceManifest");
    });

    it("adds nothing to a version without forms or data", async () => {
        const { artifactViewOf, buildServicesBlock, buildWholeArtifactBlock } = await loadBuilder();
        expect(buildServicesBlock(artifactViewOf({ html: "<main><p>Ciao</p></main>", css: "", js: "" }, {}))).toBe("");
        expect(buildWholeArtifactBlock(artifactViewOf({ html: "<p>x</p>" }))).not.toContain("Platform services");
    });
});

describe("focused edit on a form", () => {
    const focus = (outerHtml: string): LlmFocusContext => ({
        mode: "preview-element",
        targetType: "html",
        selectedElement: { selector: "[data-pf-id=\"b19a8d\"]", tag: "div", outerHtml },
    } as LlmFocusContext);

    it("tells the model the form lives in serviceManifest, for an empty slot and for a rendered form", () => {
        const empty = buildFocusedModeSystemAddendum(focus(`<div class="panel"><div data-andy-form="contact"></div></div>`));
        expect(empty).toContain("9. FORMS: the target holds the platform form slot(s) 'contact'");
        const rendered = buildFocusedModeSystemAddendum(focus(`<div class="panel"><form class='pf-form' data-pf-form-id='contact'><input name='email'></form></div>`));
        expect(rendered).toContain("slot(s) 'contact'");
        expect(rendered).toContain("keeps exactly that empty slot");
    });

    it("adds no form rule to an element without a form", () => {
        expect(buildFocusedModeSystemAddendum(focus(`<section><h2>Chi siamo</h2></section>`))).not.toContain("9. FORMS");
    });
});
