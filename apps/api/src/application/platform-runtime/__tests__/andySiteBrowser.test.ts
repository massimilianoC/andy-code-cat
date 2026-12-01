/**
 * `Andy.site` in a real browser (docs/specs/ANDY_RUNTIME.md §7, contract (a) gates of
 * PROMPT_PIPELINE_AND_CONTRACTS_REVIEW_2026-11-30.md (retired) §7.7): a published multi-page site under
 * `script-src 'self'`, the same site with scripts off, and the workspace preview (sandboxed srcdoc).
 *
 * Needs a Chrome or Chromium binary (see andyRuntimeBrowser.test.ts); without one the suite is
 * reported as skipped, never as passed.
 */
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import puppeteer, { type Browser, type Page } from "puppeteer";
import { applyAndyRuntime } from "@andy-code-cat/contracts";
import { prepareArtifactServices } from "../prepareArtifactServices";

const CHROME = [
    process.env.PUPPETEER_EXECUTABLE_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
].find((candidate): candidate is string => Boolean(candidate) && fs.existsSync(candidate!));

if (!CHROME) console.warn("[andySiteBrowser] SKIPPED: no Chrome/Chromium binary (set PUPPETEER_EXECUTABLE_PATH)");

interface SiteWindow {
    Andy: { site: { go(id: string): boolean; current(): string | null; pages(): Array<{ id: string; title: string }>; onPage(fn: (e: unknown) => void): () => void } };
    log: string[];
    done?: string[];
}

const SITE = `<!doctype html><html lang="it"><head><meta charset="utf-8"><title>Studio</title>
<style>section{min-height:150vh} @media (max-width:10000px){html[data-andy-js] #site-menu:not([data-andy-open]){display:none}}</style></head><body>
<header><button data-andy-menu-toggle aria-controls='site-menu'>Menu</button>
<nav id='site-menu'><a href='#/home'>Home</a> <a href='#/servizi'>Servizi</a> <a href='#/contatti'>Contatti</a></nav></header>
<main>
<section data-andy-page='home'><h1>Studio</h1><p>Benvenuti</p><a id='to-form' href='#modulo'>Scrivici</a></section>
<section data-andy-page='servizi' data-andy-title='I servizi'><h2>Servizi</h2><p>Cosa facciamo</p></section>
<section data-andy-page='contatti'><h2>Contatti</h2><p id='modulo'>Modulo</p><div data-andy-form="contact"></div></section>
</main>
<footer><a href='#/servizi'>Servizi</a> <a id='bad' href='#/nope'>Vecchio link</a></footer>
<script src="script.js"></script>
</body></html>`;

const JS = "window.log = []; document.addEventListener('andy:refused', function (e) { window.log.push('refused:' + e.detail.code); }); document.addEventListener('andy:site-page', function (e) { window.log.push('page:' + e.detail.id + '<' + e.detail.from); });";

const MANIFEST = {
    version: "service-manifest-v1" as const,
    forms: [{
        id: "contact", kind: "contact" as const, title: "Contatti", purposeKey: "contact-request" as const, submitLabel: "Invia",
        successMessage: "Grazie!", privacyNoticeRef: "project-default" as const,
        steps: [{ id: "one", title: "Uno", fields: [{ id: "email", type: "email" as const, label: "Email", required: true, dataCategory: "contact" as const }] }],
    }],
};
const FORM_SETTINGS = {
    enabled: true, mode: "capture" as const, recipientEmail: "owner@example.com",
    privacyNotice: { version: "2026-11-01", url: "https://example.com/privacy", controllerName: "Example", contactEmail: "privacy@example.com" },
};

