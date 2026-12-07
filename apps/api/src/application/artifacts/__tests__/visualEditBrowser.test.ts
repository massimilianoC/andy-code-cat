/**
 * The visual editor end to end, in a real browser: the delivered page (compiled form, platform
 * runtime, the site's own script changing the DOM) with the real editor script, edits made in it,
 * and the operations it sends applied to the source by the real engine.
 *
 * The guarantee: a visual edit changes exactly the edited elements of the source, and nothing the
 * delivery or a script put in the page reaches it (WYSIWYG_EDIT_MODE_SPEC.md, 2026-12-07 incident).
 *
 * Needs a Chrome or Chromium binary: PUPPETEER_EXECUTABLE_PATH, or a system install at a standard
 * path. Without one the suite is reported as skipped, with the reason, never as passed.
 */
import fs from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import puppeteer, { type Browser } from "puppeteer";
import { PF_EDIT_SCRIPT, type ServiceManifestV1, type WysiwygEditOp } from "@andy-code-cat/contracts";
import { prepareArtifactServices } from "../../platform-runtime/prepareArtifactServices";
import { applyEditOps } from "../applyEditOps";
import { ingestArtifactSource } from "../ingestArtifactSource";

const CHROME = [
    process.env.PUPPETEER_EXECUTABLE_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
].find((candidate): candidate is string => Boolean(candidate) && fs.existsSync(candidate!));

if (!CHROME) console.warn("[visualEditBrowser] SKIPPED: no Chrome/Chromium binary (set PUPPETEER_EXECUTABLE_PATH)");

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
const RAW = [
    "<!doctype html><html><head><link rel=\"stylesheet\" href=\"style.css\"></head><body><main id=\"home\">",
    "<h1>Cooperativa</h1><p>Testo <strong>forte</strong></p>",
    "<div class=\"cta\"><button type=\"button\">Chiamaci</button></div>",
    "<section id=\"contatti\"><h2>Contatti</h2><div data-andy-form=\"contact\" class=\"panel\"></div></section>",
    "</main><script src=\"script.js\"></script></body></html>",
].join("");
const CSS = "h1{color:#123}";
/** The site's own script: inserts a banner and adds classes, as sliders and animation libraries do. */
const JS = "document.querySelector('main').insertAdjacentHTML('afterbegin','<div class=banner>Banner</div>');document.querySelectorAll('h2').forEach(function(h){h.classList.add('aos-animate')});";

/** The page as the workspace preview builds it: delivered view, css and js inline, editor script. */
function previewPage(source: { html: string; css: string; js: string }): string {
    const delivered = prepareArtifactServices({ artifacts: source, serviceManifest: manifest, formSettings: settings, delivery: "inline-preview" }).artifacts;
    return delivered.html
        .replace("<link rel=\"stylesheet\" href=\"style.css\">", `<style>${delivered.css}</style>`)
        .replace("<script src=\"script.js\"></script>", `<script>${delivered.js}</script>`)
        .replace("</body>", `${PF_EDIT_SCRIPT}</body>`);
}

describe.skipIf(!CHROME)("visual editor in a browser — edits are operations on the source", () => {
    let browser: Browser;
    beforeAll(async () => {
        browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox"] });
    });
    afterAll(async () => { await browser?.close(); });

    it("changes exactly the edited elements of the source, and nothing the page's runtime or scripts did", async () => {
        const source = ingestArtifactSource({ html: RAW, css: CSS, js: JS }).artifacts;
        const page = await browser.newPage();
        const errors: string[] = [];
        page.on("pageerror", (error) => errors.push(String(error)));
        await page.setContent(previewPage(source), { waitUntil: "load" });
        await page.evaluate(() => {
            const w = window as unknown as { messages: unknown[] };
            w.messages = [];
            window.addEventListener("message", (event) => w.messages.push(event.data));
            window.postMessage({ type: "pf-edit", on: true }, "*");
        });
        await page.waitForFunction(() => (window as unknown as { messages: unknown[] }).messages.length > 0);

        await page.click("h1");
        await page.evaluate(() => { document.querySelector("h1")!.innerHTML = "Cooperativa <em>Sinergia</em>"; });
        await page.click(".cta button");
        await page.evaluate(() => { document.querySelector(".cta button")!.textContent = "Scrivici"; });
        await page.click("form.pf-form label");
        await page.evaluate(() => window.postMessage({ type: "pf-edit-trigger-save" }, "*"));
        await page.waitForFunction(() => (window as unknown as { messages: Array<{ type?: string }> }).messages.some((m) => m?.type === "pf-edit-save"));
        const messages = await page.evaluate(() => (window as unknown as { messages: Array<{ type?: string; ops?: WysiwygEditOp[] }> }).messages);
        await page.close();

        expect(errors).toEqual([]);
        expect(messages.some((message) => message?.type === "pf-edit-platform-owned")).toBe(true);
        const ops = messages.find((message) => message?.type === "pf-edit-save")!.ops!;
        expect(ops).toHaveLength(2);

        const result = applyEditOps(source.html, ops);
        expect(result.rejected).toEqual([]);
        const next = ingestArtifactSource({ html: result.html, css: CSS, js: JS }).artifacts.html;
        expect(next).toMatch(/<h1 data-pf-id="[a-f0-9]{6}">Cooperativa <em>Sinergia<\/em><\/h1>/);
        expect(next).toContain("<button type=\"button\">Scrivici</button>");
        const masked = (html: string) => html.replace(/<h1[^>]*>[\s\S]*?<\/h1>/, "H1").replace(/<button[^>]*>[\s\S]*?<\/button>/, "BUTTON");
        expect(masked(next)).toBe(masked(source.html));
    }, 30_000);
});
