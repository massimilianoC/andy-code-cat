import { z } from "zod";

/**
 * SEO of published sites (docs/specs/SEO_PUBLISHED_SITES.md).
 *
 * `Project.seo` holds the owner's overrides: project data, never version data. Everything else
 * (title, description, canonical, Open Graph, twitter, robots, JSON-LD) is computed by the API from
 * the overrides, the version and the project, written into the published page at publish and at
 * re-render, and marked `data-andy-seo` so `stripSiteSeo` (inside `stripPlatformDelivery`) gives
 * the source back.
 */

export const PROJECT_SEO_LIMITS = { title: 70, description: 200 } as const;

/** The marker on every tag the platform writes into the head of a published page. */
export const SITE_SEO_MARK = "data-andy-seo";

/** One line of text: no control characters (CR, LF, tabs…) survive into a title or description. */
const oneLine = (max: number) => z.string()
    .transform((value) => value.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim())
    .pipe(z.string().max(max));

/** The owner's overrides as stored and returned. Absent fields: computed by the platform. */
export interface ProjectSeoDto {
    title?: string;
    description?: string;
    /** An image asset of the project used as og:image. */
    imageAssetId?: string;
    /** Default true (owner decision 1, 2026-12-09). */
    indexable: boolean;
}

/**
 * PUT /v1/projects/:projectId/seo — every field optional; null (or an empty string) clears an
 * override and goes back to the computed value.
 */
export const updateProjectSeoSchema = z.object({
    title: oneLine(PROJECT_SEO_LIMITS.title).nullable().optional(),
    description: oneLine(PROJECT_SEO_LIMITS.description).nullable().optional(),
    imageAssetId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).nullable().optional(),
    indexable: z.boolean().optional(),
}).strict();
export type UpdateProjectSeoInput = z.infer<typeof updateProjectSeoSchema>;

export type SiteSeoTitleSource = "override" | "model" | "name" | "heading";
export type SiteSeoDescriptionSource = "override" | "model" | "synopsis" | "content" | "none";
export type SiteSeoImageSource = "override" | "cover" | "thumbnail";
/** "instance": the installation indexes nothing (PlatformConfig.seo.indexing false, e.g. staging). */
export type SiteSeoNoindexReason = "instance" | "owner" | "no-publication-domain";

/**
 * Installation-wide indexing (PlatformConfig.seo, set from /admin/config). With `indexing` false the
 * whole instance is never indexed (a staging instance): every published site answers noindex, its
 * robots.txt disallows everything and it has no sitemap, and the app's own pages answer
 * `X-Robots-Tag: noindex, nofollow` with a robots.txt that disallows everything. It is an input of
 * the one SEO resolver (`sitePublicationAddress`), not a second path.
 */
export const platformSeoSettingsSchema = z.object({
    indexing: z.boolean(),
}).strict();
export type PlatformSeoSettings = z.infer<typeof platformSeoSettingsSchema>;
export const DEFAULT_PLATFORM_SEO_SETTINGS: PlatformSeoSettings = { indexing: true };

/** GET /v1/platform/indexing — public: read by the web server for the app's own robots answers. */
export interface PlatformIndexingDto {
    indexing: boolean;
}

/** GET /v1/projects/:projectId/seo — what the live site carries (or will carry once published). */
export interface SiteSeoViewDto {
    overrides: ProjectSeoDto;
    computed: {
        title: string;
        titleSource: SiteSeoTitleSource;
        description: string;
        descriptionSource: SiteSeoDescriptionSource;
        language: string | null;
        /** The one indexed address (subdomain mode); null in path mode. */
        canonical: string | null;
        indexable: boolean;
        noindexReason: SiteSeoNoindexReason | null;
        robots: string;
        image: { source: SiteSeoImageSource; url: string | null; assetId?: string; snapshotId?: string } | null;
        twitterCard: "summary" | "summary_large_image";
        schemaType: "WebSite" | "VideoGame" | "PresentationDigitalDocument";
        jsonLd: Record<string, unknown>;
        /** The exact head fragment the platform writes (one tag per line, for display). */
        tags: string[];
    };
    /** The version the computation read: the live one when published, else the active one. */
    snapshotId: string | null;
    site: {
        published: boolean;
        publicUrl: string | null;
        /** The live page carries exactly these tags; null when not published or unreadable. */
        inSync: boolean | null;
    };
}

// ── The inverse ─────────────────────────────────────────────────────────────────────────────────

const SEO_BLOCK_TAGS = [
    /<script type="application\/ld\+json" data-andy-seo>[\s\S]*?<\/script>/g,
    /<title data-andy-seo>[\s\S]*?<\/title>/g,
    /<(?:meta|link)\s[^>]*?\sdata-andy-seo>/g,
];
const SEO_REPLACED_TAG = /<template data-andy-seo-was="([^"]*)"><\/template>/g;
const SEO_HTML_LANG = /<(html) lang="[^"]*" data-andy-seo-lang/gi;

/** The attribute escaping used for `data-andy-seo-was`; `unescapeSeoAttribute` is its exact inverse. */
export function escapeSeoAttribute(value: string): string {
    return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function unescapeSeoAttribute(value: string): string {
    return value.replace(/&gt;/g, ">").replace(/&lt;/g, "<").replace(/&quot;/g, "\"").replace(/&amp;/g, "&");
}

/**
 * The source of a page the platform wrote SEO tags into: its tags removed, the model's own tags it
 * set aside (`<template data-andy-seo-was>`) put back, and the `lang` it added to `<html>` removed.
 * Exact: `stripSiteSeo(injectSeoHead(s)) === s` for every source.
 */
export function stripSiteSeo(html: string): string {
    if (!html || !html.includes("data-andy-seo")) return html;
    let out = html;
    for (const pattern of SEO_BLOCK_TAGS) out = out.replace(pattern, "");
    out = out.replace(SEO_REPLACED_TAG, (_match, original: string) => unescapeSeoAttribute(original));
    out = out.replace(SEO_HTML_LANG, "<$1");
    return out;
}
