/**
 * Components that reach the API through lib/api/apiBase.ts: with a same-origin build the server
 * render carries no origin (nothing for hydration to disagree with) and the browser calls its own
 * origin.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToString } from "react-dom/server";

vi.mock("@/lib/api/call", () => ({
    getValidAccessToken: vi.fn(async () => "access-token"),
    refreshAccessToken: vi.fn(async () => "fresh-token"),
}));

const APP = "https://staging.example.test";

afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
});

describe("VersionBadge", () => {
    it("renders on the server without calling the API and without any origin in the markup", async () => {
        vi.stubEnv("NEXT_PUBLIC_API_URL", "same-origin");
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);
        const { VersionBadge } = await import("../VersionBadge");
        const html = renderToString(createElement(VersionBadge));
        expect(fetchMock).not.toHaveBeenCalled();
        expect(html).not.toMatch(/https?:\/\//);
        expect(html).not.toContain("localhost");
    });
});

describe("ProjectCard thumbnail", () => {
    it("fetches the thumbnail from the page's own origin with a same-origin build", async () => {
        vi.stubEnv("NEXT_PUBLIC_API_URL", "same-origin");
        vi.stubGlobal("window", { location: { origin: APP } });
        vi.stubGlobal("URL", Object.assign(globalThis.URL, { createObjectURL: () => "blob:thumb" }));
        const fetchMock = vi.fn(async () => new Response(new Blob(["jpg"]), { status: 200 }));
        vi.stubGlobal("fetch", fetchMock);
        const { fetchThumbnailBlobUrl } = await import("../ProjectCard");
        expect(await fetchThumbnailBlobUrl("p1", "s1")).toBe("blob:thumb");
        expect(fetchMock).toHaveBeenCalledWith(`${APP}/v1/projects/p1/preview-snapshots/s1/thumbnail`, expect.objectContaining({
            headers: expect.objectContaining({ Authorization: "Bearer access-token", "x-project-id": "p1" }),
        }));
    });

    it("keeps the local development API when nothing is configured", async () => {
        vi.stubEnv("NEXT_PUBLIC_API_URL", "");
        vi.stubGlobal("URL", Object.assign(globalThis.URL, { createObjectURL: () => "blob:thumb" }));
        const fetchMock = vi.fn(async () => new Response(new Blob(["jpg"]), { status: 200 }));
        vi.stubGlobal("fetch", fetchMock);
        const { fetchThumbnailBlobUrl } = await import("../ProjectCard");
        await fetchThumbnailBlobUrl("p1", "s1");
        expect(fetchMock).toHaveBeenCalledWith("http://localhost:4000/v1/projects/p1/preview-snapshots/s1/thumbnail", expect.anything());
    });
});
