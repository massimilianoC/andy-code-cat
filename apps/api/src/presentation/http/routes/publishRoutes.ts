import { createPublishedSiteDataRouter } from "./publishedSiteDataRoutes";
import { composeReadPublishedSiteData } from "../../../composition/composeSiteData";
import { SiteVisitCounter } from "../../../application/analytics/SiteVisitCounter";
import { SiteEventCounter } from "../../../application/analytics/SiteEventCounter";
import { MongoSiteEventRepository } from "../../../infra/repositories/MongoSiteEventRepository";
import { MongoSiteVisitRepository } from "../../../infra/repositories/MongoSiteVisitRepository";

import express, { Router, type NextFunction, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import path from "path";
import fs from "fs";
import { authMiddleware } from "../middlewares/authMiddleware";
import { createSandboxMiddleware } from "../middlewares/sandboxMiddleware";
import { MongoProjectRepository } from "../../../infra/repositories/MongoProjectRepository";
import { MongoSiteDeploymentRepository } from "../../../infra/repositories/MongoSiteDeploymentRepository";
import { MongoPublishHistoryRepository } from "../../../infra/repositories/MongoPublishHistoryRepository";
import { MongoUserRepository } from "../../../infra/repositories/MongoUserRepository";
import { MongoPlatformConfigRepository } from "../../../infra/repositories/MongoPlatformConfigRepository";
import { MongoPreviewSnapshotRepository } from "../../../infra/repositories/MongoPreviewSnapshotRepository";
import { MongoFormSubmissionRepository } from "../../../infra/repositories/MongoFormSubmissionRepository";
import { SubmitPublishedForm, resolveFormIpHashSalt } from "../../../application/forms/SubmitPublishedForm";
import { ProjectDataNotifier } from "../../../application/projectData/ProjectDataNotifier";
import { composeEmailQueue } from "../../../composition/composeEmail";
import { MongoSystemNotificationRepository } from "../../../infra/repositories/MongoSystemNotificationRepository";
import { createPublishedFormSubmitRouter } from "./publishedFormSubmitRoutes";
import { localFileStorage } from "../../../infra/storage/LocalFileStorage";
import { composePublishProject } from "../../../composition/composeVibeEntryStages";
import { UnpublishProject } from "../../../application/use-cases/UnpublishProject";
import { GetSiteDeployment } from "../../../application/use-cases/GetSiteDeployment";
import { publishProjectSchema, customSlugSchema, classifySlugFormat, isKioskSlug, isPublicSiteSlug, siteEventSchema } from "@andy-code-cat/contracts";
import { publishedFrameAncestors } from "../../../application/publish/publishedFraming";
import { appHostnames, decideSiteRequest, kioskHostRedirect, resolveBetaSiteUrl, resolvePublicSitesConfig, resolvePublicSiteUrl, subdomainSiteLabel } from "../../../application/publish/publicSiteAddress";
import { appHttpsOrigin } from "../../../application/forms/defaultFormSettings";
import { composeReadPublicKiosk } from "../../../composition/composeKiosk";
import { env } from "../../../config";
import { formSubmissionLimits } from "../../../composition/formSubmissionLimits";
import { siteLegalFactsOf } from "../../../application/legal/siteLegalFacts";
import { renderSiteLegalPage } from "../../../application/legal/siteLegalPage";
import type { PublicSitesConfig } from "../../../domain/entities/PlatformConfig";
import { buildRobotsTxt, buildSitemapXml, sitePublicationAddress, siteResponseIndexing } from "../../../application/seo/siteSeo";
import { resolvePlatformSeoSettings } from "../../../application/seo/platformSeoSettings";
import { ExecutionLogger } from "../../../application/services/ExecutionLogger";
import type { SlugCheckResponse } from "@andy-code-cat/contracts";
import type { RequestWithContext } from "../types";
import { asyncHandler } from "../asyncHandler";
import { pipeFileToResponse } from "../pipeFileToResponse";
import type { SiteDeployment } from "../../../domain/entities/SiteDeployment";
import type { PublishHistoryEntry } from "../../../domain/entities/PublishHistory";

/** How often counted site visits are written as daily aggregates (A1). */
/** Counts reach the database within 5 s (the live mode polls every 5 s). One upsert per site and day. */

/** The preview image the SEO head points to (application/seo/seoImage.ts): `og-image.{ext}` at the site root. */
const OG_IMAGE_FILE_RE = /^og-image\.(?:jpg|png|webp|gif)$/;
const SITE_VISIT_FLUSH_MS = 5_000;

// MIME map for static files served from /p/:publishId
const MIME_MAP: Record<string, string> = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".json": "application/json",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
    ".woff": "font/woff",
    ".ttf": "font/ttf",
    ".txt": "text/plain; charset=utf-8",
    ".xml": "application/xml; charset=utf-8",
};

// Validate publishId: only lowercase alphanumeric, 6-12 chars
const PUBLISH_ID_RE = /^[a-z0-9]{6,12}$/;

/** The stat of a regular file, or null when the path is missing or is not a regular file. */
async function regularFileStat(filePath: string): Promise<fs.Stats | null> {
    try {
        const stat = await fs.promises.stat(filePath);
        return stat.isFile() ? stat : null;
    } catch {
        return null;
    }
}

function toDto(d: SiteDeployment, publicSites: PublicSitesConfig) {
    return {
        id: d.id,
        publishId: d.publishId,
        projectId: d.projectId,
        status: d.status,
        url: d.url,
        publicUrl: resolvePublicSiteUrl(d, publicSites),
        ...(resolveBetaSiteUrl(d, publicSites) ? { betaUrl: resolveBetaSiteUrl(d, publicSites)! } : {}),
        customSlug: d.customSlug ?? null,
        filesDeployed: d.filesDeployed,
        snapshotId: d.snapshotId,
        errorMessage: d.errorMessage,
        createdAt: d.createdAt.toISOString(),
        updatedAt: d.updatedAt.toISOString(),
        deployedAt: d.deployedAt?.toISOString(),
    };
}

