import { describe, expect, it } from "vitest";
import { stripPlatformDelivery, stripSiteSeo, type ServiceManifestV1 } from "@andy-code-cat/contracts";
import {
    buildRobotsTxt,
    buildSeoHead,
    buildSitemapXml,
    clampSeoText,
    computeSiteSeo,
    extractSeoTags,
    injectSeoHead,
    serializeJsonLd,
    siteAbsoluteUrl,
    sitePublicationAddress,
    siteResponseIndexing,
    type SiteSeoInput,
} from "../siteSeo";
import { chooseSeoImage } from "../seoImage";
import { prepareArtifactServices } from "../../platform-runtime/prepareArtifactServices";
import { ingestArtifactSource } from "../../artifacts/ingestArtifactSource";
import type { PublicSitesConfig } from "../../../domain/entities/PlatformConfig";

const SUBDOMAIN: PublicSitesConfig = { urlMode: "subdomain", publicDomain: "sites.example.test", sitesOrigin: "https://beta.example.test" };
const PATH: PublicSitesConfig = { urlMode: "path", publicDomain: "", sitesOrigin: "https://beta.example.test" };
const CANONICAL = "https://mio-sito.sites.example.test/";
const INDEXING_ON = { indexing: true };
const INDEXING_OFF = { indexing: false };

const MODEL_PAGE = [
    "<!doctype html><html lang=\"it\"><head><meta charset=\"utf-8\">",
    "<title>Pizzeria Da Gino a Bologna</title>",
    "<meta name=\"description\" content=\"Pizza napoletana cotta a legna nel centro di Bologna, aperti tutte le sere.\">",
    "<link rel=\"stylesheet\" href=\"style.css\"></head>",
    "<body><main><h1>Da Gino</h1><p>Dal 1970 la pizza napoletana più amata del quartiere, con ingredienti di stagione.</p></main>",
    "<script src=\"script.js\"></script></body></html>",
].join("");

function input(over: Partial<SiteSeoInput> = {}, project: Partial<SiteSeoInput["project"]> = {}): SiteSeoInput {
    return {
        project: { name: "Pizzeria Gino", presetId: "landing", ...project },
        html: MODEL_PAGE,
        canonical: CANONICAL,
        siteUrl: CANONICAL,
        image: null,
        ...over,
    };
}

