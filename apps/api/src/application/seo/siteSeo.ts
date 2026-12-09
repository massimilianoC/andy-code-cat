import * as cheerio from "cheerio";
import {
    ARCADE_GAME_PRESET_IDS,
    escapeSeoAttribute,
    isGenericProjectName,
    stripSiteSeo,
    type SiteSeoDescriptionSource,
    type SiteSeoImageSource,
    type PlatformSeoSettings,
    type SiteSeoNoindexReason,
    type SiteSeoTitleSource,
} from "@andy-code-cat/contracts";
import type { ProjectSeo, ProjectSiteMeta } from "../../domain/entities/Project";
import type { PublicSitesConfig } from "../../domain/entities/PlatformConfig";
import { resolvePublicSiteUrl, type AddressableDeployment } from "../publish/publicSiteAddress";

/**
 * SEO of a published site (docs/specs/SEO_PUBLISHED_SITES.md) — pure functions only.
 *
 * - `computeSiteSeo`: every value and where it came from (owner override → the version's own tags
 *   written by the model → synopsis → project name / content). Never the raw prompt.
 * - `buildSeoHead` / `injectSeoHead`: the tags the platform writes at publish, each marked
 *   `data-andy-seo`; the model's own conflicting tags are set aside so the platform's win, and
 *   `stripSiteSeo` (contracts, inside `stripPlatformDelivery`) is the exact inverse.
 * - `sitePublicationAddress`: the ONE resolver of the indexed address (owner decision 2: the site's
 *   third-level address on its publication domain); the head builder, `siteResponseIndexing`,
 *   `buildRobotsTxt` and `buildSitemapXml` take its result, never the configuration directly.
 */

export const SEO_TITLE_MAX = 70;
export const SEO_DESCRIPTION_MAX = 160;

export type SiteSeoSchemaType = "WebSite" | "VideoGame" | "PresentationDigitalDocument";

const PRESENTATION_PRESET_IDS = ["slideshow", "keynote"];

export interface SiteSeoProject {
    name: string;
    presetId?: string;
    outputLanguage?: string;
    siteMeta?: Pick<ProjectSiteMeta, "synopsis" | "language" | "source" | "synopsisFrom">;
    seo?: ProjectSeo;
}

/** The og:image chosen for the site: an absolute URL on the site's address, or none without one. */
export interface SiteSeoImage {
    source: SiteSeoImageSource;
    url: string | null;
    mimeType?: string;
    assetId?: string;
    snapshotId?: string;
}

export interface SiteSeoInput {
    project: SiteSeoProject;
    /** The version's source HTML (what the model wrote), never the delivered page. */
    html: string;
    /** The one indexed address (subdomain mode), or null. */
    canonical: string | null;
    /** `sitePublicationAddress(...).instanceNoindex`: the installation indexes nothing (staging). */
    instanceNoindex?: boolean;
    /** The site's absolute address in any mode (og:url without a canonical), or null. */
    siteUrl: string | null;
    image: SiteSeoImage | null;
}

export interface SiteSeo {
    title: string;
    titleSource: SiteSeoTitleSource;
    description: string;
    descriptionSource: SiteSeoDescriptionSource;
    language: string | null;
    canonical: string | null;
    url: string | null;
    indexable: boolean;
    noindexReason: SiteSeoNoindexReason | null;
    robots: string;
    image: SiteSeoImage | null;
    twitterCard: "summary" | "summary_large_image";
    schemaType: SiteSeoSchemaType;
    jsonLd: Record<string, unknown>;
}

// ── Addresses ───────────────────────────────────────────────────────────────────────────────────

/** An absolute http(s) URL ending in "/", with nothing a header or an attribute could be split on. */
function safeSiteUrl(url: string): string | null {
    const withSlash = url.endsWith("/") ? url : `${url}/`;
    if (!/^https?:\/\/[a-z0-9.-]+(?::\d{1,5})?(?:\/[a-z0-9._~-]+)*\/$/i.test(withSlash)) return null;
    return withSlash;
}

/** Where a site is indexed: its canonical URL and the one host that may answer "index". */
export interface SitePublicationAddress {
    /** Absolute, ending in "/"; null when the site has no indexable address (path mode). */
    canonicalUrl: string | null;
    /**
     * Lowercase hostname of `canonicalUrl`; every other host answers noindex + canonical. Null when
     * nothing may be indexed (path mode, or the installation indexes nothing).
     */
    indexableHost: string | null;
    /** The installation indexes nothing (PlatformConfig.seo.indexing false): every site is noindex. */
    instanceNoindex: boolean;
}