function toHistoryDto(e: PublishHistoryEntry) {
    return {
        id: e.id,
        projectId: e.projectId,
        userId: e.userId,
        publishId: e.publishId,
        deploymentId: e.deploymentId,
        snapshotId: e.snapshotId,
        action: e.action,
        publishedAt: e.publishedAt.toISOString(),
    };
}

/**
 * Creates three sets of routes:
 * 1. publicRouter — mounted at /v1 BEFORE any auth-applying router, no auth.
 *    Holds /publish/check-slug, which must stay reachable without a token.
 * 2. apiRouter — mounted at /v1, require auth + sandbox
 * 3. staticRouter — mounted at /p, public, serve static files by publishId
 * 4. siteRouter — mounted at the API root LAST, public, serves the same files by custom slug
 * 5. formSubmitRouter — mounted at /p BEFORE the global JSON parser, public: the capture form
 *    submit path /p/:publishId/_pf/forms/:formId/submit (docs/specs/FORMS_CAPTURE.md)
 *
 * Why publicRouter is separate: several /v1 routers call `router.use(authMiddleware)`,
 * and Express runs those for every /v1 request that reaches them in mount order. If the
 * public check-slug route is mounted after them (as part of apiRouter), the auth middleware
 * short-circuits the request with 401 before it ever reaches the handler — which is exactly
 * why slug validation silently failed in production. Mounting publicRouter early fixes it.
 */
/** One SIGTERM flush per process, however many times the routes are built. */
let shutdownFlushRegistered = false;

