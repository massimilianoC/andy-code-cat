/**
 * Static fetch against a local fixture server (no internet): pinning, manual redirects re-checked at
 * every hop, limits. The guard uses the test-only loopback policy (see fixtureServer.ts).
 */
import http from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { STYLE_READER_USER_AGENT, WebFetchError } from "../../../domain/webReference/WebReference";
import { pinnedLookup, UndiciStaticPageFetcher } from "../UndiciStaticPageFetcher";
import { fixtureGuard, startFixtureServer, type FixtureServer } from "./fixtureServer";

let server: FixtureServer;
const hanging: http.ServerResponse[] = [];

beforeAll(async () => {
    server = await startFixtureServer((req, res) => {
        const url = req.url ?? "/";
        if (url === "/page") {
            res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
            res.end("<!doctype html><html lang=\"it\"><head><title>Caffè</title></head><body>ok</body></html>");
        } else if (url === "/r1") {
            res.writeHead(301, { location: "/r2" }).end();
        } else if (url === "/r2") {
            res.writeHead(302, { location: `http://fixture.test:${server.port}/page` }).end();
        } else if (url === "/to-private") {
            res.writeHead(302, { location: "http://internal.test/admin" }).end();
        } else if (url === "/to-metadata") {
            res.writeHead(307, { location: "http://169.254.169.254/latest/meta-data/" }).end();
        } else if (url === "/to-file") {
            res.writeHead(302, { location: "file:///etc/passwd" }).end();
        } else if (url === "/loop") {
            res.writeHead(302, { location: "/loop" }).end();
        } else if (url === "/image") {
            res.writeHead(200, { "content-type": "image/png" }).end("PNG");
        } else if (url === "/huge-declared") {
            res.writeHead(200, { "content-type": "text/html", "content-length": String(11 * 1024 * 1024) });
            res.end();
        } else if (url === "/huge-chunked") {
            res.writeHead(200, { "content-type": "text/html" });
            const chunk = Buffer.alloc(1024 * 1024, 97);
            let sent = 0;
            const push = () => {
                while (sent < 11 && res.write(chunk)) sent++;
                if (sent >= 11) res.end();
                else res.once("drain", () => { sent++; push(); });
            };
            push();
        } else if (url === "/big-headers") {
            res.writeHead(200, { "content-type": "text/html", "x-padding": "a".repeat(70 * 1024) }).end("x");
        } else if (url === "/forbidden") {
            res.writeHead(403, { "content-type": "text/html" }).end("<title>Just a moment...</title>");
        } else if (url === "/hang") {
            hanging.push(res); // never answers
        } else {
            res.writeHead(404).end();
        }
    });
});

afterAll(async () => {
    for (const res of hanging) res.destroy();
    await server.close();
});

async function fetchError(promise: Promise<unknown>): Promise<WebFetchError> {
    try {
        await promise;
    } catch (error) {
        if (error instanceof WebFetchError) return error;
        throw error;
    }
    throw new Error("expected a WebFetchError");
}

describe("pinnedLookup", () => {
    it("answers with the validated address whatever name it is asked for", async () => {
        const lookup = pinnedLookup("93.184.216.34", 4) as unknown as (h: string, o: { all?: boolean }, cb: (...args: unknown[]) => void) => void;
        const single = await new Promise((resolve) => lookup("evil.example", {}, (...args) => resolve(args)));
        expect(single).toEqual([null, "93.184.216.34", 4]);
        const all = await new Promise((resolve) => lookup("evil.example", { all: true }, (...args) => resolve(args)));
        expect(all).toEqual([null, [{ address: "93.184.216.34", family: 4 }]]);
    });
});

describe("UndiciStaticPageFetcher", () => {
    const fetcher = new UndiciStaticPageFetcher(fixtureGuard());

    it("fetches through the pinned address a name only the injected resolver knows, with an honest UA", async () => {
        const page = await fetcher.fetch(`${server.origin}/page`);
        expect(page).toMatchObject({ status: 200, contentType: "text/html", finalUrl: `${server.origin}/page`, redirects: [] });
        expect(page.html).toContain("<title>Caffè</title>");
        const seen = server.requests.find((r) => r.url === "/page")!;
        expect(seen.headers["user-agent"]).toBe(STYLE_READER_USER_AGENT);
        expect(seen.headers.host).toBe(`fixture.test:${server.port}`);
    });

    it("follows redirects by hand and records every hop", async () => {
        const page = await fetcher.fetch(`${server.origin}/r1`);
        expect(page.finalUrl).toBe(`${server.origin}/page`);
        expect(page.redirects).toEqual([`${server.origin}/r2`, `${server.origin}/page`]);
    });

    it.each([
        ["/to-private", /internal\.test → 10\.0\.0\.5/],
        ["/to-metadata", /169\.254\.169\.254/],
        ["/to-file", /scheme file:/],
    ])("refuses a redirect %s before connecting", async (path, reason) => {
        const error = await fetchError(fetcher.fetch(`${server.origin}${path}`));
        expect(error.code).toBe("refused");
        expect(error.message).toMatch(/^redirect to /);
        expect(error.message).toMatch(reason);
    });

    it("stops after five redirects", async () => {
        expect((await fetchError(fetcher.fetch(`${server.origin}/loop`))).code).toBe("too_many_redirects");
    });

    it("accepts only web pages", async () => {
        expect((await fetchError(fetcher.fetch(`${server.origin}/image`))).code).toBe("content_type");
    });

    it("caps the body (declared and streamed) and the headers", async () => {
        expect((await fetchError(fetcher.fetch(`${server.origin}/huge-declared`))).code).toBe("too_large");
        expect((await fetchError(fetcher.fetch(`${server.origin}/huge-chunked`))).code).toBe("too_large");
        expect((await fetchError(fetcher.fetch(`${server.origin}/big-headers`))).code).toBe("too_large");
    });

    it("returns an error status with its body for classification", async () => {
        const page = await fetcher.fetch(`${server.origin}/forbidden`);
        expect(page.status).toBe(403);
        expect(page.html).toContain("Just a moment");
    });

    it("times out (timeout clamped to at least 2 s)", async () => {
        const quick = new UndiciStaticPageFetcher(fixtureGuard(), 10);
        const started = Date.now();
        expect((await fetchError(quick.fetch(`${server.origin}/hang`))).code).toBe("timeout");
        expect(Date.now() - started).toBeGreaterThanOrEqual(1_900);
    });

    it("reports a caller abort as aborted", async () => {
        const controller = new AbortController();
        setTimeout(() => controller.abort(), 100);
        expect((await fetchError(fetcher.fetch(`${server.origin}/hang`, { signal: controller.signal }))).code).toBe("aborted");
    });

    it("refuses a private first URL without connecting", async () => {
        const before = server.requests.length;
        const error = await fetchError(fetcher.fetch("http://internal.test/"));
        expect(error.code).toBe("refused");
        expect(server.requests.length).toBe(before);
    });
});