/**
 * THE resolver of a site's indexed address (owner decisions 2026-12-09). Every place that writes or
 * decides indexing - the head builder, the X-Robots-Tag / Link headers, robots.txt and sitemap.xml -
 * calls this and nothing else, so the rule lives here only.
 *
 * Today: the site's third-level address on the installation's single publication domain
 * (`{label}.{publicDomain}`, subdomain mode); null in path mode (nothing indexed until a publication
 * domain exists). Planned: several publication domains, each user assigned to one, and a site that can
 * move between them - `siteDomain` will carry the site's own domain and take precedence over the
 * configured one; the callers do not change. Computed from the configuration and the validated slug,
 * never from a request's Host.
 *
 * `platformSeo.indexing` false (a staging instance): the address is still computed (canonical link,
 * og:url) but no host may answer "index", so every response is noindex, robots.txt disallows
 * everything and there is no sitemap.
 */
export function sitePublicationAddress(input: {
    deployment: AddressableDeployment;
    publicSitesConfig: PublicSitesConfig;
    /** PlatformConfig.seo, through resolvePlatformSeoSettings. */
    platformSeo: PlatformSeoSettings;
    /** Reserved for per-site publication domains (not stored yet): the site's own domain. */
    siteDomain?: string | null;
}): SitePublicationAddress {
    const instanceNoindex = input.platformSeo.indexing === false;
    const config: PublicSitesConfig = input.siteDomain
        ? { ...input.publicSitesConfig, urlMode: "subdomain", publicDomain: input.siteDomain.trim().toLowerCase() }
        : input.publicSitesConfig;
    if (config.urlMode !== "subdomain" || !config.publicDomain) return { canonicalUrl: null, indexableHost: null, instanceNoindex };
    const canonicalUrl = safeSiteUrl(resolvePublicSiteUrl(input.deployment, config));
    const indexableHost = canonicalUrl && !instanceNoindex ? new URL(canonicalUrl).hostname.toLowerCase() : null;
    return { canonicalUrl, indexableHost, instanceNoindex };
}

/** The site's public address when it is absolute (subdomain mode, or path mode with a sites origin). */
export function siteAbsoluteUrl(deployment: AddressableDeployment, config: PublicSitesConfig): string | null {
    const url = resolvePublicSiteUrl(deployment, config);
    return /^https?:\/\//i.test(url) ? safeSiteUrl(url) : null;
}

/**
 * Headers of a response of a published site. Indexable only on the site's indexable host (from
 * `sitePublicationAddress`), served at its root, and only when the owner keeps the site indexable;
 * every other address (`/p/{id}/`, `/{slug}/`, the beta host, the publishId host of a site with a
 * slug, another publication domain) answers noindex and names the canonical. No 301.
 */
export function siteResponseIndexing(input: {
    address: SitePublicationAddress;
    projectIndexable: boolean;
    requestHostname: string;
    /** The request came in on a site's own subdomain (served at its root). */
    onSiteHost: boolean;
}): { noindex: boolean; link: string | null } {
    const { canonicalUrl, indexableHost } = input.address;
    const indexable = input.projectIndexable && input.onSiteHost && indexableHost !== null
        && indexableHost === input.requestHostname.toLowerCase();
    return { noindex: !indexable, link: canonicalUrl ? `<${canonicalUrl}>; rel="canonical"` : null };
}

export function buildRobotsTxt(input: { indexable: boolean; canonical: string | null }): string {
    if (!input.indexable || !input.canonical) return "User-agent: *\nDisallow: /\n";
    return `User-agent: *\nAllow: /\n\nSitemap: ${input.canonical}sitemap.xml\n`;
}

