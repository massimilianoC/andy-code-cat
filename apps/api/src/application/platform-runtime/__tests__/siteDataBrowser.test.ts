/**
 * `Andy.data` in a real browser (D3b, PROMPT_PIPELINE_AND_CONTRACTS_REVIEW §8.11): a published
 * multi-page site under `script-src 'self'` with a category → events list, a detail page reached
 * from a list item, the same site with scripts off, failures shown as notices (never as empty
 * lists), and the workspace preview reading its data inline (sandboxed srcdoc).
 *
 * The site's data route is served here by the in-memory query of the runtime over the published
 * records; that the public route answers the same is the parity test of siteData.e2e.test.ts.
 * Needs a Chrome or Chromium binary (see andyRuntimeBrowser.test.ts); without one the suite is
 * reported as skipped, never as passed.
 */
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import puppeteer, { type Browser, type Page } from "puppeteer";
import { ANDY_DATA_QUERY_SOURCE, applyAndyRuntime, type SiteDataDataset } from "@andy-code-cat/contracts";
import { prepareArtifactServices } from "../prepareArtifactServices";

const CHROME = [
    process.env.PUPPETEER_EXECUTABLE_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
].find((candidate): candidate is string => Boolean(candidate) && fs.existsSync(candidate!));

if (!CHROME) console.warn("[siteDataBrowser] SKIPPED: no Chrome/Chromium binary (set PUPPETEER_EXECUTABLE_PATH)");

const SITE = `<!doctype html><html lang="it"><head><meta charset="utf-8"><title>Escursioni</title></head><body>
<nav><a href='#/home'>Home</a> <a href='#/programma'>Programma</a></nav>
<main>
<section data-andy-page='home'><h1>Escursioni</h1>
  <div id='by-category' data-andy-list='categories' data-andy-sort='position' data-andy-limit='12'>
    <template><section class='category'><h2 data-andy-field='name'></h2>
      <ul data-andy-list='events' data-andy-where-category='{key}' data-andy-sort='date'>
        <template><li><a data-andy-link='evento'><span data-andy-field='title'></span></a> <time data-andy-field='date'></time> <b data-andy-if='sold_out'>Esaurito</b></li></template>
        <li data-andy-empty hidden>Nessun evento</li>
      </ul></section></template>
  </div>
</section>
<section data-andy-page='programma'><h2>Programma</h2>
  <div id='all' data-andy-list='events' data-andy-sort='-date' data-andy-limit='2'><template><p class='item'><span data-andy-field='title'></span> — <span data-andy-field='category.name'></span></p></template></div>
  <div id='undeclared' data-andy-list='staff'><template><p data-andy-field='name'></p></template></div>
</section>
<section data-andy-page='evento' data-andy-record='events'><h2 data-andy-field='title'></h2><p>Categoria: <span data-andy-field='category.name'></span></p><time data-andy-field='date'></time><a data-andy-field='link'>Iscriviti</a></section>
</main>
<script src="script.js"></script>
</body></html>`;

const JS = "window.log = []; document.addEventListener('andy:refused', function (e) { window.log.push(e.detail.capability + ':' + e.detail.op + ':' + e.detail.code); });";

const PUBLISHED: SiteDataDataset = {
    collections: {
        categories: {
            fields: [{ id: "name", type: "text", indexed: false }, { id: "position", type: "number", indexed: true }],
            records: [{ key: "corsi", name: "Corsi", position: 2 }, { key: "escursioni", name: "Escursioni", position: 1 }, { key: "vuota", name: "Vuota", position: 3 }],
        },
        events: {
            fields: [
                { id: "title", type: "text", indexed: false }, { id: "date", type: "date", indexed: true },
                { id: "category", type: "ref", indexed: true, collection: "categories" }, { id: "sold_out", type: "boolean", indexed: false }, { id: "link", type: "url", indexed: false },
            ],
            records: [
                { key: "monte-cucco", title: "Monte Cucco", date: "2026-12-10", category: "escursioni", sold_out: true, link: "https://example.com/iscrizioni" },
                { key: "nodi", title: "Corso di nodi", date: "2026-12-03", category: "corsi" },
                { key: "gola", title: "Gola del Furlo", date: "2026-12-05", category: "escursioni" },
            ],
        },
    },
};
const MANIFEST = {
    version: "service-manifest-v2" as const,
    collections: [
        { id: "categories", label: "Categorie", seed: [], fields: [{ id: "name", type: "text" as const, label: "Nome", required: true, indexed: false }, { id: "position", type: "number" as const, label: "Ordine", required: false, indexed: true }] },
        {
            id: "events", label: "Eventi", seed: [], fields: [
                { id: "title", type: "text" as const, label: "Titolo", required: true, indexed: false },
                { id: "date", type: "date" as const, label: "Data", required: true, indexed: true },
                { id: "category", type: "ref" as const, label: "Categoria", required: false, indexed: true, collection: "categories" },
            ],
        },
    ],
};

