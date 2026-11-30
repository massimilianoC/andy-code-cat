/**
 * The platform runtime in a real browser (docs/specs/ANDY_RUNTIME.md §6, SDK_PLAN_REVIEW P2 gates):
 * the Arcade compatibility suite (games G0–G3 written against each SDK version) and a published
 * page with a capture form served under `Content-Security-Policy: script-src 'self'`.
 *
 * Needs a Chrome or Chromium binary: PUPPETEER_EXECUTABLE_PATH, or a system install at a standard
 * path. Without one the suite is reported as skipped, with the reason, never as passed.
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

/** What the fixtures leave on `window` for the assertions. */
interface TestWindow {
    started?: boolean;
    result?: unknown;
    Andy: { arcade?: unknown } & Record<string, unknown>;
    AndyArcade?: unknown;
    outcome: string[];
    done?: string[];
}

if (!CHROME) console.warn("[andyRuntimeBrowser] SKIPPED: no Chrome/Chromium binary (set PUPPETEER_EXECUTABLE_PATH)");

function game(body: string): string {
    return `<!doctype html><html><head><meta charset="utf-8"><title>g</title></head><body><canvas id="c" width="320" height="240"></canvas><script>${body}</script></body></html>`;
}

/** A game as the preview and the Arcade deliver it: inline bundle. */
function delivered(html: string, force: "arcade" | null = null): string {
    return applyAndyRuntime(html, { delivery: "inline-preview", force: force ? [force] : undefined }).html;
}

