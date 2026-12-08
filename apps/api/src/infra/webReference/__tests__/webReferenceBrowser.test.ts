/**
 * ReadWebReference end to end in a real headless Chrome against a local fixture site (no internet).
 *
 * The site is served on 127.0.0.1 under the name "fixture.test", which only the test resolver knows:
 * the page loading at all proves Chrome went through the guarded proxy and never resolved a name
 * itself. The guard uses the test-only loopback policy (fixtureServer.ts).
 *
 * Needs a Chrome or Chromium binary: PUPPETEER_EXECUTABLE_PATH, or a system install at a standard
 * path. Without one the suite is reported as skipped, with the reason, never as passed.
 */
import fs from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ReadWebReference } from "../../../application/webReference/ReadWebReference";
import { renderWebReferenceContext } from "../../../application/webReference/renderWebReferenceContext";
import { PuppeteerWebPageCapturer } from "../PuppeteerWebPageCapturer";
import { UndiciStaticPageFetcher } from "../UndiciStaticPageFetcher";
import { fixtureGuard, startFixtureServer, type FixtureServer } from "./fixtureServer";

const CHROME = [
    process.env.PUPPETEER_EXECUTABLE_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
].find((candidate): candidate is string => Boolean(candidate) && fs.existsSync(candidate!));

// The capturer refuses to run as root (no unsandboxed Chrome): there the suite cannot run.
const RUNS_AS_ROOT = typeof process.getuid === "function" && process.getuid() === 0;
if (!CHROME) console.warn("[webReferenceBrowser] SKIPPED: no Chrome/Chromium binary (set PUPPETEER_EXECUTABLE_PATH)");
if (RUNS_AS_ROOT) console.warn("[webReferenceBrowser] SKIPPED: running as root; the capturer refuses an unsandboxed Chrome");

const HERO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="#0ea5e9"/></svg>`;
const LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40"><rect width="120" height="40" fill="#e11d48"/></svg>`;

function sitePage(port: number): string {
    return `<!doctype html><html lang="it"><head><meta charset="utf-8">
<title>Forno Fixture</title><meta name="description" content="Un forno di prova">
<meta property="og:image" content="http://fixture.test:${port}/hero.svg">
<style>
:root { --brand-primary: #e11d48; --radius-card: 16px; --tw-shadow: 0 0 #0000; }
body { margin: 0; background: #fdfaf6; color: #1c1917; font-family: Arial, Helvetica, sans-serif; font-size: 17px; line-height: 1.6; }
h1, h2, h3 { font-family: Georgia, "Times New Roman", serif; }
h1 { font-size: 56px; } h2 { font-size: 36px; }
header { display: flex; justify-content: space-between; align-items: center; padding: 16px 48px; background: #fdfaf6; }
nav a { color: #e11d48; margin-left: 24px; }
section { padding: 96px 48px; }
.hero { display: flex; gap: 48px; align-items: center; min-height: 600px; }
.hero > div { width: 50%; }
.features .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 24px; }
.card { background: #ffffff; border-radius: 16px; padding: 24px; box-shadow: 0 4px 12px rgba(0,0,0,.08); }
.testimonials { background: #f5f0e8; }
.cta { background: #1c1917; color: #fdfaf6; text-align: center; }
.btn { display: inline-block; background: #e11d48; color: #fff; padding: 14px 28px; border-radius: 999px; text-decoration: none; font-weight: 600; }
footer { background: #0c0a09; color: #a8a29e; padding: 48px; }
#cookie-bar { position: fixed; bottom: 0; left: 0; right: 0; background: #123456; color: #fff; padding: 40px; z-index: 10; }
</style></head><body>
<header><a href="/"><img class="site-logo" src="/logo.svg" alt="Forno Fixture" width="120" height="40"></a>
<nav><a href="/">Home</a><a href="/menu">Menu</a><a href="/contatti">Contatti</a></nav></header>
<main>
<section class="hero"><div><h1>Pane buono ogni mattina</h1><p>Il nostro forno impasta con lievito madre da tre generazioni, e tu lo senti dal primo morso. Vieni a trovarci!</p>
<a class="btn" href="/menu">Scopri il menu</a></div><div><img src="/hero.svg" alt="Forno" width="600" height="400"></div></section>
<section class="features"><h2>Cosa facciamo</h2><div class="grid">
<div class="card"><h3>Pane</h3><p>Pagnotte di grano antico cotte a legna ogni giorno, con farine macinate a pietra.</p></div>
<div class="card"><h3>Dolci</h3><p>Crostate e biscotti della tradizione, preparati in piccole quantità ogni mattina.</p></div>
<div class="card"><h3>Pizza</h3><p>Pizza al taglio con lunga lievitazione, condita con prodotti del territorio.</p></div>
</div></section>
<section class="testimonials"><h2>Dicono di noi</h2><blockquote>Il miglior pane del quartiere, da anni.</blockquote><blockquote>Gentilezza e qualità ogni giorno.</blockquote></section>
<section class="cta"><h2>Ordina per domani</h2><a class="btn" href="/ordina">Prenota ora</a></section>
</main>
<footer><p>© 2026 Forno Fixture — P. IVA 00000000000</p></footer>
<div id="cookie-bar">Usiamo i cookie per migliorare il sito. Accetta o rifiuta.</div>
<img src="http://internal.test/track.gif" alt="" width="1" height="1">
<script>
  try { new WebSocket("ws://fixture.test:${port}/live"); } catch (e) {}
  // A worker has the native constructor and escapes the page-level blocks: its WebSocket to a private
  // host must still be refused by the guarded proxy.
  try {
    var code = "try { new WebSocket('ws://socket.internal.test/live-worker'); } catch (e) {}";
    new Worker(URL.createObjectURL(new Blob([code], { type: "text/javascript" })));
  } catch (e) {}
  fetch("http://metadata.test/latest/meta-data/").catch(function () {});
</script>
</body></html>`;
}