const query = new Function(`${ANDY_DATA_QUERY_SOURCE}; return andyDataQuery;`)() as (d: SiteDataDataset, name: string, q: unknown, key?: string) => unknown;

interface DataWindow { log: string[]; done?: unknown }

describe.skipIf(!CHROME)("Andy.data in a browser", () => {
    let browser: Browser;
    let server: http.Server;
    let base = "";
    let failData = false;
    const publishId = "ab12cd34";

    beforeAll(async () => {
        browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox"] });
        const prepared = prepareArtifactServices({
            artifacts: { html: SITE, css: "", js: JS },
            serviceManifest: MANIFEST,
            delivery: "external-files",
            publishId,
        });
        const files: Record<string, string> = { "index.html": prepared.artifacts.html, "script.js": JS, ...prepared.runtimeFiles };
        server = http.createServer((req, res) => {
            const url = new URL(req.url ?? "/", "http://site");
            const data = new RegExp(`^/p/${publishId}/_pf/data/([a-z-]+)(?:/([a-z0-9-]+))?$`).exec(url.pathname);
            if (data) {
                if (failData) { res.writeHead(503, { "Content-Type": "application/json" }); res.end("{\"code\":\"DATA_UNAVAILABLE\"}"); return; }
                const q: Record<string, unknown> = {};
                for (const [name, value] of url.searchParams) {
                    if (name === "limit") q.limit = Number(value);
                    else if (name === "expand") q.expand = value.split(",");
                    else if (name.startsWith("where.")) q.where = { ...(q.where as object ?? {}), [name.slice(6)]: value };
                    else q[name] = value;
                }
                try {
                    const body = query(PUBLISHED, data[1]!, q, data[2]);
                    const { source: _source, ...rest } = body as Record<string, unknown>;
                    res.writeHead(200, { "Content-Type": "application/json" });
                    res.end(JSON.stringify(rest));
                } catch (error) {
                    const code = (error as { code: string }).code;
                    res.writeHead(code === "DATA_QUERY_INVALID" ? 400 : 404, { "Content-Type": "application/json" });
                    res.end(JSON.stringify({ code }));
                }
                return;
            }
            const name = url.pathname.replace(`/p/${publishId}/`, "") || "index.html";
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
        await page.setJavaScriptEnabled(javascript);
        await page.goto(base + hash, { waitUntil: "load" });
        if (javascript) await page.waitForFunction(() => !document.querySelector("[aria-busy='true']") && document.querySelectorAll("#by-category > [data-andy-item]").length > 0, { timeout: 10_000 });
        return { page, errors };
    }

    it("renders categories with their events, from the published records, without page errors", async () => {
        const { page, errors } = await open();
        const categories = await page.evaluate(() => Array.from(document.querySelectorAll("#by-category > section.category")).map((section) => ({
            key: section.getAttribute("data-andy-item"),
            name: section.querySelector("h2")!.textContent,
            events: Array.from(section.querySelectorAll("li[data-andy-item]")).map((li) => [li.querySelector("span")!.textContent, li.querySelector("time")!.getAttribute("datetime"), li.querySelector("a")!.getAttribute("href"), Boolean(li.querySelector("b"))]),
            empty: !(section.querySelector("[data-andy-empty]") as HTMLElement).hidden,
        })));
        expect(categories).toEqual([
            { key: "escursioni", name: "Escursioni", events: [["Gola del Furlo", "2026-12-05", "#/evento/gola", false], ["Monte Cucco", "2026-12-10", "#/evento/monte-cucco", true]], empty: false },
            { key: "corsi", name: "Corsi", events: [["Corso di nodi", "2026-12-03", "#/evento/nodi", false]], empty: false },
            { key: "vuota", name: "Vuota", events: [], empty: true },
        ]);
        // Dates are written for people, in the page language.
        expect(await page.$eval("li[data-andy-item='gola'] time", (el) => el.textContent)).toMatch(/dicembre 2026/);
        expect(errors).toEqual([]);
        await page.close();
    });

    it("opens a detail page from a list item and fills it from the record", async () => {
        const { page } = await open();
        await page.click("li[data-andy-item='monte-cucco'] a");
        await page.waitForFunction(() => document.querySelector("[data-andy-record]")?.getAttribute("data-andy-key") === "monte-cucco");
        const detail = await page.evaluate(() => {
            const el = document.querySelector("[data-andy-page='evento']") as HTMLElement;
            return { visible: !el.hidden, title: el.querySelector("h2")!.textContent, category: el.querySelector("span")!.textContent, link: el.querySelector("a[data-andy-field]")!.getAttribute("href"), hash: location.hash };
        });
        expect(detail).toEqual({ visible: true, title: "Monte Cucco", category: "Escursioni", link: "https://example.com/iscrizioni", hash: "#/evento/monte-cucco" });
        await page.close();
    });

    it("says so when a record does not exist or a list names an undeclared collection, never an empty list", async () => {
        const { page } = await open("#/evento/nessuno");
        await page.waitForFunction(() => document.querySelector("[data-andy-record] [data-andy-notice]") !== null);
        expect(await page.$eval("[data-andy-record] [data-andy-notice]", (el) => [el.textContent, el.getAttribute("data-andy-code")])).toEqual(["Contenuto non trovato.", "DATA_RECORD_NOT_FOUND"]);
        expect(await page.$eval("#undeclared", (el) => [el.getAttribute("data-andy-state"), el.querySelector("[data-andy-notice]")?.getAttribute("data-andy-code")])).toEqual(["error", "DATA_COLLECTION_NOT_FOUND"]);
        const log = await page.evaluate(() => (window as unknown as DataWindow).log);
        expect(log).toContain("data:list:DATA_COLLECTION_NOT_FOUND");
        expect(log).toContain("data:get:DATA_RECORD_NOT_FOUND");
        expect(await page.$$eval("#all > [data-andy-item]", (items) => items.map((item) => item.textContent))).toEqual(["Monte Cucco — Escursioni", "Gola del Furlo — Escursioni"]);
        await page.close();
    });

    it("shows a notice, not an empty list, when the data route fails", async () => {
        failData = true;
        try {
            const page = await browser.newPage();
            await page.goto(base, { waitUntil: "load" });
            await page.waitForFunction(() => document.querySelector("#by-category")?.getAttribute("data-andy-state") === "error");
            expect(await page.$eval("#by-category [data-andy-notice]", (el) => [el.textContent, el.getAttribute("data-andy-code")])).toEqual(["Contenuti non disponibili.", "DATA_UNAVAILABLE"]);
            expect(await page.$$eval("#by-category > [data-andy-item]", (items) => items.length)).toBe(0);
            await page.close();
        } finally {
            failData = false;
        }
    });

    it("with scripts off renders no list items and keeps every page readable", async () => {
        const { page } = await open("", false);
        expect(await page.$$eval("[data-andy-item]", (items) => items.length)).toBe(0);
        expect(await page.$$eval("[data-andy-page]", (pages) => pages.filter((el) => (el as HTMLElement).offsetHeight > 0).length)).toBe(3);
        await page.close();
    });

    it("reads inline data in the workspace preview (sandboxed srcdoc): examples and drafts marked", async () => {
        const dataset: SiteDataDataset = {
            collections: {
                categories: { ...PUBLISHED.collections.categories!, source: "seed" },
                events: { ...PUBLISHED.collections.events!, source: "project", records: [...PUBLISHED.collections.events!.records, { key: "bozza", title: "Bozza", date: "2026-12-04", category: "corsi", __draft: true }] },
            },
        };
        const inner = applyAndyRuntime(SITE.replace('<script src="script.js"></script>', `<script>
            window.addEventListener("load", function () {
              var wait = setInterval(function () {
                if (document.querySelector("[aria-busy='true']") || !document.querySelector("#by-category > [data-andy-item]")) return;
                clearInterval(wait);
                parent.postMessage({ done: {
                  source: document.getElementById("by-category").getAttribute("data-andy-source"),
                  events: Array.from(document.querySelectorAll("#by-category li[data-andy-item]")).map(function (li) { return li.getAttribute("data-andy-item") + (li.hasAttribute("data-andy-draft") ? "*" : ""); }),
                } }, "*");
              }, 20);
            });
        </script>`), { delivery: "inline-preview", data: { collections: ["categories", "events"], dataset } }).html;
        const shell = `<!doctype html><html><body><script>
            window.addEventListener("message", function (event) { if (event.data && event.data.done) window.done = event.data.done; });
            var frame = document.createElement("iframe");
            frame.setAttribute("sandbox", "allow-scripts");
            frame.srcdoc = ${JSON.stringify(inner).replace(/<\//g, "<\\/")};
            document.body.appendChild(frame);
        </script></body></html>`;
        const page = await browser.newPage();
        await page.setContent(shell, { waitUntil: "load" });
        await page.waitForFunction(() => (window as unknown as DataWindow).done !== undefined, { timeout: 10_000 });
        expect(await page.evaluate(() => (window as unknown as DataWindow).done)).toEqual({ source: "seed", events: ["gola", "monte-cucco", "nodi", "bozza*"] });
        await page.close();
    });
});