describe.skipIf(!CHROME)("platform runtime in a browser", () => {
    let browser: Browser;
    let page: Page;

    beforeAll(async () => {
        browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox", "--autoplay-policy=no-user-gesture-required"] });
    }, 30_000);
    afterAll(async () => { await browser?.close(); });

    async function open(html: string): Promise<string[]> {
        page = await browser.newPage();
        const errors: string[] = [];
        page.on("pageerror", (error) => errors.push(String(error)));
        await page.setContent(html, { waitUntil: "load" });
        return errors;
    }

    it("G0 — a game that never names the SDK gets no runtime and runs as before", async () => {
        const errors = await open(delivered(game("window.started = true;")));
        expect(await page.evaluate(() => ({ started: (window as unknown as TestWindow).started, andy: typeof (window as unknown as TestWindow).Andy, sdk: typeof (window as unknown as TestWindow).AndyArcade }))).toEqual({ started: true, andy: "undefined", sdk: "undefined" });
        expect(errors).toEqual([]);
        await page.close();
    });

    it("G1 — submitScore only: fire-and-forget, safe outside the shell", async () => {
        const errors = await open(delivered(game("window.result = window.AndyArcade ? AndyArcade.submitScore(1200) : 'missing';")));
        expect(await page.evaluate(() => (window as unknown as TestWindow).result)).toBeUndefined();
        expect(await page.evaluate(() => (window as unknown as TestWindow).Andy.arcade === (window as unknown as TestWindow).AndyArcade)).toBe(true);
        expect(errors).toEqual([]);
        await page.close();
    });

    it("G2 — configure and fit letterbox the canvas", async () => {
        const errors = await open(delivered(game("if (window.AndyArcade) { AndyArcade.configure({ touch: 'dpad', buttons: ['a'] }); AndyArcade.fit(document.getElementById('c'), 320, 240); }")));
        const style = await page.evaluate(() => { const c = document.getElementById("c")!; return { w: c.style.width, h: c.style.height }; });
        expect(style.w).toMatch(/px$/);
        expect(style.h).toMatch(/px$/);
        expect(errors).toEqual([]);
        await page.close();
    });

    it("G3 — saves reject STATE_UNAVAILABLE outside the shell and round-trip inside it", async () => {
        const g3 = game(`
            window.outcome = [];
            AndyArcade.save("slot-1", { level: 3 })
              .then(function (ok) { window.outcome.push("save:" + ok); return AndyArcade.load("slot-1"); })
              .then(function (value) { window.outcome.push("load:" + JSON.stringify(value)); return AndyArcade.load("Bad Key"); })
              .catch(function (error) { window.outcome.push("error:" + error.code); window.parent.postMessage({ done: window.outcome }, "*"); });
        `);
        await open(delivered(g3));
        await page.waitForFunction(() => (window as unknown as TestWindow).outcome.length > 0);
        expect(await page.evaluate(() => (window as unknown as TestWindow).outcome)).toEqual(["error:STATE_UNAVAILABLE"]);
        await page.close();

        // The shell: a parent frame that answers save requests, as the Arcade page does.
        const shell = `<!doctype html><html><body><script>
            var store = {};
            window.addEventListener("message", function (event) {
              var data = event.data || {};
              if (data.done) { window.done = data.done; return; }
              if (data.source !== "andy-arcade" || !data.id) return;
              var answer = { source: "andy-arcade-shell", type: "saveResult", id: data.id, ok: true };
              if (data.type === "save") store[data.key] = data.value;
              if (data.type === "load") answer.value = store[data.key];
              event.source.postMessage(answer, "*");
            });
            var frame = document.createElement("iframe");
            frame.setAttribute("sandbox", "allow-scripts");
            frame.srcdoc = ${JSON.stringify(delivered(g3, "arcade")).replace(/<\//g, "<\\/")};
            document.body.appendChild(frame);
        </script></body></html>`;
        await open(shell);
        await page.waitForFunction(() => Array.isArray((window as unknown as TestWindow).done), { timeout: 10_000 });
        expect(await page.evaluate(() => (window as unknown as TestWindow).done)).toEqual(["save:true", "load:{\"level\":3}", "error:STATE_INVALID"]);
        await page.close();
    });

    it("serves a published capture form under script-src 'self' and submits it", async () => {
        const publishId = "ab12cd34";
        const manifest = {
            version: "service-manifest-v1" as const,
            forms: [{
                id: "contact", kind: "contact" as const, title: "Contatti", purposeKey: "contact-request" as const, submitLabel: "Invia",
                successMessage: "Grazie!", privacyNoticeRef: "project-default" as const,
                steps: [{ id: "one", title: "Uno", fields: [{ id: "email", type: "email" as const, label: "Email", required: true, dataCategory: "contact" as const }] }],
            }],
        };
        const prepared = prepareArtifactServices({
            artifacts: { html: "<!doctype html><html lang=\"it\"><head><title>Sito</title></head><body><div data-andy-form=\"contact\"></div></body></html>", css: "", js: "" },
            serviceManifest: manifest,
            formSettings: { enabled: true, mode: "capture", recipientEmail: "owner@example.com", privacyNotice: { version: "2026-11-01", url: "https://example.com/privacy", controllerName: "Example", contactEmail: "privacy@example.com" } },
            delivery: "external-files",
            publishId,
        });
        const files: Record<string, string> = { "index.html": prepared.artifacts.html, ...prepared.runtimeFiles };
        const received: unknown[] = [];
        const violations: string[] = [];
        const server = http.createServer((req, res) => {
            const url = req.url ?? "/";
            if (req.method === "POST" && url === `/p/${publishId}/_pf/forms/contact/submit`) {
                let body = "";
                req.on("data", (chunk) => { body += chunk; });
                req.on("end", () => { received.push(JSON.parse(body)); res.writeHead(201, { "Content-Type": "application/json" }); res.end("{\"ok\":true}"); });
                return;
            }
            const name = url.replace(`/p/${publishId}/`, "") || "index.html";
            const content = files[name];
            if (content === undefined) { res.writeHead(404); res.end(); return; }
            res.writeHead(200, {
                "Content-Type": name.endsWith(".js") ? "text/javascript" : "text/html",
                "Content-Security-Policy": "script-src 'self'",
            });
            res.end(content);
        });
        await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
        try {
            const { port } = server.address() as AddressInfo;
            page = await browser.newPage();
            page.on("console", (message) => { if (/Content Security Policy/i.test(message.text())) violations.push(message.text()); });
            await page.goto(`http://127.0.0.1:${port}/p/${publishId}/`, { waitUntil: "load" });
            await page.waitForSelector("form[data-pf-mounted='true']", { timeout: 10_000 });
            await page.type("input[name='email']", "ada@example.com");
            const consent = await page.$("input[type='checkbox'][required]");
            if (consent) await consent.click();
            await page.click("button[type='submit']");
            await page.waitForFunction(() => document.querySelector("form")?.getAttribute("data-pf-state") === "success", { timeout: 10_000 });
            expect(received).toEqual([{ fields: expect.objectContaining({ email: "ada@example.com" }) }]);
            expect(violations).toEqual([]);
            expect(await page.evaluate(() => Object.keys((window as unknown as TestWindow).Andy).sort())).toEqual(["modules", "version"]);
            await page.close();
        } finally {
            server.close();
        }
    });
});
