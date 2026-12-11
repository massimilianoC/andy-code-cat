import { describe, expect, it } from "vitest";
import { PUBLIC_WEB_POLICY, UrlGuard, type HostResolver } from "../../../domain/webReference/urlGuard";
import { OwnOriginGuard, captureOwnOrigins } from "../captureNetwork";

describe("captureOwnOrigins (B4b review S1)", () => {
    it("keeps an origin the operator set, in every environment", () => {
        expect(captureOwnOrigins("https://sites.example.test", "https://sites.example.test", "production")).toEqual(["https://sites.example.test"]);
    });
    it("drops the localhost fallback in production, so a page never reaches the API on loopback", () => {
        expect(captureOwnOrigins(undefined, "http://localhost:4000", "production")).toEqual([]);
        expect(captureOwnOrigins("  ", "http://localhost:4000", "production")).toEqual([]);
    });
    it("keeps the fallback outside production, for local captures", () => {
        expect(captureOwnOrigins(undefined, "http://localhost:4000", "development")).toEqual(["http://localhost:4000"]);
    });
});

const resolver: HostResolver = async (hostname) => {
    const table: Record<string, string[]> = {
        "api.example.test": ["10.1.2.3"], // the installation's own origin, behind split DNS
        "public.example.test": ["93.184.216.34"],
        "internal.example.test": ["10.20.30.40"],
        localhost: ["127.0.0.1"],
    };
    const answer = table[hostname];
    if (!answer) throw new Error(`ENOTFOUND ${hostname}`);
    return answer;
};

function guard(own: string[]): OwnOriginGuard {
    return new OwnOriginGuard(new UrlGuard(resolver, PUBLIC_WEB_POLICY), resolver, own);
}

describe("OwnOriginGuard", () => {
    it("allows the installation's own origin whatever it resolves to, pinned to the resolved address", async () => {
        const verdict = await guard(["https://api.example.test"]).checkHost("api.example.test", 443, "https:");
        expect(verdict).toMatchObject({ ok: true, address: "10.1.2.3", family: 4, port: 443 });
    });

    it("allows the development origin http://localhost:4000 exactly", async () => {
        const g = guard(["http://localhost:4000"]);
        expect(await g.checkHost("localhost", 4000, "http:")).toMatchObject({ ok: true, address: "127.0.0.1" });
        expect((await g.checkHost("localhost", 27017, "http:")).ok).toBe(false);
        expect((await g.checkHost("localhost", 4000, "https:")).ok).toBe(false);
    });

    it("judges every other origin with the public-web guard", async () => {
        const g = guard(["https://api.example.test"]);
        expect((await g.checkHost("public.example.test", 443, "https:")).ok).toBe(true);
        expect((await g.checkHost("api.example.test", 80, "http:")).ok).toBe(false);
        expect((await g.checkHost("internal.example.test", 443, "https:")).ok).toBe(false);
        expect((await g.checkHost("127.0.0.1", 80, "http:")).ok).toBe(false);
        expect((await g.checkHost("169.254.169.254", 80, "http:")).ok).toBe(false);
        expect((await g.checkHost("mongodb", 27017, "http:")).ok).toBe(false);
    });

    it("ignores an own origin that is not http(s)", async () => {
        const g = guard(["file:///etc", "not a url"]);
        expect((await g.checkHost("localhost", 80, "http:")).ok).toBe(false);
    });
});