describe("computeSiteSeo — precedence of every field", () => {
    it("title: override → the model's <title> → project name → h1", () => {
        expect(computeSiteSeo(input({}, { seo: { title: "Gino, la pizza" } }))).toMatchObject({ title: "Gino, la pizza", titleSource: "override" });
        expect(computeSiteSeo(input())).toMatchObject({ title: "Pizzeria Da Gino a Bologna", titleSource: "model" });
        const generic = MODEL_PAGE.replace("Pizzeria Da Gino a Bologna", "Home");
        expect(computeSiteSeo(input({ html: generic }))).toMatchObject({ title: "Pizzeria Gino", titleSource: "name" });
        expect(computeSiteSeo(input({ html: generic }, { name: "Nuovo progetto" }))).toMatchObject({ title: "Da Gino", titleSource: "heading" });
    });

    it("description: override → the model's meta → the synopsis → h1 + first paragraph (≤160)", () => {
        expect(computeSiteSeo(input({}, { seo: { description: "Scritta dall'owner." } }))).toMatchObject({ description: "Scritta dall'owner.", descriptionSource: "override" });
        expect(computeSiteSeo(input()).descriptionSource).toBe("model");
        const noMeta = MODEL_PAGE.replace(/<meta name="description"[^>]*>/, "");
        const userSynopsis = { synopsis: "Il sito della pizzeria di Gino.", source: "user" as const };
        expect(computeSiteSeo(input({ html: noMeta }, { siteMeta: userSynopsis }))).toMatchObject({ description: "Il sito della pizzeria di Gino.", descriptionSource: "synopsis" });
        const fromContent = computeSiteSeo(input({ html: noMeta }));
        expect(fromContent.descriptionSource).toBe("content");
        expect(fromContent.description).toBe("Da Gino. Dal 1970 la pizza napoletana più amata del quartiere, con ingredienti di stagione.");
        const long = noMeta.replace("Dal 1970", "Dal 1970 ".repeat(40));
        expect(computeSiteSeo(input({ html: long })).description.length).toBeLessThanOrEqual(160);
    });

    it("never publishes the raw prompt: a synopsis from sourceRequest, or of unknown origin, falls through", () => {
        const noMeta = MODEL_PAGE.replace(/<meta name="description"[^>]*>/, "");
        const prompt = "fammi un sito per la pizzeria di mio zio gino con il numero 333 1234567";
        for (const siteMeta of [
            { synopsis: prompt, source: "brief" as const, synopsisFrom: "sourceRequest" as const },
            { synopsis: prompt, source: "brief" as const },
        ]) {
            const seo = computeSiteSeo(input({ html: noMeta }, { siteMeta }));
            expect(seo.descriptionSource).toBe("content");
            expect(JSON.stringify(seo)).not.toContain("mio zio");
            expect(buildSeoHead(seo).join("")).not.toContain("mio zio");
        }
        const fromSummary = computeSiteSeo(input({ html: noMeta }, { siteMeta: { synopsis: "Pizzeria a Bologna dal 1970.", source: "brief", synopsisFrom: "projectSummary" } }));
        expect(fromSummary.descriptionSource).toBe("synopsis");
    });

    it("a generic model description falls through", () => {
        const lorem = MODEL_PAGE.replace(/content="Pizza napoletana[^"]*"/, 'content="Lorem ipsum dolor sit amet, consectetur."');
        expect(computeSiteSeo(input({ html: lorem })).descriptionSource).toBe("content");
    });

    it("language: html lang → outputLanguage → siteMeta.language", () => {
        expect(computeSiteSeo(input({}, { outputLanguage: "en" })).language).toBe("it");
        const noLang = MODEL_PAGE.replace(' lang="it"', "");
        expect(computeSiteSeo(input({ html: noLang }, { outputLanguage: "en", siteMeta: { synopsis: "", source: "user", language: "fr" } })).language).toBe("en");
        expect(computeSiteSeo(input({ html: noLang }, { siteMeta: { synopsis: "", source: "user", language: "fr" } })).language).toBe("fr");
        expect(computeSiteSeo(input({ html: noLang })).language).toBeNull();
    });

    it("og:image: card summary_large_image with an image, summary without", () => {
        const image = { source: "cover" as const, url: `${CANONICAL}og-image.png`, mimeType: "image/png", assetId: "a1" };
        expect(computeSiteSeo(input({ image })).twitterCard).toBe("summary_large_image");
        expect(computeSiteSeo(input()).twitterCard).toBe("summary");
        expect(computeSiteSeo(input({ image: { ...image, url: null } })).twitterCard).toBe("summary");
    });

    it("robots: indexable by default with a canonical; noindex when the owner says so or without a publication domain", () => {
        expect(computeSiteSeo(input())).toMatchObject({ indexable: true, robots: "index, follow", noindexReason: null });
        expect(computeSiteSeo(input({}, { seo: { indexable: false } }))).toMatchObject({ indexable: false, robots: "noindex", noindexReason: "owner" });
        expect(computeSiteSeo(input({ canonical: null }))).toMatchObject({ indexable: false, robots: "noindex", noindexReason: "no-publication-domain" });
    });

    it("JSON-LD by preset: VideoGame, PresentationDigitalDocument, else WebSite + WebPage", () => {
        expect(computeSiteSeo(input({}, { presetId: "videogame" })).jsonLd).toMatchObject({ "@type": "VideoGame", name: "Pizzeria Da Gino a Bologna", url: CANONICAL });
        expect(computeSiteSeo(input({}, { presetId: "slideshow" })).jsonLd["@type"]).toBe("PresentationDigitalDocument");
        const site = computeSiteSeo(input()).jsonLd as { "@graph": Array<Record<string, unknown>> };
        expect(site["@graph"].map((node) => node["@type"])).toEqual(["WebSite", "WebPage"]);
        expect(site["@graph"][1]).toMatchObject({ isPartOf: { "@id": `${CANONICAL}#website` }, inLanguage: "it" });
    });
});

describe("buildSeoHead — escaping", () => {
    const hostile = '"><script>alert(1)</script><!-- \' & </title>';

    it("no HTML or attribute injection from titles and descriptions", () => {
        const seo = computeSiteSeo(input({}, { seo: { title: hostile, description: hostile } }));
        const head = buildSeoHead(seo).join("");
        expect(head).not.toContain("<script>alert");
        expect(head).not.toMatch(/content="[^"]*"[^ >]/);
        expect(head).toContain('<title data-andy-seo>"&gt;&lt;script&gt;alert(1)&lt;/script&gt;');
        // Every tag is exactly one element: the strip finds as many as were written.
        expect(extractSeoTags(head)).toHaveLength(buildSeoHead(seo).length);
    });

    it("JSON-LD is valid JSON and cannot close its <script>", () => {
        const seo = computeSiteSeo(input({}, { seo: { title: `</script><script>alert(1)</script>\u2028x`, description: "a & b > c" } }));
        const script = buildSeoHead(seo).find((tag) => tag.startsWith("<script"))!;
        const body = script.replace(/^<script[^>]*>/, "").replace(/<\/script>$/, "");
        expect(body).not.toMatch(/<|>|&|\u2028|\u2029/);
        const parsed = JSON.parse(body) as { "@graph": Array<{ name: string }> };
        expect(parsed["@graph"][0]!.name).toBe(clampSeoText(`</script><script>alert(1)</script> x`, 70));
        expect(serializeJsonLd({ a: "\u2029" })).toBe('{"a":"\\u2029"}');
    });
});