export function createPublishRoutes() {
    const apiRouter = Router();
    const staticRouter = Router();
    const siteRouter = Router();
    const publicRouter = Router();

    const projectRepository = new MongoProjectRepository();
    const deploymentRepository = new MongoSiteDeploymentRepository();
    const historyRepository = new MongoPublishHistoryRepository();
    const userRepository = new MongoUserRepository();
    const sandboxMiddleware = createSandboxMiddleware(projectRepository);

    const platformConfigRepository = new MongoPlatformConfigRepository();
    const publishProject = composePublishProject();
    const unpublishProject = new UnpublishProject(deploymentRepository, localFileStorage);
    const getSiteDeployment = new GetSiteDeployment(deploymentRepository);
    const publicSites = async () => resolvePublicSitesConfig(await platformConfigRepository.get());
    /** A site's indexed address under the installation's settings (one config read for both). */
    const publicationAddress = async (deployment: SiteDeployment) => {
        const config = await platformConfigRepository.get();
        return sitePublicationAddress({
            deployment,
            publicSitesConfig: resolvePublicSitesConfig(config),
            platformSeo: resolvePlatformSeoSettings(config),
        });
    };

    // -----------------------------------------------------------------
    // POST /v1/projects/:projectId/publish — publish current snapshot
    // -----------------------------------------------------------------
    apiRouter.post(
        "/projects/:projectId/publish",
        authMiddleware,
        sandboxMiddleware,
        async (req: RequestWithContext, res, next) => {
            try {
                const body = publishProjectSchema.parse(req.body);

                const project = await projectRepository.findByIdForUser(req.sandbox!.projectId, req.auth!.userId);
                const deployment = await publishProject.execute({
                    projectId: req.sandbox!.projectId,
                    userId: req.auth!.userId,
                    snapshotId: body.snapshotId,
                    customSlug: body.customSlug,
                    presetId: project?.presetId,
                    formSettings: project?.serviceConfig?.forms,
                    accessibility: project?.accessibility,
                });

                res.status(201).json({
                    ...toDto(deployment, await publicSites()),
                    // Site data: example records of this version that were not imported (D3b §8.3).
                    ...(deployment.seedIgnored ? { seedIgnored: deployment.seedIgnored } : {}),
                });
            } catch (error) {
                next(error);
            }
        }
    );

    // -----------------------------------------------------------------
    // GET /v1/projects/:projectId/publish — current deployment status
    // -----------------------------------------------------------------
    apiRouter.get(
        "/projects/:projectId/publish",
        authMiddleware,
        sandboxMiddleware,
        async (req: RequestWithContext, res, next) => {
            try {
                const deployment = await getSiteDeployment.findActiveByProjectId(
                    req.sandbox!.projectId
                );
                if (!deployment) {
                    res.status(404).json({ error: "No active deployment" });
                    return;
                }
                if (deployment.userId !== req.auth!.userId) {
                    res.status(403).json({ error: "Access denied" });
                    return;
                }
                res.json(toDto(deployment, await publicSites()));
            } catch (error) {
                next(error);
            }
        }
    );

    // -----------------------------------------------------------------
    // DELETE /v1/projects/:projectId/publish/:deploymentId — unpublish
    // -----------------------------------------------------------------
    apiRouter.delete(
        "/projects/:projectId/publish/:deploymentId",
        authMiddleware,
        sandboxMiddleware,
        async (req: RequestWithContext, res, next) => {
            try {
                await unpublishProject.execute(
                    req.params.deploymentId!,
                    req.auth!.userId
                );
                res.status(204).send();
            } catch (error) {
                next(error);
            }
        }
    );

    // -----------------------------------------------------------------
    // GET /v1/projects/:projectId/publish/history — audit log
    // -----------------------------------------------------------------
    apiRouter.get(
        "/projects/:projectId/publish/history",
        authMiddleware,
        sandboxMiddleware,
        async (req: RequestWithContext, res, next) => {
            try {
                const entries = await historyRepository.findByProjectId(req.sandbox!.projectId);
                res.json({ history: entries.map(toHistoryDto) });
            } catch (error) {
                next(error);
            }
        }
    );

    // -----------------------------------------------------------------
    // GET /v1/publish/check-slug?slug=xxx — public availability check
    // No auth required. Returns a coherent SlugCheckResponse for every outcome:
    // reason ∈ "ok" | "taken" | "invalid" | "reserved" so the UI can show the
    // exact reason a slug can't be used (not just a generic "already in use").
    // Optional `excludeDeploymentId` lets a caller editing its own slug treat
    // its current value as available instead of "taken".
    // NOTE: registered on publicRouter (mounted before the auth routers) so it
    // is reachable without a bearer token. See createPublishRoutes() docblock.
    // -----------------------------------------------------------------
    publicRouter.get("/publish/check-slug", async (req, res, next) => {
        try {
            const raw = req.query.slug;
            if (typeof raw !== "string") {
                res.status(400).json({ error: "slug query param is required" });
                return;
            }
            const { normalized, reason: formatReason } = classifySlugFormat(raw);
            if (formatReason !== "ok") {
                const response: SlugCheckResponse = { available: false, slug: normalized, reason: formatReason };
                res.json(response);
                return;
            }
            const exclude = typeof req.query.excludeDeploymentId === "string" ? req.query.excludeDeploymentId : undefined;
            const taken = await deploymentRepository.isCustomSlugTaken(normalized, exclude);
            const response: SlugCheckResponse = {
                available: !taken,
                slug: normalized,
                reason: taken ? "taken" : "ok",
            };
            res.json(response);
        } catch (error) {
            next(error);
        }
    });

    // -----------------------------------------------------------------
    // PATCH /v1/projects/:projectId/publish/slug — update custom slug
    // Body: { customSlug: string | null }
    // Copies files from publishId dir to new slug dir, deletes old slug dir.
    // -----------------------------------------------------------------
    apiRouter.patch(
        "/projects/:projectId/publish/slug",
        authMiddleware,
        sandboxMiddleware,
        async (req: RequestWithContext, res, next) => {
            try {
                const { customSlug: rawSlug } = req.body;

                // Validate: null clears the slug; string must match schema
                let newSlug: string | null;
                if (rawSlug === null || rawSlug === undefined) {
                    newSlug = null;
                } else {
                    const parsed = customSlugSchema.safeParse(rawSlug);
                    if (!parsed.success) {
                        res.status(400).json({ error: "Invalid slug format" });
                        return;
                    }
                    newSlug = parsed.data;
                }

                // Fetch active deployment
                const deployment = await deploymentRepository.findActiveByProjectId(
                    req.sandbox!.projectId
                );
                if (!deployment) {
                    res.status(404).json({ error: "No active deployment" });
                    return;
                }
                if (deployment.userId !== req.auth!.userId) {
                    res.status(403).json({ error: "Access denied" });
                    return;
                }

                const oldSlug = deployment.customSlug ?? null;

                if (newSlug !== null) {
                    // Friendly early answer; the unique slug index below is the actual lock.
                    const taken = await deploymentRepository.isCustomSlugTaken(newSlug, deployment.id);
                    if (taken) {
                        res.status(409).json({ error: "Slug is already taken" });
                        return;
                    }
                }

                // Claim the slug in the database first (unique index → 409 on a concurrent claim);
                // only the holder then writes the new slug directory and removes the old one.
                const updated = await deploymentRepository.updateCustomSlug(deployment.id, newSlug);
                if (newSlug !== null) {
                    await localFileStorage.copyPublishDir(deployment.publishId, newSlug);
                }
                if (oldSlug && oldSlug !== newSlug) {
                    await localFileStorage.deletePublishDir(oldSlug).catch(() => { /* best-effort */ });
                }
                // The canonical address follows the slug: the live head is re-rendered (same version,
                // no history entry). A failure leaves the copied files and is logged, never hidden.
                let metadataRendered = true;
                if (oldSlug !== newSlug) {
                    try {
                        await publishProject.rerenderLive(req.sandbox!.projectId, req.auth!.userId, "slug");
                    } catch (error) {
                        metadataRendered = false;
                        ExecutionLogger.instance.emit({
                            projectId: req.sandbox!.projectId,
                            domain: "export",
                            eventType: "site_rerender_failed",
                            level: "warn",
                            status: "failure",
                            metadata: { publishId: deployment.publishId, reason: "slug", error: error instanceof Error ? error.message.slice(0, 300) : "unknown" },
                        });
                    }
                }
                res.json({ ...toDto(updated ?? deployment, await publicSites()), metadataRendered });
            } catch (error) {
                next(error);
            }
        }
    );

    // -----------------------------------------------------------------
    // GET /p/:publishId — serve published index.html (PUBLIC)
    // GET /p/:publishId/:file — serve any published file (PUBLIC)
    // -----------------------------------------------------------------
    // CSP for published pages: allow CDN scripts, external images, fonts and styles.
    // This overrides helmet's restrictive default-src 'self' for public static sites.
    // frame-ancestors (KIOSK_MODE.md §8): the app origins may frame a published page (a kiosk shows
    // the published version of its items), nobody else. It replaces X-Frame-Options, which helmet
    // sets to SAMEORIGIN and which is removed from published responses (frame-ancestors wins in
    // every current browser anyway, but one rule is clearer than two).
    const PUBLISHED_PAGE_CSP =
        "default-src 'self' https:; " +
        "script-src 'self' https: 'unsafe-inline' 'unsafe-eval'; " +
        "style-src 'self' https: 'unsafe-inline'; " +
        "img-src 'self' data: https: blob:; " +
        "font-src 'self' data: https:; " +
        "connect-src 'self' https:; " +
        "frame-src 'self' https:; " +
        `frame-ancestors ${publishedFrameAncestors(env.CORS_ORIGIN, env.NODE_ENV)};`;

    // One serving path for both public addresses of a site: /p/{publishId}/ and /{slug}/.
    // The slug router only translates its slug to the live deployment's publishId; suspension
    // checks, headers, caching and file resolution are the same code for both.

    const APP_HOSTS = appHostnames(env.CORS_ORIGIN);

    /**
     * Site content is never executed on the app's origin (see decideSiteRequest): on an app host
     * the request is redirected to the site's own address, or refused when there is none.
     * Returns true when the response has been sent. Off the app hosts it costs nothing.
     */
    if (APP_HOSTS.length === 0 && env.NODE_ENV === "production") {
        console.warn("[published-site] CORS_ORIGIN names no app host: only a configured sites origin keeps published sites off the app's origin");
    }

    async function divertFromAppOrigin(req: Request, res: Response, publishId: string, deployment: SiteDeployment | null, sitePrefix: string): Promise<boolean> {
        const requestHostname = (req.hostname ?? "").toLowerCase();
        const config = await publicSites();
        // Fast path: no sites origin configured, not an app host, not a site's subdomain — nothing to decide.
        if (!(config.urlMode === "path" && config.sitesOrigin) && !APP_HOSTS.includes(requestHostname)
            && !subdomainSiteLabel(requestHostname, config)) return false;
        const sitePath = req.originalUrl.startsWith(sitePrefix) ? req.originalUrl.slice(sitePrefix.length) : "/";
        const decision = decideSiteRequest({
            requestHostname,
            appHosts: APP_HOSTS,
            config,
            deployment,
            publishId,
            sitePath,
        });
        if (decision.action === "redirect") {
            res.redirect(302, decision.location);
            return true;
        }
        if (decision.action === "refuse") {
            console.warn("[published-site] refused on the app origin", { host: requestHostname, path: req.originalUrl, reason: decision.reason });
            res.status(404).send("Not found");
            return true;
        }
        return false;
    }

    /** Sends 403 and returns true when the site or its owner is suspended. */
    async function rejectSuspended(res: Response, deploymentRecord: SiteDeployment): Promise<boolean> {
        if (deploymentRecord?.isAdminBlocked) {
            res.status(403).setHeader("Content-Type", "text/plain; charset=utf-8").send(
                "This site has been suspended by the platform administrator."
            );
            return true;
        }
        if (deploymentRecord) {
            // Fail closed: if the owner cannot be checked, the site is not served.
            let owner;
            try {
                owner = await userRepository.findById(deploymentRecord.userId);
            } catch (error) {
                console.error("[published-site] owner check failed; not serving", { publishId: deploymentRecord.publishId, error });
                res.status(503).setHeader("Content-Type", "text/plain; charset=utf-8").send("Temporarily unavailable");
                return true;
            }
            if (owner?.isBlocked) {
                res.status(403).setHeader("Content-Type", "text/plain; charset=utf-8").send(
                    "This site is unavailable because the owner account has been suspended."
                );
                return true;
            }
            // A site whose owner account is gone has nobody responsible for it: it is not served.
            // Account deletion removes the deployment too; this covers records left by older
            // deletions.
            if (!owner) {
                console.warn("[published-site] owner account not found; not serving", {
                    publishId: deploymentRecord.publishId,
                    userId: deploymentRecord.userId,
                });
                res.status(410).setHeader("Content-Type", "text/plain; charset=utf-8").send("This site is no longer available.");
                return true;
            }
        }
        return false;
    }

    /**
     * index.html of a site. `canonicalPath` is the trailing-slash address the request came in on
     * (`/p/{publishId}/` or `/{slug}/`): the browser must be there so the site's relative
     * style.css / script.js resolve inside it.
     */
    /** Whether the project behind a deployment wants to be indexed; any doubt means no (fail closed). */
    async function projectIndexable(deployment: SiteDeployment): Promise<boolean> {
        try {
            const project = await projectRepository.findById(deployment.projectId);
            return !!project && project.ownerUserId === deployment.userId && project.seo?.indexable !== false;
        } catch {
            return false;
        }
    }

    /**
     * SEO_PUBLISHED_SITES.md, owner decision 2: one indexed address per site, its third-level address
     * on the publication domain. Every other address (and a non-indexable project) answers noindex
     * and names the canonical. The project is read only on the canonical host itself.
     */
    async function siteIndexing(req: Request, deployment: SiteDeployment, onSiteHost: boolean) {
        const address = await publicationAddress(deployment);
        const requestHostname = (req.hostname ?? "").toLowerCase();
        const onCanonicalHost = onSiteHost && address.indexableHost === requestHostname;
        return {
            canonical: address.canonicalUrl,
            ...siteResponseIndexing({
                address,
                projectIndexable: onCanonicalHost ? await projectIndexable(deployment) : false,
                requestHostname,
                onSiteHost,
            }),
        };
    }

    function setIndexingHeaders(res: Response, indexing: { noindex: boolean; link: string | null }) {
        if (indexing.link) res.setHeader("Link", indexing.link);
        if (indexing.noindex) res.setHeader("X-Robots-Tag", "noindex");
    }

    /** robots.txt and sitemap.xml of a site on its own subdomain: one URL, the canonical. */
    async function sendSiteRobots(req: Request, res: Response, deployment: SiteDeployment, file: "robots.txt" | "sitemap.xml") {
        if (await rejectSuspended(res, deployment)) return;
        const indexing = await siteIndexing(req, deployment, true);
        res.setHeader("Cache-Control", "public, max-age=300");
        res.setHeader("X-Content-Type-Options", "nosniff");
        if (file === "robots.txt") {
            res.status(200).type("text/plain").send(buildRobotsTxt({ indexable: !indexing.noindex, canonical: indexing.canonical }));
            return;
        }
        if (indexing.noindex || !indexing.canonical) {
            res.status(404).send("Not found");
            return;
        }
        res.status(200).setHeader("Content-Type", "application/xml; charset=utf-8");
        res.send(buildSitemapXml({ canonical: indexing.canonical, lastmod: deployment.deployedAt ?? deployment.updatedAt }));
    }

    async function sendSiteIndex(req: Request, res: Response, publishId: string, canonicalPath: string, deploymentRecord: SiteDeployment, onSiteHost = false) {
        if (!(req.originalUrl.split("?")[0] ?? "").endsWith("/")) {
            res.redirect(302, canonicalPath);
            return;
        }
        if (await rejectSuspended(res, deploymentRecord)) return;

        const filePath = localFileStorage.resolvePublishFile(publishId, "index.html");
        const stat = filePath ? await regularFileStat(filePath) : null;
        if (!filePath || !stat) {
            res.status(404).send("Not found");
            return;
        }

        // A1: one page view of a live site (200 or 304 — a revalidated page is still a view).
        // Anonymous: the counter keeps only daily aggregates (PROJECT_HUB_SPEC.md §7).
        if (req.method === "GET" && deploymentRecord) {
            try {
                siteVisitCounter.count({
                    ownerUserId: deploymentRecord.userId,
                    projectId: deploymentRecord.projectId,
                    publishId: deploymentRecord.publishId,
                    // Single-document sites: the page is the site root, whatever address served it.
                    path: "/",
                    ip: req.ip ?? "",
                    userAgent: String(req.headers["user-agent"] ?? "").slice(0, 400),
                    referrer: typeof req.headers.referer === "string" ? req.headers.referer : undefined,
                    host: req.hostname,
                    fromApp: req.query.from === "andy",
                });
            } catch (error) {
                console.warn("[site-visits] not counted", { error: error instanceof Error ? error.name : "unknown" });
            }
        }

        // index.html must never be served stale — always revalidate.
        // ETag allows the browser to get a 304 Not Modified when the file hasn't changed,
        // avoiding a full re-download while still guaranteeing freshness on every republish.
        const etag = `"${stat.mtimeMs.toString(16)}-${stat.size.toString(16)}"`;

        // Override helmet's restrictive default CSP before the 304 check so the permissive
        // policy is sent on both 200 and 304 responses (304 headers update the browser cache).
        // removeHeader first eliminates any existing CSP set by helmet, ensuring a single header.
        res.removeHeader("Content-Security-Policy");
        res.setHeader("Content-Security-Policy", PUBLISHED_PAGE_CSP);
        res.removeHeader("X-Frame-Options");
        setIndexingHeaders(res, await siteIndexing(req, deploymentRecord, onSiteHost));
        res.setHeader("ETag", etag);
        res.setHeader("Last-Modified", stat.mtime.toUTCString());
        if (req.headers["if-none-match"] === etag) {
            res.status(304).end();
            return;
        }

        res.setHeader("Content-Type", "text/html; charset=utf-8");
        // no-cache: browser revalidates on every navigation. Combined with ETag this gives
        // instant freshness after a republish while still leveraging the browser cache.
        res.setHeader("Cache-Control", "no-cache");
        res.setHeader("X-Content-Type-Options", "nosniff");
        pipeFileToResponse(fs.createReadStream(filePath), res, `published site ${publishId}`);
    }

    /** Any other file of a site: a top-level asset, or a dataset under data/. */
    async function sendSiteFile(req: Request, res: Response, publishId: string, file: string, kind: "asset" | "data", deploymentRecord: SiteDeployment, onSiteHost = false) {
        if (await rejectSuspended(res, deploymentRecord)) return;

        // Only allow simple filenames — no path traversal
        if (file.includes("..") || file.includes("/") || file.includes("\\")) {
            res.status(400).send("Invalid path");
            return;
        }
        // A site never publishes dot-files; "." (an encoded dot decodes to it) names the directory.
        if (file.startsWith(".")) {
            res.status(404).send("Not found");
            return;
        }

        const filePath = localFileStorage.resolvePublishFile(publishId, kind === "data" ? `data/${file}` : file);
        // Only regular files are served: a directory (data/, or the site root) is not one.
        const stat = filePath ? await regularFileStat(filePath) : null;
        if (!filePath || !stat) {
            res.status(404).send("Not found");
            return;
        }

        const ext = path.extname(file).toLowerCase();
        const contentType = MIME_MAP[ext] ?? "application/octet-stream";

        // ETag + conditional GET for all assets
        const etag = `"${stat.mtimeMs.toString(16)}-${stat.size.toString(16)}"`;

        // Same override pattern as the index.html handler: remove helmet's restrictive CSP
        // first, then set the permissive one before the 304 check.
        res.removeHeader("Content-Security-Policy");
        res.setHeader("Content-Security-Policy", PUBLISHED_PAGE_CSP);
        res.removeHeader("X-Frame-Options");
        // A file is never indexed off the canonical host (no project read: the page decides the rest).
        const address = await publicationAddress(deploymentRecord);
        if (siteResponseIndexing({ address, projectIndexable: true, requestHostname: (req.hostname ?? "").toLowerCase(), onSiteHost }).noindex) {
            res.setHeader("X-Robots-Tag", "noindex");
        }
        res.setHeader("ETag", etag);
        res.setHeader("Last-Modified", stat.mtime.toUTCString());
        if (req.headers["if-none-match"] === etag) {
            res.status(304).end();
            return;
        }

        // CSS and JS are cache-busted via ?v=<hash> injected into index.html at publish time.
        // Because their effective URL changes on every content change they can be cached
        // indefinitely.  All other assets (images, fonts) and datasets get a 1-day cache.
        const cacheControl = kind === "asset" && [".css", ".js"].includes(ext)
            ? "public, max-age=31536000, immutable"
            : "public, max-age=86400";

        res.setHeader("Content-Type", contentType);
        res.setHeader("Cache-Control", cacheControl);
        res.setHeader("X-Content-Type-Options", "nosniff");
        // The site's preview image (SEO og:image) is public by nature: other pages may show it, such
        // as the kiosk shelf on the app's origin. Every other file keeps helmet's same-origin policy.
        if (OG_IMAGE_FILE_RE.test(file)) res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
        pipeFileToResponse(fs.createReadStream(filePath), res, `published site ${publishId}`);
    }

    // ---- /p/{publishId}/ ----
    staticRouter.get("/:publishId", asyncHandler<{ publishId: string }>(async (req, res) => {
        const { publishId } = req.params;
        if (!PUBLISH_ID_RE.test(publishId)) {
            res.status(404).send("Not found");
            return;
        }
        const deploymentRecord = await deploymentRepository.findByPublishId(publishId);
        // Only a live deployment is served. Without this, /p/{x} served any directory named x —
        // a slug's copy or an orphan — skipping the suspension checks, which need the record.
        if (!deploymentRecord) {
            res.status(404).send("Not found");
            return;
        }
        if (await divertFromAppOrigin(req, res, publishId, deploymentRecord, `/p/${publishId}`)) return;
        await sendSiteIndex(req, res, publishId, `/p/${publishId}/`, deploymentRecord);
    }));

    staticRouter.get("/:publishId/:file", asyncHandler<{ publishId: string; file: string }>(async (req, res) => {
        const { publishId, file } = req.params;
        if (!PUBLISH_ID_RE.test(publishId) || !file) {
            res.status(404).send("Not found");
            return;
        }
        const deploymentRecord = await deploymentRepository.findByPublishId(publishId);
        // Only a live deployment is served. Without this, /p/{x} served any directory named x —
        // a slug's copy or an orphan — skipping the suspension checks, which need the record.
        if (!deploymentRecord) {
            res.status(404).send("Not found");
            return;
        }
        if (await divertFromAppOrigin(req, res, publishId, deploymentRecord, `/p/${publishId}`)) return;
        await sendSiteFile(req, res, publishId, file, "asset", deploymentRecord);
    }));

    staticRouter.get("/:publishId/data/:file", asyncHandler<{ publishId: string; file: string }>(async (req, res) => {
        const { publishId, file } = req.params;
        if (!PUBLISH_ID_RE.test(publishId) || !file) {
            res.status(404).send("Not found");
            return;
        }
        const deploymentRecord = await deploymentRepository.findByPublishId(publishId);
        // Only a live deployment is served. Without this, /p/{x} served any directory named x —
        // a slug's copy or an orphan — skipping the suspension checks, which need the record.
        if (!deploymentRecord) {
            res.status(404).send("Not found");
            return;
        }
        if (await divertFromAppOrigin(req, res, publishId, deploymentRecord, `/p/${publishId}`)) return;
        await sendSiteFile(req, res, publishId, file, "data", deploymentRecord);
    }));

    // ---- /{slug}/ ----
    // Mounted at the API root, after every other route. A first segment that cannot be a slug
    // (bad shape, or a reserved root segment such as v1/p/health) is left to the next handler.
    // A slug-shaped segment with no live deployment is a 404 here: the namespace is the sites'.
    // The web app forwards the same paths here (apps/web/middleware.ts), so `/{slug}/` works on
    // the web origin and on the API origin alike.
    /** The app's https origin (CORS_ORIGIN), where a kiosk's third-level address leads. */
    const APP_HTTPS_ORIGIN = appHttpsOrigin(env.CORS_ORIGIN);
    let kioskReader: ReturnType<typeof composeReadPublicKiosk> | null = null;
    const kioskRead = () => (kioskReader ??= composeReadPublicKiosk());

    async function liveDeploymentForSlug(slug: string): Promise<SiteDeployment | null> {
        return deploymentRepository.findLiveByCustomSlug(slug);
    }

    siteRouter.get(["/", "/:file", "/data/:file"], asyncHandler<{ file?: string }>(async (req, res, next) => {
        const host = (req.hostname ?? "").toLowerCase();
        if (!host.includes(".") || APP_HOSTS.includes(host)) return next();
        const config = await publicSites();
        const label = subdomainSiteLabel(host, config);
        if (!label) return next();
        const deployment = await siteForLabel(label);
        if (!deployment) {
            // A kiosk's third-level address (KIOSK_MODE.md §6 step B): the slug namespace is shared,
            // so a label no site holds may be an active kiosk's. Its root leads to the kiosk page on
            // the app origin; nothing else is answered on that host.
            // The kiosk slug rule, not the site rule: `arcade` is a valid kiosk slug that no site may hold.
            const kioskSlug = req.path === "/" && isKioskSlug(label) ? (await kioskRead().kiosk(label))?.slug ?? null : null;
            const location = kioskHostRedirect({ label, kioskSlug, path: req.path, config, appOrigin: APP_HTTPS_ORIGIN });
            if (location) {
                res.setHeader("Cache-Control", "no-store");
                res.redirect(302, location);
                return;
            }
            res.status(404).send("Not found");
            return;
        }
        const file = req.params.file;
        if (!file) {
            await sendSiteIndex(req, res, deployment.publishId, "/", deployment, true);
            return;
        }
        const isData = req.path.startsWith("/data/");
        if (!isData && (file === "robots.txt" || file === "sitemap.xml")) {
            await sendSiteRobots(req, res, deployment, file);
            return;
        }
        await sendSiteFile(req, res, deployment.publishId, file, isData ? "data" : "asset", deployment, true);
    }));

    // The sites origin (path mode, or the beta host in subdomain mode) indexes nothing.
    siteRouter.get("/robots.txt", asyncHandler(async (req, res, next) => {
        const host = (req.hostname ?? "").toLowerCase();
        const config = await publicSites();
        let sitesHost = "";
        try { sitesHost = config.sitesOrigin ? new URL(config.sitesOrigin).hostname.toLowerCase() : ""; } catch { sitesHost = ""; }
        if (!sitesHost || host !== sitesHost || APP_HOSTS.includes(host)) return next();
        res.status(200).setHeader("Cache-Control", "public, max-age=300").type("text/plain").send(buildRobotsTxt({ indexable: false, canonical: null }));
    }));

    siteRouter.get("/:slug", asyncHandler<{ slug: string }>(async (req, res, next) => {
        const { slug } = req.params;
        if (!isPublicSiteSlug(slug)) return next();
        const deployment = await liveDeploymentForSlug(slug);
        if (!deployment) {
            res.status(404).send("Not found");
            return;
        }
        if (await divertFromAppOrigin(req, res, deployment.publishId, deployment, `/${slug}`)) return;
        await sendSiteIndex(req, res, deployment.publishId, `/${slug}/`, deployment);
    }));

    siteRouter.get("/:slug/:file", asyncHandler<{ slug: string; file: string }>(async (req, res, next) => {
        const { slug, file } = req.params;
        if (!isPublicSiteSlug(slug)) return next();
        const deployment = await liveDeploymentForSlug(slug);
        if (!deployment || !file) {
            res.status(404).send("Not found");
            return;
        }
        if (await divertFromAppOrigin(req, res, deployment.publishId, deployment, `/${slug}`)) return;
        await sendSiteFile(req, res, deployment.publishId, file, "asset", deployment);
    }));

    siteRouter.get("/:slug/data/:file", asyncHandler<{ slug: string; file: string }>(async (req, res, next) => {
        const { slug, file } = req.params;
        if (!isPublicSiteSlug(slug)) return next();
        const deployment = await liveDeploymentForSlug(slug);
        if (!deployment || !file) {
            res.status(404).send("Not found");
            return;
        }
        if (await divertFromAppOrigin(req, res, deployment.publishId, deployment, `/${slug}`)) return;
        await sendSiteFile(req, res, deployment.publishId, file, "data", deployment);
    }));

    // ---- POST /p/{publishId}/_pf/forms/{formId}/submit ----
    // Same host rule as the site's pages (decideSiteRequest), but a POST is refused, never
    // redirected. The redirect target is irrelevant here, so no deployment lookup is needed.
    async function isSiteHost(req: Request, publishId: string): Promise<boolean> {
        const config = await publicSites();
        const host = (req.hostname ?? "").toLowerCase();
        // On a site's own subdomain only that site's forms are accepted.
        const label = APP_HOSTS.includes(host) ? null : subdomainSiteLabel(host, config);
        if (label) {
            const deployment = await deploymentRepository.findByPublishId(publishId);
            return !!deployment && (label === deployment.publishId || label === deployment.customSlug);
        }
        const decision = decideSiteRequest({
            requestHostname: (req.hostname ?? "").toLowerCase(),
            appHosts: APP_HOSTS,
            config,
            deployment: null,
            publishId,
            sitePath: "/",
        });
        return decision.action === "serve";
    }

    // A1 anonymous visit statistics: counted in memory, daily aggregates flushed every 60 s.
    const siteVisitCounter = new SiteVisitCounter({ repository: new MongoSiteVisitRepository(), appHosts: [...APP_HOSTS] });
    const siteVisitFlush = setInterval(() => {
        siteVisitCounter.flush().catch((error: unknown) => {
            console.warn("[site-visits] flush failed; kept for the next one", { error: error instanceof Error ? error.name : "unknown" });
        });
    }, SITE_VISIT_FLUSH_MS);
    siteVisitFlush.unref();

    // A1b/A2 runtime statistics: beacons from the analytics runtime module of published sites.
    const siteEventCounter = new SiteEventCounter({ repository: new MongoSiteEventRepository() });
    const siteEventFlush = setInterval(() => {
        siteEventCounter.flush().catch((error: unknown) => {
            console.warn("[site-events] flush failed; kept for the next one", { error: error instanceof Error ? error.name : "unknown" });
        });
    }, SITE_VISIT_FLUSH_MS);
    siteEventFlush.unref();
    const siteEventsRouter = Router();
    const siteEventsLimiter = rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: true, legacyHeaders: false });
    siteEventsRouter.post("/:publishId/_pf/events", siteEventsLimiter, express.text({ type: "*/*", limit: "2kb" }), async (req, res) => {
        // Always 204: a beacon has nobody to tell; invalid or unknown input is dropped.
        res.status(204).end();
        try {
            const publishId = String(req.params.publishId);
            if (!/^[a-z0-9]{6,12}$/.test(publishId) || typeof req.body !== "string") return;
            const parsed = siteEventSchema.safeParse(JSON.parse(req.body));
            if (!parsed.success) return;
            const deployment = await deploymentRepository.findByPublishId(publishId);
            if (!deployment || deployment.status !== "live" || deployment.isAdminBlocked) return;
            siteEventCounter.count(parsed.data, {
                ownerUserId: deployment.userId,
                projectId: deployment.projectId,
                publishId: deployment.publishId,
                // The page was opened from Andy (`?from=andy` in the page address the beacon carries).
                internal: /[?&]from=andy(?:[&#]|$)/.test(String(req.get("referer") ?? "")),
            });
        } catch {
            // malformed beacon: nothing to record
        }
    });
    // The site's own policy page (siteLegal.ts): one page, built from what the deployed version
    // does, naming nobody. Same origin as the site; HTML with no script.
    const sitePolicySnapshots = new MongoPreviewSnapshotRepository();
    const platformHostsOf = (config: Awaited<ReturnType<typeof publicSites>>): string[] => {
        const hosts: string[] = [];
        const origin = (config as { sitesOrigin?: string }).sitesOrigin;
        if (origin) { try { hosts.push(new URL(origin).hostname.toLowerCase()); } catch { /* not a URL */ } }
        return hosts;
    };
    siteEventsRouter.get("/:publishId/_pf/legal", siteEventsLimiter, async (req, res, next) => {
        try {
            const publishId = String(req.params.publishId);
            const notFound = () => { res.status(404).setHeader("Cache-Control", "no-store").type("text/plain").send("Not found"); };
            if (!/^[a-z0-9]{6,12}$/.test(publishId)) return notFound();
            const deployment = await deploymentRepository.findByPublishId(publishId);
            if (!deployment || deployment.status !== "live" || deployment.isAdminBlocked) return notFound();
            if (!(await isSiteHost(req, publishId))) return notFound();
            const [project, snapshot] = await Promise.all([
                projectRepository.findById(deployment.projectId),
                sitePolicySnapshots.findById(deployment.projectId, deployment.snapshotId),
            ]);
            if (!project || project.ownerUserId !== deployment.userId || !snapshot) return notFound();
            const facts = siteLegalFactsOf({
                siteName: project.name,
                updatedAt: deployment.deployedAt ?? deployment.updatedAt,
                artifacts: snapshot.artifacts,
                serviceManifest: snapshot.serviceManifest,
                formSettings: project.serviceConfig?.forms,
                retentionDays: formSubmissionLimits().retentionDays,
                // The platform's own hosts (app, sites origin) are not third parties: media and the
                // runtime come from them.
                ownHosts: [(req.hostname ?? "").toLowerCase(), ...APP_HOSTS, ...platformHostsOf(await publicSites())],
                requestedLanguage: typeof req.query.lang === "string" ? req.query.lang : undefined,
            });
            res.status(200)
                .setHeader("Cache-Control", "public, max-age=300")
                .setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'")
                .setHeader("X-Content-Type-Options", "nosniff")
                .setHeader("X-Robots-Tag", "noindex")
                .type("html")
                .send(renderSiteLegalPage(facts));
        } catch (error) {
            next(error);
        }
    });

    // A deploy stops the API with SIGTERM: write the last minute of counts before exiting
    // (Docker waits up to 10 s). Not in tests, where many routers are built and no signal comes.
    if (process.env.NODE_ENV !== "test" && !shutdownFlushRegistered) {
        shutdownFlushRegistered = true;
        process.once("SIGTERM", () => {
            clearInterval(siteVisitFlush);
            clearInterval(siteEventFlush);
            Promise.all([siteVisitCounter.flush(), siteEventCounter.flush()])
                .catch(() => { /* nothing more to do on the way out */ })
                .finally(() => process.exit(0));
        });
    }

    const projectDataNotifier = new ProjectDataNotifier({ notifications: new MongoSystemNotificationRepository(), email: composeEmailQueue() });
    const formSubmitRouter = createPublishedFormSubmitRouter({
        submitForm: new SubmitPublishedForm({
            deployments: deploymentRepository,
            users: userRepository,
            projects: projectRepository,
            snapshots: new MongoPreviewSnapshotRepository(),
            submissions: new MongoFormSubmissionRepository(),
            ipHashSalt: resolveFormIpHashSalt(env),
            ...formSubmissionLimits(),
            onStored: (event) => projectDataNotifier.formSubmission(event),
        }),
        isSiteHost,
    });

    // ---- A site's own subdomain: {label}.{publicDomain} ----
    // The label names one site (slug or publishId); the host serves that site at its root and
    // nothing else. siteHostGate runs before every router of the API: on a site host it lets
    // through only the site's pages, /health, public media and the site's own form submit, so a
    // site's script never reaches /v1 or another site on its origin.
    async function siteForLabel(label: string): Promise<SiteDeployment | null> {
        if (isPublicSiteSlug(label)) return deploymentRepository.findLiveByCustomSlug(label);
        if (PUBLISH_ID_RE.test(label)) return deploymentRepository.findByPublishId(label);
        return null;
    }

    const SITE_HOST_PATHS: Array<{ method: string; pattern: RegExp }> = [
        { method: "GET", pattern: /^\/health$/ },
        { method: "GET", pattern: /^\/p\/media\/[^/]+$/ },
        { method: "POST", pattern: /^\/p\/[a-z0-9]{6,12}\/_pf\/forms\/[^/]+\/submit$/ },
        // Runtime statistics beacons of the site (A1b/A2): bounded events, totals only.
        { method: "POST", pattern: /^\/p\/[a-z0-9]{6,12}\/_pf\/events$/ },
        // The site's policy page (siteLegal.ts).
        { method: "GET", pattern: /^\/p\/[a-z0-9]{6,12}\/_pf\/legal$/ },
        // Site data (D3b): the site's own records, read-only. ReadPublishedSiteData refuses any other site's.
        { method: "GET", pattern: /^\/p\/[a-z0-9]{6,12}\/_pf\/data\/[a-z][a-z0-9-]{0,31}(?:\/[a-z0-9-]{1,48})?$/ },
        { method: "GET", pattern: /^\/(?:data\/)?[^/]*$/ },
    ];

    async function siteHostGate(req: Request, res: Response, next: NextFunction): Promise<void> {
        const host = (req.hostname ?? "").toLowerCase();
        // App hosts and dotless internal names (compose service names, localhost) never are site hosts.
        if (!host.includes(".") || APP_HOSTS.includes(host)) return next();
        try {
            const label = subdomainSiteLabel(host, await publicSites());
            if (!label) return next();
            const method = req.method === "HEAD" ? "GET" : req.method;
            const pathname = req.path;
            if (SITE_HOST_PATHS.some((entry) => entry.method === method && entry.pattern.test(pathname))) return next();
            res.status(404).send("Not found");
        } catch (error) {
            next(error);
        }
    }

    const siteDataRouter = createPublishedSiteDataRouter({ read: composeReadPublishedSiteData(), isSiteHost });

    return { apiRouter, staticRouter, publicRouter, siteRouter, formSubmitRouter, siteDataRouter, siteEventsRouter, siteHostGate };
}
