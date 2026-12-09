import { afterEach, describe, expect, it, vi } from "vitest";
import {
    apiUrl,
    DEFAULT_API_INTERNAL_URL,
    DEFAULT_DEV_API_URL,
    getApiBaseUrl,
    getApiInternalUrl,
    isSameOriginApi,
    resolveAgainstApi,
    SAME_ORIGIN_API_URL,
} from "../apiBase";

const APP = "https://app.example.test";

afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
});

describe("getApiBaseUrl — the one reader of NEXT_PUBLIC_API_URL", () => {
    it("same-origin in the browser: the page's own origin, so one image serves any host", () => {
        vi.stubEnv("NEXT_PUBLIC_API_URL", SAME_ORIGIN_API_URL);
        vi.stubGlobal("window", { location: { origin: APP } });
        expect(isSameOriginApi()).toBe(true);
        expect(getApiBaseUrl()).toBe(APP);
        expect(apiUrl("/v1/auth/refresh")).toBe(`${APP}/v1/auth/refresh`);
        expect(resolveAgainstApi("/p/aa11bb22/")).toBe(`${APP}/p/aa11bb22/`);

        vi.stubGlobal("window", { location: { origin: "https://staging.example.test" } });
        expect(apiUrl("/version")).toBe("https://staging.example.test/version");
    });

    it("same-origin on the server: origin-relative, never an internal or guessed origin", () => {
        vi.stubEnv("NEXT_PUBLIC_API_URL", ` ${SAME_ORIGIN_API_URL} `);
        expect(typeof window).toBe("undefined");
        expect(getApiBaseUrl()).toBe("");
        expect(apiUrl("/p/media/a1")).toBe("/p/media/a1");
        expect(resolveAgainstApi("/p/aa11bb22/")).toBe("/p/aa11bb22/");
        expect(resolveAgainstApi("https://neon.example.test/")).toBe("https://neon.example.test/");
    });

    it("an absolute URL is used as it is, without a trailing slash, in the browser and on the server", () => {
        vi.stubEnv("NEXT_PUBLIC_API_URL", "https://api.example.test/");
        expect(isSameOriginApi()).toBe(false);
        expect(getApiBaseUrl()).toBe("https://api.example.test");
        vi.stubGlobal("window", { location: { origin: APP } });
        expect(getApiBaseUrl()).toBe("https://api.example.test");
        expect(resolveAgainstApi("/p/x/")).toBe("https://api.example.test/p/x/");
    });

    it("unset or empty: the local development API, unchanged", () => {
        vi.stubEnv("NEXT_PUBLIC_API_URL", "");
        expect(getApiBaseUrl()).toBe(DEFAULT_DEV_API_URL);
        vi.stubEnv("NEXT_PUBLIC_API_URL", "http://localhost:4000");
        expect(getApiBaseUrl()).toBe("http://localhost:4000");
    });
});

describe("getApiInternalUrl — the API as the web server reaches it", () => {
    it("API_INTERNAL_URL, or the compose service name", () => {
        vi.stubEnv("API_INTERNAL_URL", "");
        expect(getApiInternalUrl()).toBe(DEFAULT_API_INTERNAL_URL);
        vi.stubEnv("API_INTERNAL_URL", "http://localhost:4000/");
        expect(getApiInternalUrl()).toBe("http://localhost:4000");
    });

    it("is independent of NEXT_PUBLIC_API_URL", () => {
        vi.stubEnv("API_INTERNAL_URL", "");
        vi.stubEnv("NEXT_PUBLIC_API_URL", SAME_ORIGIN_API_URL);
        expect(getApiInternalUrl()).toBe(DEFAULT_API_INTERNAL_URL);
    });
});