describe("injectSeoHead — the platform wins, stripSiteSeo is the exact inverse", () => {
    const sources = [
        MODEL_PAGE,
        MODEL_PAGE.replace(' lang="it"', ""),
        "<!DOCTYPE html><HTML><HEAD><TITLE>Old</TITLE><META NAME=\"robots\" CONTENT=\"noindex\"></HEAD><BODY><svg><title>icon</title></svg></BODY></HTML>",
        [
            "<html><head><title>Mio</title><link rel=\"canonical\" href=\"https://evil.example/\">",
            "<meta property=\"og:title\" content=\"x\"><meta name='twitter:card' content='summary'>",
            "<script type=\"application/ld+json\">{\"@type\":\"Organization\"}</script>",
            "<meta name=\"viewport\" content=\"width=device-width\"></head><body><p>x</p></body></html>",
        ].join("\n"),
        "<p>no head at all</p>",
    ];

    it("strip(inject(s)) === s for every source, and injecting twice changes nothing", () => {
        for (const source of sources) {
            const seo = computeSiteSeo(input({ html: source }, { outputLanguage: "it" }));
            const once = injectSeoHead(source, seo).html;
            expect(stripSiteSeo(once)).toBe(source);
            expect(stripPlatformDelivery(once).html).toBe(source);
            expect(injectSeoHead(once, seo).html).toBe(once);
        }
    });

    it("sets aside the model's own platform tags, keeps the rest, and adds the language only when missing", () => {
        const source = sources[3]!;
        const { html, injected, setAside } = injectSeoHead(source, computeSiteSeo(input({ html: source }, { outputLanguage: "it" })));
        expect(injected).toBe(true);
        expect(setAside).toBe(5);
        expect(html.match(/<link rel="canonical"/g)).toHaveLength(1);
        expect(html).toContain(`<link rel="canonical" href="${CANONICAL}" data-andy-seo>`);
        expect(html).toContain('<meta name="viewport" content="width=device-width">');
        expect(html).toContain('<html lang="it" data-andy-seo-lang>');
        expect(html.indexOf("data-andy-seo>")).toBeLessThan(html.indexOf("</head>"));
        // An <svg><title> in the body is not the document title.
        const upper = injectSeoHead(sources[2]!, computeSiteSeo(input({ html: sources[2]! }, { outputLanguage: "it" }))).html;
        expect(upper).toContain("<svg><title>icon</title></svg>");
        expect(upper).toContain("<HTML lang=");
    });

    it("a page without a head is left unchanged", () => {
        expect(injectSeoHead(sources[4]!, computeSiteSeo(input({ html: sources[4]! })))).toEqual({ html: sources[4], injected: false, setAside: 0 });
    });

    it("round trip over the published delivery: strip(seo(render(source))) === source", () => {
        const manifest: ServiceManifestV1 = {
            version: "service-manifest-v1",
            forms: [{
                id: "contact", kind: "contact", title: "Contatto", purposeKey: "contact-request", submitLabel: "Invia",
                successMessage: "Grazie", privacyNoticeRef: "project-default",
                steps: [{ id: "one", title: "Dati", fields: [{ id: "email", type: "email", label: "Email", required: true, dataCategory: "contact" }] }],
            }],
        };
        const source = ingestArtifactSource({
            html: "<!doctype html><html><head><title>Gino</title><link rel=\"stylesheet\" href=\"style.css\"></head><body><main><h1>Gino</h1><div data-andy-form=\"contact\"></div></main><footer><a data-andy-legal=\"privacy\">Privacy</a></footer><script src=\"script.js\"></script></body></html>",
            css: "body{margin:0}",
            js: "console.log('ok');",
        }).artifacts;
        const rendered = prepareArtifactServices({
            artifacts: source, serviceManifest: manifest, delivery: "external-files", publishId: "ab12cd34",
            formSettings: { enabled: true, mode: "capture", privacyNotice: { version: "1", url: "https://example.com/p", controllerName: "X", contactEmail: "x@example.com" } },
        }).artifacts.html;
        const published = injectSeoHead(rendered, computeSiteSeo(input({ html: source.html }, { outputLanguage: "it" }))).html;
        const back = stripPlatformDelivery(published);
        expect(back.html).toBe(source.html);
        expect(back.removed.seo).toBe(true);
        // The ingress gives the same version back from the published page.
        expect(ingestArtifactSource({ ...source, html: published }).artifacts.html).toBe(source.html);
    });
});