describe.skipIf(!CHROME)("Andy.site in a browser", () => {
    let browser: Browser;
    let server: http.Server;
    let base = "";
    const received: unknown[] = [];
    const violations: string[] = [];

    beforeAll(async () => {
        browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox"] });
        const publishId = "ab12cd34";
        const prepared = prepareArtifactServices({
            artifacts: { html: SITE, css: "", js: JS },
            serviceManifest: MANIFEST,
            formSettings: FORM_SETTINGS,
            delivery: "external-files",
            publishId,
        });
        const files: Record<string, string> = { "index.html": prepared.artifacts.html, "script.js": JS, ...prepared.runtimeFiles };
        server = http.createServer((req, res) => {
            const url = (req.url ?? "/").split("?")[0]!;
            if (req.method === "POST" && url === `/p/${publishId}/_pf/forms/contact/submit`) {
                let body = "";
                req.on("data", (chunk) => { body += chunk; });
                req.on("end", () => { received.push(JSON.parse(body)); res.writeHead(201, { "Content-Type": "application/json" }); res.end("{\"ok\":true}"); });
                return;
            }
            const name = url.replace(`/p/${publishId}/`, "") || "index.html";
            const content = files[name];
            if (content === undefined) { res.writeHead(404); res.end(); return; }
            res.writeHead(200, { "Content-Type": name.endsWith(".js") ? "text/javascript" : "text/html", "Content-Security-Policy": "script-src 'self'" });
            res.end(content);
        });
        await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
        base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/p/${publishId}/`;
    }, 30_000);
    afterAll(async () => { await browser?.close(); server?.close(); });

    async function open(hash = "", javascript = true): Promise<{ page: Page; errors: string[] }> {
        const page = await browser.newPage();
        const errors: string[] = [];
        page.on("pageerror", (error) => errors.push(String(error)));
        page.on("console", (message) => { if (/Content Security Policy/i.test(message.text())) violations.push(message.text()); });
        await page.setJavaScriptEnabled(javascript);
        await page.goto(base + hash, { waitUntil: "load" });
        if (javascript) await page.waitForFunction(() => document.documentElement.hasAttribute("data-andy-site-ready"));
        return { page, errors };
    }

    const visible = (page: Page) => page.evaluate(() =>
        Array.from(document.querySelectorAll("[data-andy-page]")).filter((el) => !(el as HTMLElement).hidden && (el as HTMLElement).offsetHeight > 0).map((el) => el.getAttribute("data-andy-page")));
    const current = (page: Page) => page.evaluate(() => Array.from(document.querySelectorAll("a[aria-current='page']")).map((a) => a.getAttribute("href")));

    it("shows the home page first, then one page per link, with title, focus, active link and event", async () => {
        const { page, errors } = await open();
        expect(await visible(page)).toEqual(["home"]);
        expect(await current(page)).toEqual(["#/home"]);
        expect(await page.title()).toBe("Studio");
        expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);

        await page.click("footer a[href='#/servizi']");
        await page.waitForFunction(() => (window as unknown as SiteWindow).Andy.site.current() === "servizi");
        expect(await visible(page)).toEqual(["servizi"]);
        expect(await current(page)).toEqual(["#/servizi", "#/servizi"]);
        expect(await page.title()).toBe("I servizi — Studio");
        expect(await page.evaluate(() => document.activeElement?.textContent)).toBe("Servizi");
        expect(await page.evaluate(() => location.hash)).toBe("#/servizi");
        expect(await page.evaluate(() => (window as unknown as SiteWindow).log)).toEqual(["page:home<null", "page:servizi<home"]);
        expect(await page.evaluate(() => (window as unknown as SiteWindow).Andy.site.pages())).toEqual([
            { id: "home", title: "Studio" }, { id: "servizi", title: "I servizi" }, { id: "contatti", title: "Contatti" },
        ]);
        expect(errors).toEqual([]);
        await page.close();
    });

    it("follows back and forward through the browser history", async () => {
        const { page } = await open();
        await page.evaluate(() => (window as unknown as SiteWindow).Andy.site.go("servizi"));
        await page.waitForFunction(() => (window as unknown as SiteWindow).Andy.site.current() === "servizi");
        await page.evaluate(() => (window as unknown as SiteWindow).Andy.site.go("contatti"));
        await page.waitForFunction(() => (window as unknown as SiteWindow).Andy.site.current() === "contatti");
        await page.goBack();
        await page.waitForFunction(() => (window as unknown as SiteWindow).Andy.site.current() === "servizi");
        expect(await visible(page)).toEqual(["servizi"]);
        await page.goBack();
        await page.waitForFunction(() => (window as unknown as SiteWindow).Andy.site.current() === "home");
        await page.goForward();
        await page.waitForFunction(() => (window as unknown as SiteWindow).Andy.site.current() === "servizi");
        expect(await visible(page)).toEqual(["servizi"]);
        await page.close();
    });

    it("refuses an unknown page without substituting another one", async () => {
        const { page } = await open("#/servizi");
        expect(await visible(page)).toEqual(["servizi"]);
        await page.evaluate(() => { location.hash = "#/nope"; });
        await page.waitForFunction(() => (window as unknown as SiteWindow).log.includes("refused:SITE_PAGE_NOT_FOUND"));
        expect(await visible(page)).toEqual(["servizi"]);
        expect(await page.evaluate(() => location.hash)).toBe("#/servizi");
        expect(await page.evaluate(() => (window as unknown as SiteWindow).Andy.site.go("nope"))).toBe(false);
        expect(await page.evaluate(() => (window as unknown as SiteWindow).log.filter((entry) => entry.startsWith("refused:")))).toEqual([
            "refused:SITE_PAGE_NOT_FOUND", "refused:SITE_PAGE_NOT_FOUND",
        ]);
        await page.close();

        // On first load: the home page, with a visible notice, and the hash rewritten.
        const first = await open("#/nope");
        expect(await visible(first.page)).toEqual(["home"]);
        expect(await first.page.evaluate(() => document.querySelector("[data-andy-notice]")?.textContent)).toBe("Pagina non trovata.");
        expect(await first.page.evaluate(() => location.hash)).toBe("#/home");
        await first.page.close();
    });

    it("opens the page that holds a plain #id anchor, and leaves the others to the browser", async () => {
        const { page } = await open();
        await page.click("#to-form");
        await page.waitForFunction(() => (window as unknown as SiteWindow).Andy.site.current() === "contatti");
        expect(await visible(page)).toEqual(["contatti"]);
        await page.close();
    });

    it("opens and closes the mobile menu: toggle, link click, Escape, page change", async () => {
        const { page } = await open();
        const state = () => page.evaluate(() => ({
            expanded: document.querySelector("[data-andy-menu-toggle]")!.getAttribute("aria-expanded"),
            open: document.getElementById("site-menu")!.hasAttribute("data-andy-open"),
            shown: (document.getElementById("site-menu") as HTMLElement).offsetHeight > 0,
        }));
        expect(await state()).toEqual({ expanded: "false", open: false, shown: false });
        await page.click("[data-andy-menu-toggle]");
        expect(await state()).toEqual({ expanded: "true", open: true, shown: true });
        await page.click("nav a[href='#/contatti']");
        await page.waitForFunction(() => (window as unknown as SiteWindow).Andy.site.current() === "contatti");
        expect(await state()).toEqual({ expanded: "false", open: false, shown: false });
        await page.click("[data-andy-menu-toggle]");
        await page.keyboard.press("Escape");
        expect(await state()).toEqual({ expanded: "false", open: false, shown: false });
        await page.click("[data-andy-menu-toggle]");
        await page.evaluate(() => (window as unknown as SiteWindow).Andy.site.go("home"));
        await page.waitForFunction(() => (window as unknown as SiteWindow).Andy.site.current() === "home");
        expect(await state()).toEqual({ expanded: "false", open: false, shown: false });
        await page.close();
    });

    it("compiles a form slot in a page that starts hidden, and submits it", async () => {
        const { page } = await open();
        expect(await page.$("form[data-pf-mounted='true']")).not.toBeNull();
        await page.evaluate(() => (window as unknown as SiteWindow).Andy.site.go("contatti"));
        await page.waitForFunction(() => (window as unknown as SiteWindow).Andy.site.current() === "contatti");
        await page.type("input[name='email']", "ada@example.com");
        const consent = await page.$("input[type='checkbox'][required]");
        if (consent) await consent.click();
        await page.click("button[type='submit']");
        await page.waitForFunction(() => document.querySelector("form")?.getAttribute("data-pf-state") === "success", { timeout: 10_000 });
        expect(received).toEqual([{ fields: expect.objectContaining({ email: "ada@example.com" }) }]);
        expect(violations).toEqual([]);
        await page.close();
    });

    it("with scripts off shows every page and lands #/id links on their page", async () => {
        const { page } = await open("", false);
        expect(await visible(page)).toEqual(["home", "servizi", "contatti"]);
        expect(await page.evaluate(() => (document.getElementById("site-menu") as HTMLElement).offsetHeight > 0)).toBe(true);
        await page.click("nav a[href='#/contatti']");
        const offset = await page.evaluate(() => Math.abs(document.getElementById("/contatti")!.getBoundingClientRect().top));
        expect(offset).toBeLessThan(2);
        expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
        await page.close();
    });

    // Measured in Chrome: a fragment navigation inside a sandboxed srcdoc frame adds no history
    // entry (history.length stays 1), so Back is not part of the preview; links and go() are.
    it("routes inside the workspace preview (sandboxed srcdoc frame): links, go and refusal", async () => {
        const inner = applyAndyRuntime(SITE.replace('<script src="script.js"></script>', `<script>
            var out = [];
            function report() { parent.postMessage({ done: out }, "*"); }
            window.addEventListener("load", function () {
              out.push("start:" + Andy.site.current());
              document.addEventListener("andy:refused", function (e) {
                out.push("refused:" + e.detail.code + ":" + location.hash + ":" + Andy.site.current());
                if (out.length === 3) Andy.site.go("home");
              });
              Andy.site.onPage(function (e) {
                out.push("page:" + e.id + ":" + location.hash + ":" + !document.querySelector("[data-andy-page='" + e.id + "']").hidden);
                if (e.id === "servizi") document.getElementById("bad").click();
                else if (e.id === "home") { out.push("go-nope:" + Andy.site.go("nope") + ":" + Andy.site.current()); report(); }
              });
              document.querySelector("footer a[href='#/servizi']").click();
            });
        </script>`), { delivery: "inline-preview" }).html;
        const shell = `<!doctype html><html><body><script>
            window.addEventListener("message", function (event) { if (event.data && event.data.done) window.done = event.data.done; });
            var frame = document.createElement("iframe");
            frame.setAttribute("sandbox", "allow-scripts");
            frame.srcdoc = ${JSON.stringify(inner).replace(/<\//g, "<\\/")};
            document.body.appendChild(frame);
        </script></body></html>`;
        const page = await browser.newPage();
        await page.setContent(shell, { waitUntil: "load" });
        await page.waitForFunction(() => Array.isArray((window as unknown as SiteWindow).done), { timeout: 10_000 });
        expect(await page.evaluate(() => (window as unknown as SiteWindow).done)).toEqual([
            "start:home", "page:servizi:#/servizi:true", "refused:SITE_PAGE_NOT_FOUND:#/servizi:servizi",
            "page:home:#/home:true", "refused:SITE_PAGE_NOT_FOUND:#/home:home", "go-nope:false:home",
        ]);
        await page.close();
    });
});