function escapeXml(value: string): string {
    return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

/** One URL (the site is one document), with the date of its last publication. */
export function buildSitemapXml(input: { canonical: string; lastmod: Date }): string {
    return [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        `<url><loc>${escapeXml(input.canonical)}</loc><lastmod>${input.lastmod.toISOString()}</lastmod></url>`,
        "</urlset>",
        "",
    ].join("\n");
}

// ── What the version says about itself ─────────────────────────────────────────────────────────

export interface SourceSeoFacts {
    title: string;
    description: string;
    lang: string;
    h1: string;
    firstParagraph: string;
}

function oneLine(value: string | undefined | null): string {
    return (value ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/[\p{Zl}\p{Zp}]/gu, " ").replace(/\s+/g, " ").trim();
}

export function readSourceSeo(html: string): SourceSeoFacts {
    const $ = cheerio.load(html ?? "");
    const description = $("meta").toArray()
        .find((el) => ($(el).attr("name") ?? "").trim().toLowerCase() === "description");
    const paragraphs = $("main p, body p").toArray().map((el) => oneLine($(el).text())).filter(Boolean);
    return {
        title: oneLine($("head title").first().text()),
        description: oneLine(description ? $(description).attr("content") : ""),
        lang: oneLine($("html").attr("lang")),
        h1: oneLine($("h1").first().text()),
        firstParagraph: paragraphs.find((text) => text.length >= 40) ?? paragraphs[0] ?? "",
    };
}

/** At most `max` characters, cut at a word when one ends late enough, with an ellipsis when cut. */
export function clampSeoText(text: string, max: number): string {
    const clean = oneLine(text);
    if (clean.length <= max) return clean;
    let cut = clean.slice(0, max - 1);
    const space = cut.lastIndexOf(" ");
    if (space > max * 0.6) cut = cut.slice(0, space);
    return `${cut.replace(/[\s.,;:!?·–—-]+$/u, "")}…`;
}

const GENERIC_TITLE = /^(document|home|homepage|home page|index|untitled|untitled document|page|pagina|nuova pagina|new page|my website|il mio sito|landing|landing page)$/i;

function isGenericTitle(title: string): boolean {
    return !title || GENERIC_TITLE.test(title) || isGenericProjectName(title);
}

function isGenericDescription(description: string, title: string): boolean {
    return description.length < 25 || /lorem ipsum/i.test(description) || description.toLowerCase() === title.toLowerCase();
}

const LANG_RE = /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i;

/** A synopsis may be published only when it is not the user's raw prompt (owner decision 3). */
function publishableSynopsis(meta: SiteSeoProject["siteMeta"]): string {
    if (!meta?.synopsis) return "";
    if (meta.source === "user") return meta.synopsis;
    // Brief-derived: only when the field it came from is known and is not the raw prompt.
    return meta.synopsisFrom && meta.synopsisFrom !== "sourceRequest" ? meta.synopsis : "";
}

export function seoSchemaType(presetId: string | undefined): SiteSeoSchemaType {
    if (presetId && (ARCADE_GAME_PRESET_IDS as readonly string[]).includes(presetId)) return "VideoGame";
    if (presetId && PRESENTATION_PRESET_IDS.includes(presetId)) return "PresentationDigitalDocument";
    return "WebSite";
}

export function computeSiteSeo(input: SiteSeoInput): SiteSeo {
    const { project } = input;
    const source = readSourceSeo(input.html);
    const overrides = project.seo ?? {};

    let title: string;
    let titleSource: SiteSeoTitleSource;
    if (oneLine(overrides.title)) {
        title = clampSeoText(overrides.title!, SEO_TITLE_MAX);
        titleSource = "override";
    } else if (!isGenericTitle(source.title)) {
        title = clampSeoText(source.title, SEO_TITLE_MAX);
        titleSource = "model";
    } else if (!isGenericProjectName(project.name)) {
        title = clampSeoText(project.name, SEO_TITLE_MAX);
        titleSource = "name";
    } else if (source.h1) {
        title = clampSeoText(source.h1, SEO_TITLE_MAX);
        titleSource = "heading";
    } else {
        title = clampSeoText(project.name, SEO_TITLE_MAX);
        titleSource = "name";
    }

    let description = "";
    let descriptionSource: SiteSeoDescriptionSource = "none";
    const synopsis = publishableSynopsis(project.siteMeta);
    const content = [source.h1, source.firstParagraph].filter(Boolean).join(source.h1 && !/[.!?:]$/.test(source.h1) ? ". " : " ");
    if (oneLine(overrides.description)) {
        description = oneLine(overrides.description);
        descriptionSource = "override";
    } else if (source.description && !isGenericDescription(source.description, title)) {
        description = clampSeoText(source.description, SEO_DESCRIPTION_MAX);
        descriptionSource = "model";
    } else if (oneLine(synopsis)) {
        description = clampSeoText(synopsis, SEO_DESCRIPTION_MAX);
        descriptionSource = "synopsis";
    } else if (oneLine(content)) {
        description = clampSeoText(content, SEO_DESCRIPTION_MAX);
        descriptionSource = "content";
    }

    const languageCandidates = [source.lang, project.outputLanguage ?? "", project.siteMeta?.language ?? ""];
    const language = languageCandidates.map(oneLine).find((value) => LANG_RE.test(value)) ?? null;

    const canonical = input.canonical;
    const url = canonical ?? input.siteUrl;
    const noindexReason: SiteSeoNoindexReason | null = input.instanceNoindex ? "instance"
        : overrides.indexable === false ? "owner"
            : canonical ? null : "no-publication-domain";
    const indexable = noindexReason === null;
    const image = input.image?.url ? input.image : null;
    const schemaType = seoSchemaType(project.presetId);

    return {
        title,
        titleSource,
        description,
        descriptionSource,
        language,
        canonical,
        url,
        indexable,
        noindexReason,
        robots: indexable ? "index, follow" : "noindex",
        image: input.image,
        twitterCard: image ? "summary_large_image" : "summary",
        schemaType,
        jsonLd: buildJsonLd({ schemaType, title, description, url, language, imageUrl: image?.url ?? null }),
    };
}

/** Minimal schema.org by preset: VideoGame, PresentationDigitalDocument, else WebSite + WebPage. */
function buildJsonLd(input: { schemaType: SiteSeoSchemaType; title: string; description: string; url: string | null; language: string | null; imageUrl: string | null }): Record<string, unknown> {
    const common = {
        name: input.title,
        ...(input.description ? { description: input.description } : {}),
        ...(input.url ? { url: input.url } : {}),
        ...(input.language ? { inLanguage: input.language } : {}),
        ...(input.imageUrl ? { image: input.imageUrl } : {}),
    };
    if (input.schemaType === "VideoGame") {
        return { "@context": "https://schema.org", "@type": "VideoGame", ...common, gamePlatform: "Web browser", applicationCategory: "Game" };
    }
    if (input.schemaType === "PresentationDigitalDocument") {
        return { "@context": "https://schema.org", "@type": "PresentationDigitalDocument", ...common };
    }
    const id = (fragment: string) => (input.url ? { "@id": `${input.url}#${fragment}` } : {});
    return {
        "@context": "https://schema.org",
        "@graph": [
            { "@type": "WebSite", ...id("website"), name: input.title, ...(input.url ? { url: input.url } : {}), ...(input.language ? { inLanguage: input.language } : {}) },
            {
                "@type": "WebPage",
                ...id("webpage"),
                ...common,
                ...(input.url ? { isPartOf: { "@id": `${input.url}#website` } } : {}),
                ...(input.imageUrl ? { primaryImageOfPage: { "@type": "ImageObject", url: input.imageUrl } } : {}),
            },
        ],
    };
}

// ── The head the platform writes ────────────────────────────────────────────────────────────────

function attr(value: string): string {
    return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/'/g, "&#39;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function text(value: string): string {
    return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** JSON inside <script>: nothing in it can close the element or end a line in a JS parser. */
export function serializeJsonLd(value: unknown): string {
    return JSON.stringify(value)
        .replace(/</g, "\\u003c")
        .replace(/>/g, "\\u003e")
        .replace(/&/g, "\\u0026")
        .replace(/[\p{Zl}\p{Zp}]/gu, (char) => `\\u${char.codePointAt(0)!.toString(16)}`);
}

const IMAGE_ALT_MAX = 120;

/** Every tag, in order, each a complete element marked `data-andy-seo` (the strip patterns rely on this exact form). */
export function buildSeoHead(seo: SiteSeo): string[] {
    const meta = (key: "name" | "property", name: string, content: string) => `<meta ${key}="${name}" content="${attr(content)}" data-andy-seo>`;
    const tags: string[] = [];
    if (seo.title) tags.push(`<title data-andy-seo>${text(seo.title)}</title>`);
    if (seo.description) tags.push(meta("name", "description", seo.description));
    if (seo.canonical) tags.push(`<link rel="canonical" href="${attr(seo.canonical)}" data-andy-seo>`);
    tags.push(meta("name", "robots", seo.robots));
    tags.push(meta("property", "og:type", "website"));
    if (seo.title) tags.push(meta("property", "og:title", seo.title));
    if (seo.description) tags.push(meta("property", "og:description", seo.description));
    if (seo.url) tags.push(meta("property", "og:url", seo.url));
    const imageUrl = seo.image?.url ?? null;
    if (imageUrl) {
        tags.push(meta("property", "og:image", imageUrl));
        if (seo.image?.mimeType) tags.push(meta("property", "og:image:type", seo.image.mimeType));
        if (seo.title) tags.push(meta("property", "og:image:alt", clampSeoText(seo.title, IMAGE_ALT_MAX)));
    }
    tags.push(meta("name", "twitter:card", seo.twitterCard));
    if (seo.title) tags.push(meta("name", "twitter:title", seo.title));
    if (seo.description) tags.push(meta("name", "twitter:description", seo.description));
    if (imageUrl) tags.push(meta("name", "twitter:image", imageUrl));
    tags.push(`<script type="application/ld+json" data-andy-seo>${serializeJsonLd(seo.jsonLd)}</script>`);
    return tags;
}

const PLATFORM_SEO_TAG = /<script type="application\/ld\+json" data-andy-seo>[\s\S]*?<\/script>|<title data-andy-seo>[\s\S]*?<\/title>|<(?:meta|link)\s[^>]*?\sdata-andy-seo>/g;

/** The platform's SEO tags found in a published page, in order (to tell whether it is up to date). */
export function extractSeoTags(html: string): string[] {
    return (html ?? "").match(PLATFORM_SEO_TAG) ?? [];
}

const MODEL_TITLE = /<title\b[^>]*>[\s\S]*?<\/title\s*>/gi;
const MODEL_JSON_LD = /<script\b[^>]*\btype\s*=\s*["']?application\/ld\+json["']?[^>]*>[\s\S]*?<\/script\s*>/gi;
const MODEL_META = /<meta\b[^>]*>/gi;
const MODEL_LINK = /<link\b[^>]*>/gi;

function attributeOf(tag: string, name: string): string {
    const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
    return (match?.[1] ?? match?.[2] ?? match?.[3] ?? "").trim().toLowerCase();
}

/** The model's own head tags the platform writes itself (the scanner warns about them). */
function isPlatformOwnedMeta(tag: string): boolean {
    const name = attributeOf(tag, "name");
    const property = attributeOf(tag, "property");
    return ["description", "robots", "googlebot"].includes(name) || name.startsWith("twitter:") || property.startsWith("og:") || name.startsWith("og:");
}

function setAside(tag: string): string {
    return `<template data-andy-seo-was="${escapeSeoAttribute(tag)}"></template>`;
}

/**
 * Writes the SEO head into a page: the model's own title, description, canonical, robots, Open
 * Graph, twitter and JSON-LD in the head are set aside (inert `<template>`), the platform's block
 * goes right before `</head>`, and `<html>` gets the language when it has none. A page without a
 * head is returned unchanged (`injected: false`).
 */
export function injectSeoHead(html: string, seo: SiteSeo): { html: string; injected: boolean; setAside: number } {
    const source = stripSiteSeo(html);
    const open = /<head(?:\s[^>]*)?>/i.exec(source);
    const closeAt = source.search(/<\/head\s*>/i);
    if (!open || closeAt < 0 || closeAt < open.index) return { html: source, injected: false, setAside: 0 };
    const headStart = open.index + open[0].length;
    let count = 0;
    const aside = (tag: string) => { count++; return setAside(tag); };
    const head = source.slice(headStart, closeAt)
        .replace(MODEL_TITLE, aside)
        .replace(MODEL_JSON_LD, aside)
        .replace(MODEL_META, (tag) => (isPlatformOwnedMeta(tag) ? aside(tag) : tag))
        .replace(MODEL_LINK, (tag) => (attributeOf(tag, "rel").split(/\s+/).includes("canonical") ? aside(tag) : tag));
    let out = `${source.slice(0, headStart)}${head}${buildSeoHead(seo).join("")}${source.slice(closeAt)}`;
    if (seo.language && LANG_RE.test(seo.language)) {
        const htmlTag = /<(html)(?=[\s>])[^>]*>/i.exec(out);
        if (htmlTag && !/\slang\s*=/i.test(htmlTag[0])) {
            out = `${out.slice(0, htmlTag.index)}<${htmlTag[1]} lang="${seo.language}" data-andy-seo-lang${out.slice(htmlTag.index + 1 + htmlTag[1]!.length)}`;
        }
    }
    return { html: out, injected: true, setAside: count };
}