describe.skipIf(!CHROME || RUNS_AS_ROOT)("web reference in a real browser (local fixture site)", () => {
    let server: FixtureServer;
    let useCase: ReadWebReference;

    beforeAll(async () => {
        server = await startFixtureServer((req, res) => {
            const ua = String(req.headers["user-agent"] ?? "");
            if (req.url === "/") {
                res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(sitePage(server.port));
            } else if (req.url === "/challenge") {
                // A wall only the browser sees: the static fetch gets a normal page.
                const wall = /Chrome/.test(ua);
                res.writeHead(200, { "content-type": "text/html" }).end(wall
                    ? "<html><head><title>Just a moment...</title></head><body><div id=\"challenge-form\"></div></body></html>"
                    : "<html><head><title>ok</title></head><body>ok</body></html>");
            } else if (req.url === "/hero.svg" || req.url === "/logo.svg") {
                res.writeHead(200, { "content-type": "image/svg+xml" }).end(req.url === "/hero.svg" ? HERO_SVG : LOGO_SVG);
            } else {
                res.writeHead(404).end();
            }
        });
        const guard = fixtureGuard();
        useCase = new ReadWebReference({
            guard,
            fetcher: new UndiciStaticPageFetcher(guard),
            capturer: new PuppeteerWebPageCapturer(guard, { executablePath: CHROME }),
        });
    }, 30_000);
    afterAll(async () => { await server?.close(); });

    it("reads tokens, outline, meta and screenshots, and refuses private sub-requests", async () => {
        const [result] = await useCase.execute({ urls: [`${server.origin}/`] });
        expect(result!.reason).toBeNull();
        expect(result!.status).toBe("ready");
        const tokens = result!.tokens!;

        expect(tokens.theme).toBe("light");
        expect(tokens.palette.background).toBe("#fdfaf6");
        expect(tokens.palette.accents).toContain("#e11d48");
        expect(tokens.palette.text).toBe("#1c1917");
        // The cookie bar was hidden before measuring: its colour is not in the palette.
        expect(tokens.palette.ranked.map((c) => c.hex)).not.toContain("#123456");
        expect(result!.textSample).not.toMatch(/cookie/i);

        expect(tokens.typography.heading).toMatchObject({ family: "Georgia", generic: "serif" });
        expect(tokens.typography.body).toMatchObject({ family: "Arial", generic: "sans-serif", sizePx: 17 });
        expect(tokens.typography.scale.h1).toBe(56);
        expect(tokens.shape.buttonRadiusPx).toBe(999);
        expect(tokens.shape.radiusPx).toContain(16);
        expect(tokens.spacing.sectionPaddingPx).toBe(96);
        expect(tokens.cssVariables).toEqual(expect.arrayContaining([{ name: "--brand-primary", value: "#e11d48" }, { name: "--radius-card", value: "16px" }]));

        const roles = result!.outline.map((s) => s.role);
        expect(roles).toEqual(["header", "hero", "features", "testimonials", "cta", "footer"]);
        expect(result!.outline.find((s) => s.role === "features")!.columns).toBe(3);
        expect(result!.outline.find((s) => s.role === "hero")!.media).toBe("right");
        expect(result!.outline.find((s) => s.role === "footer")!.tone).toBe("dark");

        expect(result!.meta).toMatchObject({ title: "Forno Fixture", lang: "it", description: "Un forno di prova" });
        expect(result!.logoCandidates[0]).toMatchObject({ kind: "img", alt: "Forno Fixture" });
        expect(result!.images.some((i) => i.src.endsWith("/hero.svg"))).toBe(true);
        expect(result!.tone).toMatchObject({ lang: "it" });

        const jpeg = (b: Buffer) => b[0] === 0xff && b[1] === 0xd8;
        expect(jpeg(result!.screenshots!.desktop)).toBe(true);
        expect(jpeg(result!.screenshots!.desktopFullPage)).toBe(true);
        expect(jpeg(result!.screenshots!.mobile)).toBe(true);

        const trace = result!.trace.capture!;
        expect(trace.refusedHosts.map((r) => r.host)).toEqual(expect.arrayContaining(["internal.test", "metadata.test"]));
        expect(trace.blockedRequests).toBeGreaterThan(0);
        expect(trace.transferCapReached).toBe(false);
        // No WebSocket handshake from the page ever reached the fixture (the server records upgrades).
        expect(server.requests.filter((r) => r.upgrade).map((r) => r.url)).toEqual([]);
        // The worker's WebSocket to a private host was refused by the proxy (the real boundary).
        expect(trace.refusedHosts.map((r) => r.host)).toContain("socket.internal.test");

        const block = renderWebReferenceContext(result!);
        expect(block).toContain(`## STYLE REFERENCE (fixture.test)`);
        expect(block).toContain("#e11d48");
        expect(block).toContain("header → hero");
        expect(block).toContain("--brand-primary: #e11d48");
        expect(block).toContain("corners rounded");
        // Page text appears only in the marked tone sample, never in the structure or elsewhere.
        const outsideSample = block.split("\n").filter((line) => !line.startsWith("Tone sample")).join("\n");
        expect(outsideSample).not.toContain("Pane buono");
        expect(outsideSample).not.toContain("Forno Fixture");
    }, 60_000);

    it("a challenge that only the browser sees makes the reference unreadable", async () => {
        const [result] = await useCase.execute({ urls: [`${server.origin}/challenge`] });
        expect(result).toMatchObject({ status: "unreadable", tokens: null });
        expect(result!.reason).toMatch(/Cloudflare/);
    }, 60_000);
});
