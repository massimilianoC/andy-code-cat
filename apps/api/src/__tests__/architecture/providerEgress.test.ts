/**
 * Paid provider egress goes through one door (C0, ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §7): the
 * provider gateway, whose transport `application/billing/fetchProviderTransport.ts` holds the only
 * `fetch` to a paid LLM or image provider, and whose usage sink is the only caller of `recordAttempt`.
 *
 * Static, over the source with comments stripped and without scripts, tests and `src/testing/`:
 * - a bare `fetch(`, a `globalThis.fetch(` or an import of an HTTP client (undici, http, https,
 *   axios, node-fetch, got) appears only in the files listed below, each with its reason;
 * - `recordAttempt(` is called only from `application/billing/`.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(__dirname, "../..");

/** Files allowed to reach the network (or to import an HTTP module), with the reason they are not a paid provider. */
const ALLOWED: Record<string, string> = {
    "application/billing/fetchProviderTransport.ts": "THE paid egress: the gateway transport",
    "application/llm/liveProviderCatalog.ts": "GET /models of a provider catalog: free",
    "application/media/fetchGeneratedImageBytes.ts": "downloads the bytes of an already generated image from the provider CDN: not billed",
    "infra/image/PexelsConnector.ts": "stock images (Pexels), not a paid generation provider",
    "infra/image/PixabayConnector.ts": "stock images (Pixabay), not a paid generation provider",
    "infra/image/UnsplashConnector.ts": "stock images (Unsplash), not a paid generation provider",
    "infra/image/ExternalImageDownloader.ts": "downloads user-referenced external images",
    "infra/webReference/": "web reading with a guarded egress proxy",
    "infra/capture/": "page capture (browser)",
    "domain/webReference/WebReference.ts": "declares the static page fetcher port (an interface method named fetch, not a call)",
    "application/exportKit/kitServer.ts": "imports node:http to serve the exported kit locally",
    "application/use-cases/VibePrefill.ts": "imports only STATUS_CODES from http",
    "presentation/http/middlewares/accessLog.ts": "imports only http types for the access log",
};

const BARE_FETCH = /(?<![.\w])fetch\s*\(/;
const GLOBAL_FETCH = /\bglobalThis\s*\.\s*fetch\s*\(/;
const HTTP_IMPORT = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["'](?:node:)?(?:undici|http|https|axios|node-fetch|got)["']/;
const RECORD_ATTEMPT_CALL = /(?<!async\s)\brecordAttempt\s*\(/;

/** The source without comments; strings and template literals are kept as they are. */
function stripComments(source: string): string {
    let out = "";
    let i = 0;
    while (i < source.length) {
        const c = source[i]!;
        const next = source[i + 1];
        if (c === "/" && next === "/") {
            while (i < source.length && source[i] !== "\n") i += 1;
        } else if (c === "/" && next === "*") {
            const end = source.indexOf("*/", i + 2);
            i = end === -1 ? source.length : end + 2;
        } else if (c === "\"" || c === "'" || c === "`") {
            const start = i;
            i += 1;
            while (i < source.length && source[i] !== c) i += source[i] === "\\" ? 2 : 1;
            i += 1;
            out += source.slice(start, i);
        } else {
            out += c;
            i += 1;
        }
    }
    return out;
}

function egress(source: string): boolean {
    const code = stripComments(source);
    return BARE_FETCH.test(code) || GLOBAL_FETCH.test(code) || HTTP_IMPORT.test(code);
}

function isExcluded(rel: string): boolean {
    return /^(scripts|testing)\//.test(rel) || /(^|\/)__tests__\//.test(rel) || /\.test\.tsx?$/.test(rel);
}

function sourceFiles(dir: string): string[] {
    const files: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            files.push(...sourceFiles(full));
        } else if (/\.tsx?$/.test(entry.name)) {
            const rel = path.relative(SRC, full).split(path.sep).join("/");
            if (!isExcluded(rel)) files.push(rel);
        }
    }
    return files;
}

const isAllowed = (rel: string): boolean =>
    Object.keys(ALLOWED).some((entry) => (entry.endsWith("/") ? rel.startsWith(entry) : rel === entry));

describe("provider egress", () => {
    const files = sourceFiles(SRC);

    it("scans the source tree", () => {
        expect(files.length).toBeGreaterThan(100);
    });

    it("lists only existing files and folders in the allow-list", () => {
        for (const entry of Object.keys(ALLOWED)) {
            expect(fs.existsSync(path.join(SRC, entry)), entry).toBe(true);
        }
    });

    it("keeps fetch and HTTP client imports inside the allow-list", () => {
        const offenders = files.filter((rel) => !isAllowed(rel) && egress(fs.readFileSync(path.join(SRC, rel), "utf8")));
        expect(offenders, "route paid provider calls through the ProviderGateway, or allow-list a non-paid file with its reason").toEqual([]);
    });

    it("calls recordAttempt only from application/billing/", () => {
        const offenders = files.filter((rel) => !rel.startsWith("application/billing/")
            && RECORD_ATTEMPT_CALL.test(stripComments(fs.readFileSync(path.join(SRC, rel), "utf8"))));
        expect(offenders).toEqual([]);
    });

    describe("detector", () => {
        it("catches bare fetch, globalThis.fetch and HTTP client imports", () => {
            expect(egress("const r = await fetch(url);")).toBe(true);
            expect(egress("return globalThis.fetch (url, {});")).toBe(true);
            expect(egress("import { request } from \"undici\";")).toBe(true);
            expect(egress("import http from 'node:http';")).toBe(true);
            expect(egress("const axios = require(\"axios\");")).toBe(true);
        });

        it("ignores method calls, comments and look-alikes", () => {
            expect(egress("await this.fetch(url);")).toBe(false);
            expect(egress("await fetcher.fetch(url);")).toBe(false);
            expect(egress("// fetch(url) is forbidden\nconst a = 1;")).toBe(false);
            expect(egress("/* globalThis.fetch(url) */ const a = 1;")).toBe(false);
            expect(egress("async function prefetch(url) {}")).toBe(false);
            expect(egress("import { x } from \"./httpHelpers\";")).toBe(false);
        });

        it("catches a recordAttempt call but not its definition", () => {
            expect(RECORD_ATTEMPT_CALL.test("await service.recordAttempt(row);")).toBe(true);
            expect(RECORD_ATTEMPT_CALL.test("async recordAttempt(priced) {}")).toBe(false);
        });
    });
});
