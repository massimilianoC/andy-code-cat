import { describe, expect, it } from "vitest";
import { DEFAULT_PLATFORM_SEO_SETTINGS, escapeSeoAttribute, platformSeoSettingsSchema, stripSiteSeo, unescapeSeoAttribute, updateProjectSeoSchema } from "../siteSeo";
import { setPlatformConfigSchema } from "../admin";
import { stripPlatformDelivery } from "../platformDelivery";

describe("stripSiteSeo — the inverse of the published SEO head", () => {
    it("removes the platform's tags, puts the model's own back, removes the added lang", () => {
        const source = '<html><head><title>Mio "sito" & <b></title><meta name="robots" content="noindex"></head><body><svg><title>x</title></svg></body></html>';
        const published = [
            '<html lang="it" data-andy-seo-lang><head>',
            `<template data-andy-seo-was="${escapeSeoAttribute('<title>Mio "sito" & <b></title>')}"></template>`,
            `<template data-andy-seo-was="${escapeSeoAttribute('<meta name="robots" content="noindex">')}"></template>`,
            '<title data-andy-seo>Platform &amp; co</title><meta name="description" content="d" data-andy-seo>',
            '<link rel="canonical" href="https://a.example.test/" data-andy-seo>',
            '<script type="application/ld+json" data-andy-seo>{"@type":"WebSite"}</script>',
            "</head><body><svg><title>x</title></svg></body></html>",
        ].join("");
        expect(stripSiteSeo(published)).toBe(source);
        const delivered = stripPlatformDelivery(published);
        expect(delivered.html).toBe(source);
        expect(delivered.removed.seo).toBe(true);
        expect(stripPlatformDelivery(source).removed.seo).toBe(false);
    });

    it("leaves a page without SEO marks untouched, and keeps an uppercase <HTML>", () => {
        const page = "<HTML><head></head><body><p>data-andy-seo is just text here</p></body></HTML>";
        expect(stripSiteSeo(page)).toBe(page);
        expect(stripSiteSeo('<HTML lang="en" data-andy-seo-lang><head></head></HTML>')).toBe("<HTML><head></head></HTML>");
    });

    it("attribute escaping round-trips any text", () => {
        for (const value of ['a"b', "<x>&amp;</x>", "&quot;", "'", "plain"]) {
            expect(unescapeSeoAttribute(escapeSeoAttribute(value))).toBe(value);
        }
    });
});

describe("updateProjectSeoSchema", () => {
    it("one line, bounded; null clears; unknown fields refused", () => {
        expect(updateProjectSeoSchema.parse({ title: " Gino\r\n<b>pizza</b> ", indexable: false })).toEqual({ title: "Gino <b>pizza</b>", indexable: false });
        expect(updateProjectSeoSchema.parse({ description: null, imageAssetId: null })).toEqual({ description: null, imageAssetId: null });
        expect(updateProjectSeoSchema.safeParse({ title: "x".repeat(71) }).success).toBe(false);
        expect(updateProjectSeoSchema.safeParse({ imageAssetId: "../etc" }).success).toBe(false);
        expect(updateProjectSeoSchema.safeParse({ canonical: "https://evil.example/" }).success).toBe(false);
    });
});

describe("PlatformConfig.seo — installation-wide indexing", () => {
    it("defaults to indexing and accepts the boolean through the admin PATCH", () => {
        expect(DEFAULT_PLATFORM_SEO_SETTINGS).toEqual({ indexing: true });
        expect(platformSeoSettingsSchema.parse({ indexing: false })).toEqual({ indexing: false });
        expect(setPlatformConfigSchema.parse({ seo: { indexing: false } }).seo).toEqual({ indexing: false });
        expect(setPlatformConfigSchema.parse({}).seo).toBeUndefined();
    });

    it("refuses a non-boolean and unknown fields", () => {
        expect(setPlatformConfigSchema.safeParse({ seo: { indexing: "no" } }).success).toBe(false);
        expect(setPlatformConfigSchema.safeParse({ seo: { indexing: false, sitemap: true } }).success).toBe(false);
    });
});
