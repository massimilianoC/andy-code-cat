/**
 * E2E: SEO of published sites (docs/specs/SEO_PUBLISHED_SITES.md).
 * Real app (createApp), MongoMemoryServer, real published files in a temporary DATA_DIR.
 *
 * Publish → the head carries the platform's tags; one indexed address (the site's third-level
 * address on the publication domain), every other address noindex + canonical; robots.txt and
 * sitemap.xml per site; the owner's overrides re-render the live head; another account cannot edit.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import fs from "fs";
import os from "os";
import path from "path";
import { randomUUID } from "crypto";
import { ObjectId } from "mongodb";
import type { Express } from "express";
import jwt from "jsonwebtoken";

const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "andy-seo-"));

process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = "test-access-secret-min-32-chars-!!xyz";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-min-32-chars-!!xy";
process.env.EXPORT_JWT_SECRET = "test-export-secret-min-32-chars-!!xyz";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/placeholder";
process.env.DATA_DIR = DATA_DIR;
process.env.STORAGE_ADAPTER = "local";
process.env.CORS_ORIGIN = "https://app.example.test";

const DOMAIN = "sites.example.test";
const BETA = "beta.example.test";
const SLUG = "gino-pizza";
const CANONICAL = `https://${SLUG}.${DOMAIN}/`;

let mongod: MongoMemoryServer;
let app: Express;
const owner = new ObjectId();
const stranger = new ObjectId();
const admin = new ObjectId();
const project = new ObjectId().toHexString();
const unpublished = new ObjectId().toHexString();
let publishId = "";

const tokenFor = (id: ObjectId, roles = ["user"]) => jwt.sign({ sub: id.toHexString(), roles }, process.env.JWT_ACCESS_SECRET!, { expiresIn: "1h" });
const as = (id: ObjectId, projectId: string) => ({ Authorization: `Bearer ${tokenFor(id)}`, "x-project-id": projectId });
const onHost = (host: string, url: string) => request(app).get(url).set("X-Forwarded-Host", host);
const indexHtml = () => fs.readFileSync(path.join(DATA_DIR, "www", publishId, "index.html"), "utf-8");

async function db() {
    const { getDb } = await import("../../../../infra/db/mongo");
    return getDb();
}

async function setPublicSites(publicSites: Record<string, unknown>) {
    const res = await request(app).patch("/v1/admin/config").set({ Authorization: `Bearer ${tokenFor(admin, ["superadmin"])}` }).send({ publicSites });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
}

async function waitFor(check: () => boolean, label: string) {
    for (let i = 0; i < 50; i++) {
        if (check()) return;
        await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`timed out: ${label}`);
}

describe("SEO of published sites", () => {
    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        process.env.MONGODB_URI = mongod.getUri();
        const { createApp } = await import("../../../../app");
        const { MongoSiteDeploymentRepository } = await import("../../../../infra/repositories/MongoSiteDeploymentRepository");
        app = createApp();
        await new MongoSiteDeploymentRepository().ensureIndexes();
        const database = await db();
        const now = new Date();
        await database.collection("users").insertMany([
            { _id: owner, email: "owner@example.test", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["user"], createdAt: now },
            { _id: stranger, email: "other@example.test", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["user"], createdAt: now },
            { _id: admin, email: "root@example.test", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["superadmin"], createdAt: now },
        ]);
        await database.collection("projects").insertMany([
            {
                _id: new ObjectId(project), ownerUserId: owner, name: "Pizzeria Gino", presetId: "landing", outputLanguage: "it", createdAt: now,
                // A synopsis from the raw prompt: never a public description.
                siteMeta: { synopsis: "fammi un sito per mio zio gino", tags: [], source: "brief", synopsisFrom: "sourceRequest", updatedAt: now },
            },
            { _id: new ObjectId(unpublished), ownerUserId: owner, name: "Bozza", createdAt: now },
        ]);
        await database.collection<Record<string, unknown> & { _id: string }>("preview_snapshots").insertOne({
            _id: randomUUID(),
            projectId: project,
            conversationId: "conv",
            isActive: true,
            artifacts: {
                html: "<!doctype html><html><head><title>Pizzeria Da Gino a Bologna</title><link rel=\"canonical\" href=\"https://elsewhere.example/\"><link rel=\"stylesheet\" href=\"style.css\"></head><body><main><h1>Da Gino</h1><p>Pizza napoletana cotta a legna nel centro di Bologna, dal 1970.</p></main><script src=\"script.js\"></script></body></html>",
                css: "main{}",
                js: "window.ok = true;",
            },
            createdAt: now,
        });

        await setPublicSites({ urlMode: "subdomain", publicDomain: DOMAIN, sitesOrigin: `https://${BETA}` });
        const published = await request(app).post(`/v1/projects/${project}/publish`).set(as(owner, project)).send({ customSlug: SLUG });
        expect(published.status, JSON.stringify(published.body)).toBe(201);
        publishId = published.body.publishId;
    });

    afterAll(async () => {
        const { closeDb } = await import("../../../../infra/db/mongo");
        await closeDb();
        await mongod?.stop();
        fs.rmSync(DATA_DIR, { recursive: true, force: true });
    });

    it("publish writes the platform's head: title, description (never the prompt), canonical, robots, Open Graph, JSON-LD", () => {
        const html = indexHtml();
        expect(html).toContain("<title data-andy-seo>Pizzeria Da Gino a Bologna</title>");
        expect(html).toContain('<meta name="description" content="Da Gino. Pizza napoletana cotta a legna nel centro di Bologna, dal 1970." data-andy-seo>');
        expect(html).not.toContain("mio zio");
        expect(html).toContain(`<link rel="canonical" href="${CANONICAL}" data-andy-seo>`);
        // The model's own canonical is set aside: exactly one canonical link in the page.
        expect(html.match(/<link rel="canonical"/g)).toHaveLength(1);
        expect(html).toContain('<meta name="robots" content="index, follow" data-andy-seo>');
        expect(html).toContain(`<meta property="og:url" content="${CANONICAL}" data-andy-seo>`);
        expect(html).toContain('<html lang="it" data-andy-seo-lang>');
        const jsonLd = /<script type="application\/ld\+json" data-andy-seo>([\s\S]*?)<\/script>/.exec(html)?.[1];
        expect(JSON.parse(jsonLd!)["@graph"][1]).toMatchObject({ "@type": "WebPage", url: CANONICAL });
    });

    it("the canonical host is the one indexed address; every other address answers noindex + canonical", async () => {
        const link = `<${CANONICAL}>; rel="canonical"`;
        const canonical = await onHost(`${SLUG}.${DOMAIN}`, "/");
        expect(canonical.status, canonical.text.slice(0, 300)).toBe(200);
        expect(canonical.headers["x-robots-tag"]).toBeUndefined();
        expect(canonical.headers.link).toBe(link);

        for (const [host, url] of [[`${publishId}.${DOMAIN}`, "/"], [BETA, `/p/${publishId}/`], [BETA, `/${SLUG}/`]] as const) {
            const res = await onHost(host, url);
            expect(res.status, `${host}${url}`).toBe(200);
            expect(res.headers["x-robots-tag"], `${host}${url}`).toBe("noindex");
            expect(res.headers.link, `${host}${url}`).toBe(link);
        }
        expect((await onHost(BETA, `/p/${publishId}/style.css`)).headers["x-robots-tag"]).toBe("noindex");
    });

    it("robots.txt and sitemap.xml: Allow + sitemap on the canonical host, Disallow elsewhere", async () => {
        const robots = await onHost(`${SLUG}.${DOMAIN}`, "/robots.txt");
        expect(robots.status).toBe(200);
        expect(robots.headers["content-type"]).toContain("text/plain");
        expect(robots.text).toBe(`User-agent: *\nAllow: /\n\nSitemap: ${CANONICAL}sitemap.xml\n`);
        const sitemap = await onHost(`${SLUG}.${DOMAIN}`, "/sitemap.xml");
        expect(sitemap.status).toBe(200);
        expect(sitemap.headers["content-type"]).toContain("application/xml");
        expect(sitemap.text).toContain(`<loc>${CANONICAL}</loc>`);

        expect((await onHost(`${publishId}.${DOMAIN}`, "/robots.txt")).text).toBe("User-agent: *\nDisallow: /\n");
        expect((await onHost(`${publishId}.${DOMAIN}`, "/sitemap.xml")).status).toBe(404);
        expect((await onHost(BETA, "/robots.txt")).text).toBe("User-agent: *\nDisallow: /\n");
    });

    it("the Hub view shows every tag the live page carries, in sync", async () => {
        const res = await request(app).get(`/v1/projects/${project}/seo`).set(as(owner, project));
        expect(res.status).toBe(200);
        expect(res.body.overrides).toEqual({ indexable: true });
        expect(res.body.computed).toMatchObject({ title: "Pizzeria Da Gino a Bologna", titleSource: "model", descriptionSource: "content", canonical: CANONICAL, robots: "index, follow" });
        expect(res.body.site).toMatchObject({ published: true, inSync: true });
        expect(res.body.computed.tags.join("")).toBe(indexHtml().match(/<script type="application\/ld\+json" data-andy-seo>[\s\S]*?<\/script>|<title data-andy-seo>[\s\S]*?<\/title>|<(?:meta|link)\s[^>]*?\sdata-andy-seo>/g)!.join(""));
    });

    it("another account can neither read nor edit", async () => {
        expect((await request(app).get(`/v1/projects/${project}/seo`).set(as(stranger, project))).status).toBe(403);
        expect((await request(app).put(`/v1/projects/${project}/seo`).set(as(stranger, project)).send({ title: "Hacked" })).status).toBe(403);
        expect((await request(app).post(`/v1/projects/${project}/seo/rerender`).set(as(stranger, project))).status).toBe(403);
        expect(indexHtml()).not.toContain("Hacked");
    });

    it("an override re-renders the live head (same version, no history entry)", async () => {
        // The publish's own history entry is written without blocking the response: wait for it.
        const history = () => db().then((database) => database.collection("publish_history").countDocuments({ projectId: project }));
        let before = await history();
        for (let i = 0; i < 50 && before === 0; i++) {
            await new Promise((resolve) => setTimeout(resolve, 100));
            before = await history();
        }
        expect(before).toBe(1);
        const res = await request(app).put(`/v1/projects/${project}/seo`).set(as(owner, project))
            .send({ title: "Gino — pizza a legna", description: "La pizzeria di Gino a Bologna, dal 1970." });
        expect(res.status, JSON.stringify(res.body)).toBe(200);
        expect(res.body.metadataRendered).toBe(true);
        expect(res.body.computed).toMatchObject({ titleSource: "override", descriptionSource: "override" });
        expect(res.body.site.inSync).toBe(true);
        expect(indexHtml()).toContain("<title data-andy-seo>Gino — pizza a legna</title>");
        expect(await history()).toBe(before);

        expect((await request(app).put(`/v1/projects/${project}/seo`).set(as(owner, project)).send({ title: "x\n".repeat(60) })).status).toBe(400);
        expect((await request(app).put(`/v1/projects/${project}/seo`).set(as(owner, project)).send({ imageAssetId: "missing" })).status).toBe(404);
    });

    it("a non-indexable project is noindex everywhere, its robots.txt disallows", async () => {
        const res = await request(app).put(`/v1/projects/${project}/seo`).set(as(owner, project)).send({ indexable: false });
        expect(res.status).toBe(200);
        expect(res.body.computed).toMatchObject({ indexable: false, noindexReason: "owner", robots: "noindex" });
        expect(indexHtml()).toContain('<meta name="robots" content="noindex" data-andy-seo>');
        expect((await onHost(`${SLUG}.${DOMAIN}`, "/")).headers["x-robots-tag"]).toBe("noindex");
        expect((await onHost(`${SLUG}.${DOMAIN}`, "/robots.txt")).text).toBe("User-agent: *\nDisallow: /\n");
        expect((await onHost(`${SLUG}.${DOMAIN}`, "/sitemap.xml")).status).toBe(404);
        await request(app).put(`/v1/projects/${project}/seo`).set(as(owner, project)).send({ indexable: true, title: null });
        expect(indexHtml()).toContain('<meta name="robots" content="index, follow" data-andy-seo>');
        expect(indexHtml()).toContain("<title data-andy-seo>Pizzeria Da Gino a Bologna</title>");
    });

    it("the explicit re-render answers 409 when nothing is published", async () => {
        expect((await request(app).post(`/v1/projects/${project}/seo/rerender`).set(as(owner, project))).status).toBe(200);
        const none = await request(app).post(`/v1/projects/${unpublished}/seo/rerender`).set(as(owner, unpublished));
        expect(none.status).toBe(409);
        expect(none.body.code).toBe("SITE_NOT_PUBLISHED");
    });

    it("a slug change moves the canonical", async () => {
        const res = await request(app).patch(`/v1/projects/${project}/publish/slug`).set(as(owner, project)).send({ customSlug: "gino-nuovo" });
        expect(res.status, JSON.stringify(res.body)).toBe(200);
        expect(res.body.metadataRendered).toBe(true);
        expect(indexHtml()).toContain(`<link rel="canonical" href="https://gino-nuovo.${DOMAIN}/" data-andy-seo>`);
        expect(fs.readFileSync(path.join(DATA_DIR, "www", "gino-nuovo", "index.html"), "utf-8")).toContain(`https://gino-nuovo.${DOMAIN}/`);
    });

    it("an instance that indexes nothing (seo.indexing false): every site noindex, robots Disallow, no sitemap; re-rendered both ways", async () => {
        const slugHost = `gino-nuovo.${DOMAIN}`;
        const superadmin = { Authorization: `Bearer ${tokenFor(admin, ["superadmin"])}` };
        expect((await request(app).get("/v1/platform/indexing")).body).toEqual({ indexing: true });

        const off = await request(app).patch("/v1/admin/config").set(superadmin).send({ seo: { indexing: false } });
        expect(off.status, JSON.stringify(off.body)).toBe(200);
        expect(off.body.seo).toEqual({ indexing: false });
        expect((await request(app).get("/v1/admin/config").set(superadmin)).body.seo).toEqual({ indexing: false });
        await waitFor(() => indexHtml().includes('<meta name="robots" content="noindex" data-andy-seo>'), "re-render after indexing off");
        // The address stays the canonical one; only indexing changes.
        expect(indexHtml()).toContain(`<link rel="canonical" href="https://gino-nuovo.${DOMAIN}/" data-andy-seo>`);

        const page = await onHost(slugHost, "/");
        expect(page.status).toBe(200);
        expect(page.headers["x-robots-tag"]).toBe("noindex");
        expect((await onHost(slugHost, "/style.css")).headers["x-robots-tag"]).toBe("noindex");
        expect((await onHost(BETA, `/p/${publishId}/`)).headers["x-robots-tag"]).toBe("noindex");
        const robots = await onHost(slugHost, "/robots.txt");
        expect(robots.status).toBe(200);
        expect(robots.text).toBe("User-agent: *\nDisallow: /\n");
        expect((await onHost(slugHost, "/sitemap.xml")).status).toBe(404);
        const view = await request(app).get(`/v1/projects/${project}/seo`).set(as(owner, project));
        expect(view.body.computed).toMatchObject({ indexable: false, noindexReason: "instance", robots: "noindex" });
        // The web server reads this to answer the app's own robots.txt and X-Robots-Tag.
        const indexing = await request(app).get("/v1/platform/indexing");
        expect(indexing.status).toBe(200);
        expect(indexing.body).toEqual({ indexing: false });
        // Only a superadmin can change it.
        expect((await request(app).patch("/v1/admin/config").set({ Authorization: `Bearer ${tokenFor(owner)}` }).send({ seo: { indexing: true } })).status).toBe(403);
        expect((await request(app).patch("/v1/admin/config").set(superadmin).send({ seo: { indexing: "yes" } })).status).toBe(400);

        const on = await request(app).patch("/v1/admin/config").set(superadmin).send({ seo: { indexing: true } });
        expect(on.status).toBe(200);
        await waitFor(() => indexHtml().includes('<meta name="robots" content="index, follow" data-andy-seo>'), "re-render after indexing on");
        expect((await onHost(slugHost, "/")).headers["x-robots-tag"]).toBeUndefined();
        expect((await onHost(slugHost, "/robots.txt")).text).toBe(`User-agent: *\nAllow: /\n\nSitemap: https://gino-nuovo.${DOMAIN}/sitemap.xml\n`);
        expect((await onHost(slugHost, "/sitemap.xml")).status).toBe(200);
        expect((await request(app).get("/v1/platform/indexing")).body).toEqual({ indexing: true });
    });

    it("path mode: nothing indexed — the config change re-renders every live head", async () => {
        await setPublicSites({ urlMode: "path", publicDomain: "", sitesOrigin: `https://${BETA}` });
        await waitFor(() => indexHtml().includes('<meta name="robots" content="noindex" data-andy-seo>'), "re-render after the config change");
        const html = indexHtml();
        expect(html).not.toContain('rel="canonical"');
        expect(html).toContain(`<meta property="og:url" content="https://${BETA}/gino-nuovo/" data-andy-seo>`);
        const res = await onHost(BETA, "/gino-nuovo/");
        expect(res.status).toBe(200);
        expect(res.headers["x-robots-tag"]).toBe("noindex");
        expect(res.headers.link).toBeUndefined();
        const view = await request(app).get(`/v1/projects/${project}/seo`).set(as(owner, project));
        expect(view.body.computed).toMatchObject({ canonical: null, noindexReason: "no-publication-domain" });
    });
});
