/**
 * Installation-wide noindex on the app's own origin (SEO_PUBLISHED_SITES.md): the web server reads
 * PlatformConfig.seo.indexing from the API (GET /v1/platform/indexing at API_INTERNAL_URL) and
 * answers robots.txt and X-Robots-Tag accordingly. Exercises the real middleware and route handler
 * with the API stubbed at the fetch boundary.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { middleware } from "../../middleware";
import { GET as robotsTxt } from "../../app/robots.txt/route";
import { appRobotsTxt, INSTANCE_INDEXING_TTL_MS, readInstanceIndexing, resetInstanceIndexingForTests } from "../instanceIndexing";

const APP = "https://app.example.test";
let indexing: boolean | "down" = true;
const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (!url.endsWith("/v1/platform/indexing")) throw new Error(`unexpected fetch ${url}`);
    if (indexing === "down") throw new Error("ECONNREFUSED");
    return new Response(JSON.stringify({ indexing }), { headers: { "content-type": "application/json" } });
});

beforeEach(() => {
    resetInstanceIndexingForTests();
    fetchMock.mockClear();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("API_INTERNAL_URL", "http://api.internal.test:4000");
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

describe("app origin on an instance that is never indexed", () => {
    it("every app page answers X-Robots-Tag: noindex, nofollow; robots.txt disallows everything", async () => {
        indexing = false;
        for (const path of ["/", "/login", "/dashboard", "/k/arcade-1"]) {
            const res = await middleware(new NextRequest(`${APP}${path}`));
            expect(res.headers.get("x-robots-tag"), path).toBe("noindex, nofollow");
        }
        const robots = await robotsTxt();
        expect(robots.status).toBe(200);
        expect(robots.headers.get("content-type")).toContain("text/plain");
        expect(await robots.text()).toBe("User-agent: *\nDisallow: /\n");
        expect(fetchMock).toHaveBeenCalledWith("http://api.internal.test:4000/v1/platform/indexing", expect.anything());
        // Read once, then kept for a minute.
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("an indexed instance: no header, robots.txt allows", async () => {
        indexing = true;
        const res = await middleware(new NextRequest(`${APP}/`));
        expect(res.headers.get("x-robots-tag")).toBeNull();
        expect(await (await robotsTxt()).text()).toBe("User-agent: *\nAllow: /\n");
    });

    it("published-site paths are left to the API (it sends the sites' own headers)", async () => {
        indexing = false;
        const res = await middleware(new NextRequest(`${APP}/mio-sito/`));
        expect(res.headers.get("x-middleware-rewrite")).toBe("http://api.internal.test:4000/mio-sito/");
        expect(res.headers.get("x-robots-tag")).toBeNull();
    });

    it("a change reaches the app within the cache time", async () => {
        vi.useFakeTimers({ toFake: ["Date"] });
        indexing = true;
        expect(await readInstanceIndexing()).toBe(true);
        indexing = false;
        expect(await readInstanceIndexing()).toBe(true);
        vi.setSystemTime(Date.now() + INSTANCE_INDEXING_TTL_MS + 1);
        expect(await readInstanceIndexing()).toBe(false);
    });

    it("API unreachable: the last known value stays; never read, robots.txt answers 503 and pages get no header", async () => {
        indexing = "down";
        const robots = await robotsTxt();
        expect(robots.status).toBe(503);
        expect(robots.headers.get("retry-after")).toBe("60");
        expect((await middleware(new NextRequest(`${APP}/`))).headers.get("x-robots-tag")).toBeNull();
        expect(console.warn).toHaveBeenCalled();

        resetInstanceIndexingForTests();
        vi.useFakeTimers({ toFake: ["Date"] });
        indexing = false;
        expect(await readInstanceIndexing()).toBe(false);
        indexing = "down";
        vi.setSystemTime(Date.now() + INSTANCE_INDEXING_TTL_MS + 1);
        expect(await readInstanceIndexing()).toBe(false);
        expect((await middleware(new NextRequest(`${APP}/`))).headers.get("x-robots-tag")).toBe("noindex, nofollow");
    });

    it("robots.txt text", () => {
        expect(appRobotsTxt(false)).toBe("User-agent: *\nDisallow: /\n");
        expect(appRobotsTxt(true)).toBe("User-agent: *\nAllow: /\n");
    });
});
