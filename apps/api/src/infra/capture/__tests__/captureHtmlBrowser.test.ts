/**
 * captureHtml in a real headless Chrome: the page's own origin loads, every private, loopback,
 * link-local or local-name destination is refused, and nothing reaches the fixture server except
 * through the allowed origin. The guard is the production public-web guard plus one own origin
 * ("fixture.test", which only the test resolver knows, on 127.0.0.1).
 *
 * Needs a Chrome or Chromium binary: PUPPETEER_EXECUTABLE_PATH, or a system install at a standard
 * path. Without one the suite is reported as skipped, with the reason, never as passed.
 */
import fs from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PUBLIC_WEB_POLICY, UrlGuard, type HostResolver } from "../../../domain/webReference/urlGuard";
import { startFixtureServer, type FixtureServer } from "../../webReference/__tests__/fixtureServer";
import { OwnOriginGuard } from "../captureNetwork";
import { captureHtml } from "../PuppeteerCaptureService";

const CHROME = [
    process.env.PUPPETEER_EXECUTABLE_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
].find((candidate): candidate is string => Boolean(candidate) && fs.existsSync(candidate!));
if (!CHROME) console.warn("[captureHtmlBrowser] SKIPPED: no Chrome/Chromium binary (set PUPPETEER_EXECUTABLE_PATH)");

const PIXEL_PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

const resolver: HostResolver = async (hostname) => {
    const table: Record<string, string[]> = {
        "fixture.test": ["127.0.0.1"],
        "rebind.test": ["127.0.0.1"],
        "metadata.test": ["169.254.169.254"],
    };
    const answer = table[hostname];
    if (!answer) throw new Error(`ENOTFOUND ${hostname}`);
    return answer;
};

describe.skipIf(!CHROME)("captureHtml network boundary (real Chrome)", () => {
    let server: FixtureServer;
    const previousPath = process.env.PUPPETEER_EXECUTABLE_PATH;

    beforeAll(async () => {
        process.env.PUPPETEER_EXECUTABLE_PATH = CHROME;
        server = await startFixtureServer((req, res) => {
            if (req.url?.endsWith(".png")) {
                res.writeHead(200, { "content-type": "image/png" }).end(PIXEL_PNG);
                return;
            }
            res.writeHead(200, { "content-type": "text/plain" }).end("secret");
        });
    });

    afterAll(async () => {
        if (previousPath === undefined) delete process.env.PUPPETEER_EXECUTABLE_PATH;
        else process.env.PUPPETEER_EXECUTABLE_PATH = previousPath;
        await server?.close();
    });

    it("loads the own origin and refuses loopback, link-local, docker names and other schemes", async () => {
        const port = server.port;
        const html = `<!doctype html><html><body><h1>Capture</h1>
<img src="http://fixture.test:${port}/own.png" width="40" height="40">
<img src="http://127.0.0.1:${port}/loopback.png">
<img src="http://localhost:${port}/localhost.png">
<img src="http://rebind.test:${port}/rebind.png">
<iframe src="http://169.254.169.254/latest/meta-data/"></iframe>
<iframe src="http://metadata.test/latest/meta-data/"></iframe>
<img src="http://mongodb:27017/mongo.png">
<iframe src="file:///etc/passwd"></iframe>
<script>
  fetch("http://127.0.0.1:${port}/fetch-loopback").catch(function () {});
  fetch("http://api:4000/health").catch(function () {});
  try { new WebSocket("ws://127.0.0.1:${port}/ws"); } catch (e) {}
</script>
</body></html>`;
        const refused: string[] = [];
        const jpg = await captureHtml(html, "jpg", {
            guard: new OwnOriginGuard(new UrlGuard(resolver, PUBLIC_WEB_POLICY), resolver, [`http://fixture.test:${port}`]),
            onRefused: (host) => refused.push(host),
        });

        expect(jpg.subarray(0, 2).toString("hex")).toBe("ffd8"); // a JPEG
        const paths = server.requests.map((r) => r.url);
        expect(paths).toContain("/own.png");
        // Nothing else reached the server: not by IP, not by "localhost", not by another name for it.
        expect(paths.filter((p) => p !== "/own.png")).toEqual([]);
        expect(refused).toEqual(expect.arrayContaining(["127.0.0.1", "localhost", "rebind.test", "169.254.169.254", "metadata.test", "mongodb", "api"]));
    }, 90_000);
});