describe("addresses, headers, robots.txt and sitemap.xml", () => {
    const withSlug = { publishId: "ab12cd34", customSlug: "mio-sito" };

    it("sitePublicationAddress: the third-level address in subdomain mode, nothing in path mode", () => {
        expect(sitePublicationAddress({ deployment: withSlug, platformSeo: INDEXING_ON, publicSitesConfig: SUBDOMAIN })).toEqual({ canonicalUrl: CANONICAL, indexableHost: "mio-sito.sites.example.test", instanceNoindex: false });
        expect(sitePublicationAddress({ deployment: { publishId: "ab12cd34" }, platformSeo: INDEXING_ON, publicSitesConfig: SUBDOMAIN }).canonicalUrl).toBe("https://ab12cd34.sites.example.test/");
        expect(sitePublicationAddress({ deployment: withSlug, platformSeo: INDEXING_ON, publicSitesConfig: { ...SUBDOMAIN, reservedLabels: ["mio-sito"] } }).indexableHost).toBe("ab12cd34.sites.example.test");
        expect(sitePublicationAddress({ deployment: withSlug, platformSeo: INDEXING_ON, publicSitesConfig: { ...SUBDOMAIN, publicPort: 8443 } }).canonicalUrl).toBe("https://mio-sito.sites.example.test:8443/");
        expect(sitePublicationAddress({ deployment: withSlug, platformSeo: INDEXING_ON, publicSitesConfig: PATH })).toEqual({ canonicalUrl: null, indexableHost: null, instanceNoindex: false });
        // Planned per-site publication domains: the site's own domain wins over the configured one.
        expect(sitePublicationAddress({ deployment: withSlug, platformSeo: INDEXING_ON, publicSitesConfig: PATH, siteDomain: "other.example.test" }).canonicalUrl).toBe("https://mio-sito.other.example.test/");
        expect(siteAbsoluteUrl(withSlug, PATH)).toBe("https://beta.example.test/mio-sito/");
    });

    it("headers: index only on the canonical host at its root; every other address is noindex + canonical", () => {
        const address = sitePublicationAddress({ deployment: withSlug, platformSeo: INDEXING_ON, publicSitesConfig: SUBDOMAIN });
        const at = (requestHostname: string, onSiteHost: boolean, projectIndexable = true) => siteResponseIndexing({ address, projectIndexable, requestHostname, onSiteHost });
        const link = `<${CANONICAL}>; rel="canonical"`;
        expect(at("mio-sito.sites.example.test", true)).toEqual({ noindex: false, link });
        expect(at("MIO-SITO.sites.example.test", true)).toEqual({ noindex: false, link });
        expect(at("ab12cd34.sites.example.test", true)).toEqual({ noindex: true, link });
        expect(at("beta.example.test", false)).toEqual({ noindex: true, link });
        expect(at("mio-sito.sites.example.test", false)).toEqual({ noindex: true, link });
        expect(at("mio-sito.other.example.test", true)).toEqual({ noindex: true, link });
        expect(at("mio-sito.sites.example.test", true, false)).toEqual({ noindex: true, link });
        const pathAddress = sitePublicationAddress({ deployment: withSlug, platformSeo: INDEXING_ON, publicSitesConfig: PATH });
        expect(siteResponseIndexing({ address: pathAddress, projectIndexable: true, requestHostname: "beta.example.test", onSiteHost: false })).toEqual({ noindex: true, link: null });
    });

    it("robots.txt: Disallow on a noindex host, the sitemap on the indexed one", () => {
        expect(buildRobotsTxt({ indexable: false, canonical: CANONICAL })).toBe("User-agent: *\nDisallow: /\n");
        expect(buildRobotsTxt({ indexable: true, canonical: null })).toBe("User-agent: *\nDisallow: /\n");
        expect(buildRobotsTxt({ indexable: true, canonical: CANONICAL })).toBe(`User-agent: *\nAllow: /\n\nSitemap: ${CANONICAL}sitemap.xml\n`);
    });

    it("an instance that indexes nothing (PlatformConfig.seo.indexing false): every site, every host is noindex", () => {
        const address = sitePublicationAddress({ deployment: withSlug, publicSitesConfig: SUBDOMAIN, platformSeo: INDEXING_OFF });
        // The address is still computed (canonical link, og:url); no host may answer "index".
        expect(address).toEqual({ canonicalUrl: CANONICAL, indexableHost: null, instanceNoindex: true });
        const link = `<${CANONICAL}>; rel="canonical"`;
        expect(siteResponseIndexing({ address, projectIndexable: true, requestHostname: "mio-sito.sites.example.test", onSiteHost: true })).toEqual({ noindex: true, link });
        expect(siteResponseIndexing({ address, projectIndexable: true, requestHostname: "beta.example.test", onSiteHost: false })).toEqual({ noindex: true, link });
        expect(sitePublicationAddress({ deployment: withSlug, publicSitesConfig: PATH, platformSeo: INDEXING_OFF })).toEqual({ canonicalUrl: null, indexableHost: null, instanceNoindex: true });
        expect(sitePublicationAddress({ deployment: withSlug, publicSitesConfig: PATH, platformSeo: INDEXING_OFF, siteDomain: "other.example.test" }).indexableHost).toBeNull();
        // The head: noindex with its reason, ahead of the owner's choice.
        const seo = computeSiteSeo(input({ canonical: address.canonicalUrl, instanceNoindex: address.instanceNoindex }));
        expect(seo).toMatchObject({ indexable: false, noindexReason: "instance", robots: "noindex", canonical: CANONICAL });
        expect(buildSeoHead(seo)).toContain('<meta name="robots" content="noindex" data-andy-seo>');
        expect(computeSiteSeo(input({ instanceNoindex: true }, { seo: { indexable: false } })).noindexReason).toBe("instance");
        // robots.txt from the indexing answer: Disallow everywhere.
        expect(buildRobotsTxt({ indexable: !siteResponseIndexing({ address, projectIndexable: true, requestHostname: "mio-sito.sites.example.test", onSiteHost: true }).noindex, canonical: address.canonicalUrl }))
            .toBe("User-agent: *\nDisallow: /\n");
    });

    it("sitemap.xml: one URL with its lastmod", () => {
        const xml = buildSitemapXml({ canonical: CANONICAL, lastmod: new Date("2026-12-09T10:00:00Z") });
        expect(xml).toContain(`<url><loc>${CANONICAL}</loc><lastmod>2026-12-09T10:00:00.000Z</lastmod></url>`);
        expect(xml.match(/<url>/g)).toHaveLength(1);
        expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    });
});

