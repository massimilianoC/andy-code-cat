import { describe, expect, it } from "vitest";
import { renderSiteLegalPage, thirdPartyHostsOf } from "../siteLegalPage";
import { siteLegalFactsOf } from "../siteLegalFacts";
import { PLATFORM_FORMS_PRIVACY_PATH, PLATFORM_FORMS_PRIVACY_VERSION } from "../../forms/defaultFormSettings";

const manifest = {
    version: "service-manifest-v1",
    forms: [{
        id: "contatti", kind: "contact", title: "Contatti", purposeKey: "contact", submitLabel: "Invia", successMessage: "Ok", privacyNoticeRef: "project-default",
        steps: [{ id: "s", title: "Tu", fields: [
            { id: "nome", type: "text", label: "Nome", required: true, dataCategory: "identity" },
            { id: "ctx", type: "hidden_context", label: "Contesto nascosto", required: false, dataCategory: "context" },
        ] }],
    }],
} as never;

const platformSettings = {
    enabled: true, mode: "capture",
    privacyNotice: { version: PLATFORM_FORMS_PRIVACY_VERSION, url: `https://app.example.test${PLATFORM_FORMS_PRIVACY_PATH}`, controllerName: "Mario Rossi", contactEmail: "mario@example.test" },
} as never;

function facts(overrides: Partial<Parameters<typeof siteLegalFactsOf>[0]> = {}) {
    return siteLegalFactsOf({
        siteName: "Forno <Demo>",
        updatedAt: new Date("2026-12-01T10:00:00Z"),
        artifacts: { html: `<html lang="it"><head><link href="https://fonts.googleapis.com/css2?family=Inter" rel="stylesheet"></head><body><img src="https://cdn.example.test/a.png"><a href="https://instagram.com/x">ig</a></body></html>`, css: "", js: "" },
        serviceManifest: manifest,
        formSettings: platformSettings,
        retentionDays: 365,
        ownHosts: ["site.example.test"],
        ...overrides,
    });
}

describe("site policy page", () => {
    it("never names the account owner with the platform policy, and lists only what the site does", () => {
        const html = renderSiteLegalPage(facts());
        expect(html).not.toContain("Mario Rossi");
        expect(html).not.toContain("mario@example.test");
        expect(html).toContain("gestore");
        expect(html).toContain("Contatti");
        expect(html).toContain("Nome");
        expect(html).not.toContain("Contesto nascosto"); // hidden context fields are not shown as asked data
        expect(html).toContain("365 giorni");
        for (const id of ["privacy", "cookie", "stats", "ai"]) expect(html).toContain(`id="${id}"`);
        expect(html).toContain("Forno &lt;Demo&gt;");
        expect(html).not.toMatch(/<script/i);
    });

    it("shows the owner's own policy when they set one", () => {
        const own = { enabled: true, mode: "capture", privacyNotice: { version: "v7", url: "https://owner.example.test/privacy", controllerName: "Bottega Srl", contactEmail: "privacy@owner.example.test" } } as never;
        const html = renderSiteLegalPage(facts({ formSettings: own }));
        expect(html).toContain("Bottega Srl");
        expect(html).toContain("https://owner.example.test/privacy");
    });

    it("speaks English for an English site and says so without forms", () => {
        const html = renderSiteLegalPage(facts({ artifacts: { html: `<html lang="en"><body>game</body></html>` }, serviceManifest: null }));
        expect(html).toContain(`<html lang="en">`);
        expect(html).toContain("no forms");
    });

    it("names the third-party hosts pages load resources from, not plain links", () => {
        expect(thirdPartyHostsOf([`<link href="https://fonts.googleapis.com/x"><img src='https://cdn.example.test/a.png'> <a href="https://instagram.com/x">`, `@import "https://fonts.example.test/y.css";`], ["site.example.test"]))
            .toEqual(["cdn.example.test", "fonts.example.test", "fonts.googleapis.com"]);
    });
});