describe("chooseSeoImage — override → cover → thumbnail → none", () => {
    const asset = (id: string, mimeType: string) => ({ id, projectId: "p", userId: "u", mimeType, storedFilename: `${id}.x`, originalName: id, fileSize: 1, scope: "project", source: "user_upload", createdAt: new Date() });
    const assets = {
        findById: async (id: string) => ({ img: asset("img", "image/png"), cover: asset("cover", "image/jpeg"), svg: asset("svg", "image/svg+xml") } as Record<string, unknown>)[id] as never ?? null,
    };
    const files = { readAsset: async () => Buffer.from("x"), readThumbnail: async () => Buffer.from("t") };
    const base = { projectId: "p", userId: "u", snapshot: { id: "s1", thumbnailPath: "/t/s1.jpg" }, read: true };

    it("takes the first readable source in a supported format", async () => {
        expect((await chooseSeoImage({ assets, files }, { ...base, imageAssetId: "img", coverAssetId: "cover" })).choice).toMatchObject({ source: "override", fileName: "og-image.png" });
        expect((await chooseSeoImage({ assets, files }, { ...base, coverAssetId: "cover" })).choice).toMatchObject({ source: "cover", fileName: "og-image.jpg" });
        const svg = await chooseSeoImage({ assets, files }, { ...base, imageAssetId: "svg" });
        expect(svg.choice).toMatchObject({ source: "thumbnail", snapshotId: "s1" });
        expect(svg.skipped).toHaveLength(1);
        expect((await chooseSeoImage({ assets, files }, { ...base, imageAssetId: "gone", snapshot: { id: "s1" } })).choice).toBeNull();
        const unreadable = await chooseSeoImage({ assets, files: { ...files, readAsset: async () => null } }, { ...base, coverAssetId: "cover" });
        expect(unreadable.choice?.source).toBe("thumbnail");
    });
});
