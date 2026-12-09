import { resolveAccessibilitySwitches } from "@andy-code-cat/contracts";
import { companionSupportedFor, resolveAccessibilityPlatform } from "../accessibility/accessibilitySettings";
import { createHash, randomUUID } from "crypto";
import type { SiteDeployment } from "../../domain/entities/SiteDeployment";
import type { SiteDeploymentRepository } from "../../domain/repositories/SiteDeploymentRepository";
import type { PreviewSnapshotRepository } from "../../domain/repositories/PreviewSnapshotRepository";
import type { ProjectAssetRepository } from "../../domain/repositories/ProjectAssetRepository";
import type { LocalFileStorage } from "../../infra/storage/LocalFileStorage";
import type { PublishHistoryRepository } from "../../domain/repositories/PublishHistoryRepository";
import type { PlatformConfigRepository } from "../../domain/repositories/PlatformConfigRepository";
import type { Project, ProjectFormSettings } from "../../domain/entities/Project";
import type { ProjectRepository } from "../../domain/repositories/ProjectRepository";
import type { ExecutionLog } from "../../domain/entities/ExecutionLog";
import { resolvePublicSitesConfig } from "../publish/publicSiteAddress";
import { resolvePlatformSeoSettings } from "../seo/platformSeoSettings";
import { computeSiteSeo, injectSeoHead, siteAbsoluteUrl, sitePublicationAddress, type SiteSeo } from "../seo/siteSeo";
import { chooseSeoImage, type SeoImageDeps } from "../seo/seoImage";
import type { PreviewSnapshot } from "../../domain/entities/PreviewSnapshot";
import type { SiteDataSeedIgnoredDto } from "@andy-code-cat/contracts";
import { prepareArtifactServices } from "../platform-runtime/prepareArtifactServices";
import { assertGeneratedJavaScriptSyntax } from "../artifacts/generatedJavaScriptSyntax";
import { assertArtifactConformance } from "../artifacts/checkArtifactConformance";
import { assertNoUnresolvedMediaPlaceholders, UnresolvedMediaPlaceholderError } from "../media/assertResolvedMediaPlaceholders";
import { SystemNotifier } from "../services/SystemNotifier";
import { repairArtifactsForVisibility } from "../llm/artifactSafetyRepair";

// ---------------------------------------------------------------------------
// Artifact post-processing (same logic as ExportLayer1Zip, minimal version)
// ---------------------------------------------------------------------------

function extractInlineCss(html: string): { html: string; extracted: string } {
    const blocks: string[] = [];
    const cleaned = html.replace(/<style(?:[^>]*)>([\s\S]*?)<\/style>/gi, (_match, content: string) => {
        const trimmed = content.trim();
        if (trimmed) blocks.push(trimmed);
        return "";
    });
    return { html: cleaned, extracted: blocks.join("\n\n") };
}

const INLINE_SCRIPT_TAG_RE = /<script(?![^>]*\bsrc\s*=)[^>]*>([\s\S]*?)<\/script>/gi;
const INLINE_SCRIPT_OPEN_RE = /<script(?![^>]*\bsrc\s*=)[^>]*>/i;

function unsafeInlineScriptMarkup(): Error {
    return Object.assign(new Error("Artifact contains ambiguous inline script markup"), {
        statusCode: 422,
        code: "UNSAFE_INLINE_SCRIPT_MARKUP",
    });
}

export function extractInlineJs(html: string): { html: string; extracted: string } {
    const blocks: string[] = [];
    const preserved: Array<{ token: string; tag: string }> = [];
    let cleaned = html;
    let previous: string;
    let pass = 0;

    // Re-apply until stable: removing a nested tag once can join the surrounding characters
    // into a new <script> tag. A second-pass match is therefore ambiguous and is refused rather
    // than transformed into plausible output.
    do {
        previous = cleaned;
        cleaned = cleaned.replace(INLINE_SCRIPT_TAG_RE, (match, content: string) => {
            if (pass > 0 || /<\/?script/i.test(content)) throw unsafeInlineScriptMarkup();

            // Tailwind consumes this head configuration immediately after its CDN runtime.
            // Preserve the complete tag behind an unguessable placeholder while other inline
            // scripts are extracted, and reject nested script text inside the preserved block.
            if (/\btailwind\s*\.config\s*=/.test(content)) {
                const token = `\u0000pf-tailwind-${randomUUID()}\u0000`;
                preserved.push({ token, tag: match });
                return token;
            }

            const trimmed = content.trim();
            if (trimmed) blocks.push(trimmed);
            return "";
        });
        pass += 1;
    } while (cleaned !== previous);

    if (INLINE_SCRIPT_OPEN_RE.test(cleaned)) throw unsafeInlineScriptMarkup();
    for (const item of preserved) cleaned = cleaned.replace(item.token, item.tag);

    return { html: cleaned, extracted: blocks.join("\n\n") };
}

function stripMetaCsp(html: string): string {
    return html.replace(/<meta[^>]+http-equiv=["']Content-Security-Policy["'][^>]*>/gi, "");
}

function joinUniqueBlocks(...parts: string[]): string {
    const unique: string[] = [];
    const seen = new Set<string>();

    for (const part of parts) {
        const trimmed = part.trim();
        if (!trimmed) continue;
        const key = trimmed.replace(/\s+/g, " ").trim();
        if (seen.has(key)) continue;
        seen.add(key);
        unique.push(trimmed);
    }

    return unique.join("\n\n");
}

function ensureLinkTag(html: string): string {
    if (html.includes('href="style.css"')) return html;
    return html.replace(/<\/head>/i, `  <link rel="stylesheet" href="style.css">\n</head>`);
}

function ensureScriptTag(html: string): string {
    if (html.includes('src="script.js"')) return html;
    return html.replace(/<\/body>/i, `  <script src="script.js"></script>\n</body>`);
}

/**
 * Compute a short (8-char hex) SHA-256 fingerprint of the CSS + JS content.
 * This is injected as a query-string version into the HTML asset references so
 * that browsers fetch fresh assets on every republish without needing to break
 * the published site's stable URL (/p/{publishId}/).
 */
function computeContentVersion(css: string, js: string): string {
    return createHash("sha256").update(css + "\n" + js).digest("hex").slice(0, 8);
}

/**
 * Replace bare style.css / script.js references in the HTML with versioned URLs
 * (e.g. style.css?v=a1b2c3d4). The query string changes whenever content changes,
 * so long-cached CSS/JS is automatically invalidated on republish.
 */
function injectVersionHash(html: string, version: string): string {
    return html
        .replace(/href="style\.css"/g, `href="style.css?v=${version}"`)
        .replace(/src="script\.js"/g, `src="script.js?v=${version}"`);
}

const ABSOLUTE_HTTP_URL_RE = /https?:\/\/[^"'()\s]+/gi;

/** Published media is served by the same /p router as the site itself. */
export function normalizePublishedMediaUrls(content: string): string {
    return content.replace(ABSOLUTE_HTTP_URL_RE, (rawUrl) => {
        try {
            const url = new URL(rawUrl);
            if (!/^\/p\/media\/[^/]+$/i.test(url.pathname)) return rawUrl;
            return `${url.pathname}${url.search}${url.hash}`;
        } catch {
            return rawUrl;
        }
    });
}

function postProcess(artifacts: { html: string; css: string; js: string }) {
    // Also repair here: snapshots created before a guardrail was introduced
    // must still publish correctly without being rewritten in the database.
    const repaired = repairArtifactsForVisibility(artifacts);
    let { html, css, js } = repaired;

    html = stripMetaCsp(html);

    const { html: htmlNoCss, extracted: extractedCss } = extractInlineCss(html);
    html = htmlNoCss;
    const { html: htmlNoJs, extracted: extractedJs } = extractInlineJs(html);
    html = htmlNoJs;

    // If the dedicated field is already populated it is the canonical source —
    // the LLM also embeds the same content inline in HTML for iframe preview,
    // so merging would produce duplicate declarations. Fall back to extracted
    // content only when the dedicated field is empty.
    css = css.trim() ? css.trim() : joinUniqueBlocks(extractedCss);
    js = js.trim() ? js.trim() : joinUniqueBlocks(extractedJs);

    if (css.trim()) html = ensureLinkTag(html);
    if (js.trim()) html = ensureScriptTag(html);

    return { html: html.trim(), css: css.trim(), js: js.trim() };
}

/**
 * Inject operator-configured governance HTML fragments and analytics snippets into the
 * published site's HTML. Called after postProcess so injection targets are stable.
 */
function injectGovernanceHtml(
    html: string,
    injections: {
        headHtml?: string;
        headerHtml?: string;
        footerHtml?: string;
        scriptInHead?: string;
        scriptBeforeBodyClose?: string;
        googleTagManagerId?: string;
        googleAnalyticsId?: string;
        matomoSiteId?: string;
        matomoUrl?: string;
    },
): string {
    let out = html;

    // GTM snippet in <head>
    if (injections.googleTagManagerId?.trim()) {
        const gtmId = injections.googleTagManagerId.trim();
        const gtmHead = `<!-- Google Tag Manager -->\n<script>(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${gtmId}');</script>\n<!-- End Google Tag Manager -->`;
        out = out.replace(/<\/head>/i, `${gtmHead}\n</head>`);
    }

    // GA4 snippet in <head>
    if (injections.googleAnalyticsId?.trim()) {
        const gaId = injections.googleAnalyticsId.trim();
        const ga4Head = `<!-- Google Analytics -->\n<script async src="https://www.googletagmanager.com/gtag/js?id=${gaId}"></script>\n<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${gaId}');</script>\n<!-- End Google Analytics -->`;
        out = out.replace(/<\/head>/i, `${ga4Head}\n</head>`);
    }

    // scriptInHead inline in <head>
    if (injections.scriptInHead?.trim()) {
        out = out.replace(/<\/head>/i, `<script>${injections.scriptInHead.trim()}</script>\n</head>`);
    }

    // headHtml before </head>
    if (injections.headHtml?.trim()) {
        out = out.replace(/<\/head>/i, `${injections.headHtml.trim()}\n</head>`);
    }

    // GTM noscript after <body>
    if (injections.googleTagManagerId?.trim()) {
        const gtmId = injections.googleTagManagerId.trim();
        const gtmBody = `<!-- Google Tag Manager (noscript) -->\n<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=${gtmId}" height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>\n<!-- End Google Tag Manager (noscript) -->`;
        out = out.replace(/<body([^>]*)>/i, `<body$1>\n${gtmBody}`);
    }

    // headerHtml after <body>
    if (injections.headerHtml?.trim()) {
        out = out.replace(/<body([^>]*)>/i, `<body$1>\n${injections.headerHtml.trim()}`);
    }

    // Matomo before </body>
    if (injections.matomoSiteId?.trim() && injections.matomoUrl?.trim()) {
        const siteId = injections.matomoSiteId.trim();
        const trackerUrl = injections.matomoUrl.trim().replace(/\/$/, "");
        const matomo = `<!-- Matomo -->\n<script>var _paq=window._paq=window._paq||[];_paq.push(['trackPageView']);_paq.push(['enableLinkTracking']);(function(){var u='${trackerUrl}/';_paq.push(['setTrackerUrl',u+'matomo.php']);_paq.push(['setSiteId','${siteId}']);var d=document,g=d.createElement('script'),s=d.getElementsByTagName('script')[0];g.async=true;g.src=u+'matomo.js';s.parentNode.insertBefore(g,s);})();</script>\n<!-- End Matomo -->`;
        out = out.replace(/<\/body>/i, `${matomo}\n</body>`);
    }

    // scriptBeforeBodyClose inline before </body>
    if (injections.scriptBeforeBodyClose?.trim()) {
        out = out.replace(/<\/body>/i, `<script>${injections.scriptBeforeBodyClose.trim()}</script>\n</body>`);
    }

    // footerHtml before </body>
    if (injections.footerHtml?.trim()) {
        out = out.replace(/<\/body>/i, `${injections.footerHtml.trim()}\n</body>`);
    }

    return out;
}

// ---------------------------------------------------------------------------
// Short publish-id generator (8 lowercase hex chars from UUID)
// ---------------------------------------------------------------------------

async function generatePublishId(repo: SiteDeploymentRepository, maxRetries = 5): Promise<string> {
    for (let i = 0; i < maxRetries; i++) {
        const id = randomUUID().replace(/-/g, "").slice(0, 8).toLowerCase();
        const taken = await repo.isPublishIdTaken(id);
        if (!taken) return id;
    }
    throw Object.assign(new Error("Failed to generate unique publish ID"), { statusCode: 503 });
}

// ---------------------------------------------------------------------------
// Use-case
// ---------------------------------------------------------------------------

export interface PublishProjectInput {
    projectId: string;
    userId: string;
    snapshotId?: string;
    customSlug?: string;
    /** Preset ID of the project — used to resolve governance injections at publish time. */
    presetId?: string | null;
    formSettings?: ProjectFormSettings;
    /** The owner's accessibility switches; the companion is added when the platform offers it. */
    accessibility?: { layer?: boolean; companion?: boolean };
}

/** The publish gate of site data (D3b): approved collections, or a 409 the owner acts on. */
export interface SiteDataPublishGate {
    assertPublishable(scope: { ownerUserId: string; projectId: string }, manifest: PreviewSnapshot["serviceManifest"], snapshotId: string): Promise<SiteDataSeedIgnoredDto[]>;
}

/** A deployment, plus what the publish has to tell the owner about the site's data. */
export type PublishedSite = SiteDeployment & { seedIgnored?: SiteDataSeedIgnoredDto[] };

/**
 * What the SEO head of a published page is computed from (SEO_PUBLISHED_SITES.md): the project (its
 * overrides, name, synopsis, cover) and the og:image files. Without it a page is published with no
 * SEO head (unit tests of other concerns).
 */
export interface PublishSeoDeps {
    projects: Pick<ProjectRepository, "findByIdForUser">;
    images: SeoImageDeps;
    /** The execution log (ExecutionLogger in the composition): re-renders and partial SEO heads. */
    log: (event: Omit<ExecutionLog, "id" | "createdAt">) => void;
}

/** One render of a site: the same steps for a publish, a republish and a re-render. */
interface SiteRenderInput {
    publishId: string;
    /** The slug the deployment has once this render is live (it decides the canonical address). */
    customSlug: string | null;
    projectId: string;
    userId: string;
    snapshot: Pick<PreviewSnapshot, "id" | "artifacts" | "serviceManifest" | "thumbnailPath">;
    presetId?: string | null;
    formSettings?: ProjectFormSettings;
    accessibility?: PublishProjectInput["accessibility"];
}

interface RenderedSite {
    files: Record<string, string>;
    binaryFiles: Record<string, Buffer>;
    seo: SiteSeo | null;
}

export class PublishProject {
    constructor(
        private deploymentRepo: SiteDeploymentRepository,
        private snapshotRepo: PreviewSnapshotRepository,
        private storage: LocalFileStorage,
        private assetRepository?: ProjectAssetRepository,
        private historyRepo?: PublishHistoryRepository,
        private platformConfigRepo?: PlatformConfigRepository,
        private siteData?: SiteDataPublishGate,
        private seoDeps?: PublishSeoDeps,
    ) { }

    /** Companion on this site: the superadmin offers it, the owner wants it, the format supports it. */
    private async accessibilityCompanion(presetId: string | null | undefined, accessibility: PublishProjectInput["accessibility"]): Promise<boolean> {
        if (accessibility?.companion !== true || !this.platformConfigRepo) return false;
        const platform = resolveAccessibilityPlatform(await this.platformConfigRepo.get().catch(() => null));
        return resolveAccessibilitySwitches({ platform, project: accessibility, companionSupported: companionSupportedFor(presetId) }).companion;
    }

    async execute(input: PublishProjectInput): Promise<PublishedSite> {
        // 1. Resolve snapshot
        const snapshot = input.snapshotId
            ? await this.snapshotRepo.findById(input.projectId, input.snapshotId)
            : await this.snapshotRepo.getActiveForProject(input.projectId);

        if (!snapshot) {
            throw Object.assign(new Error("No snapshot found to publish"), { statusCode: 404 });
        }

        this.assertPublishableMedia(snapshot.artifacts, {
            projectId: input.projectId,
            userId: input.userId,
            snapshotId: snapshot.id,
        });

        // Site data: a version that reads collections publishes only once the owner approved them.
        const seedIgnored = this.siteData
            ? await this.siteData.assertPublishable({ ownerUserId: input.userId, projectId: input.projectId }, snapshot.serviceManifest, snapshot.id)
            : [];
        const withNotices = (deployment: SiteDeployment): PublishedSite => (seedIgnored.length > 0 ? { ...deployment, seedIgnored } : deployment);

        // 2. Validate and check uniqueness of customSlug (if provided)
        if (input.customSlug) {
            const taken = await this.deploymentRepo.isCustomSlugTaken(input.customSlug);
            if (taken) {
                throw Object.assign(new Error("This slug is already in use by another deployment"), { statusCode: 409 });
            }
        }

        // 3. Check for existing live deployment — re-publish if exists
        const existing = await this.deploymentRepo.findActiveByProjectId(input.projectId);

        if (existing) {
            return withNotices(await this.republish(existing, snapshot, input.userId, input.projectId, input.customSlug, input.presetId, input.formSettings, input.accessibility));
        }

        // 4. Generate publish ID
        const publishId = await generatePublishId(this.deploymentRepo);
        const url = `/p/${publishId}`;

        // 5. Render: services, post-processing, cache-busting hash, SEO head, governance
        const rendered = await this.renderSite({
            publishId,
            customSlug: input.customSlug ?? null,
            projectId: input.projectId,
            userId: input.userId,
            snapshot,
            presetId: input.presetId,
            formSettings: input.formSettings,
            accessibility: input.accessibility,
        });

        // 6. Write files to /data/www/{publishId}/
        const filesDeployed = await this.writeSite(publishId, rendered);

        // 7. Create SiteDeployment record — this is what reserves the slug: the unique slug index
        //    rejects a second deploying/live deployment with 409 before any slug directory exists.
        const deployment = await this.deploymentRepo.create({
            publishId,
            customSlug: input.customSlug,
            projectId: input.projectId,
            userId: input.userId,
            snapshotId: snapshot.id,
            url,
            filesDeployed,
        });

        // 8. Only the holder of the slug writes its directory ({customSlug}.domain.tld in subdomain mode)
        if (input.customSlug) {
            await this.writeSite(input.customSlug, rendered);
        }

        // 9. Mark as live
        const live = await this.deploymentRepo.updateStatus(deployment.id, "live", {
            deployedAt: new Date(),
        });

        // 10. Record publish event (non-blocking)
        void this.historyRepo?.record({
            projectId: input.projectId,
            userId: input.userId,
            publishId,
            deploymentId: deployment.id,
            snapshotId: snapshot.id,
            action: "publish",
            publishedAt: new Date(),
        }).catch(() => { /* non-critical */ });

        return withNotices(live ?? deployment);
    }

    private async republish(
        existing: SiteDeployment,
        snapshot: Pick<PreviewSnapshot, "id" | "artifacts" | "serviceManifest" | "thumbnailPath">,
        userId: string,
        projectId: string,
        newCustomSlug?: string,
        presetId?: string | null,
        formSettings?: ProjectFormSettings,
        accessibility?: PublishProjectInput["accessibility"],
    ): Promise<SiteDeployment> {
        const snapshotId = snapshot.id;
        const oldSlug = existing.customSlug;
        const slugChanged = newCustomSlug !== undefined && newCustomSlug !== oldSlug;
        const rendered = await this.renderSite({
            publishId: existing.publishId,
            customSlug: (slugChanged ? newCustomSlug : oldSlug) ?? null,
            projectId,
            userId,
            snapshot,
            presetId,
            formSettings,
            accessibility,
        });

        const filesDeployed = await this.writeSite(existing.publishId, rendered);

        // Handle customSlug change: clean up old slug dir, write to new one
        if (slugChanged) {
            // Claim the new slug first (unique index → 409 if taken); only then touch directories.
            await this.deploymentRepo.updateCustomSlug(existing.id, newCustomSlug ?? null);
            if (oldSlug) {
                await this.storage.deletePublishDir(oldSlug).catch(() => { /* best-effort */ });
            }
            if (newCustomSlug) {
                await this.writeSite(newCustomSlug, rendered);
            }
        } else if (existing.customSlug) {
            // Keep slug directory in sync with republished content
            await this.writeSite(existing.customSlug, rendered);
        }

        const updated = await this.deploymentRepo.updateStatus(existing.id, "live", {
            snapshotId,
            filesDeployed,
            deployedAt: new Date(),
        });

        // Record republish event (non-blocking)
        void this.historyRepo?.record({
            projectId,
            userId,
            publishId: existing.publishId,
            deploymentId: existing.id,
            snapshotId,
            action: "republish",
            publishedAt: new Date(),
        }).catch(() => { /* non-critical */ });

        return updated ?? existing;
    }

    /**
     * Re-render of the live site (SEO_PUBLISHED_SITES.md): the same snapshot through the same render,
     * written over the live files. No new history entry, no new publication date. Called when the
     * slug, the SEO overrides or the public-sites configuration change, and by the Hub's "update
     * published metadata". Null when the project has no live site of this owner.
     */
    async rerenderLive(projectId: string, userId: string, reason: string): Promise<{ deployment: SiteDeployment; seo: SiteSeo | null } | null> {
        const existing = await this.deploymentRepo.findActiveByProjectId(projectId);
        if (!existing || existing.userId !== userId) return null;
        const snapshot = await this.snapshotRepo.findById(projectId, existing.snapshotId);
        if (!snapshot) {
            throw Object.assign(new Error("The published version no longer exists"), { statusCode: 404, code: "PUBLISHED_SNAPSHOT_NOT_FOUND" });
        }
        const project = await this.seoDeps?.projects.findByIdForUser(projectId, userId) ?? null;
        const rendered = await this.renderSite({
            publishId: existing.publishId,
            customSlug: existing.customSlug ?? null,
            projectId,
            userId,
            snapshot,
            presetId: project?.presetId,
            formSettings: project?.serviceConfig?.forms,
            accessibility: project?.accessibility,
        }, project);
        const filesDeployed = await this.writeSite(existing.publishId, rendered);
        if (existing.customSlug) await this.writeSite(existing.customSlug, rendered);
        const updated = await this.deploymentRepo.updateStatus(existing.id, "live", { filesDeployed });
        this.seoDeps?.log({
            projectId,
            snapshotId: snapshot.id,
            domain: "export",
            eventType: "site_rerendered",
            level: "info",
            status: "success",
            metadata: { publishId: existing.publishId, reason, seo: rendered.seo ? { robots: rendered.seo.robots, canonical: rendered.seo.canonical, image: rendered.seo.image?.source ?? null } : null },
        });
        return { deployment: updated ?? existing, seo: rendered.seo };
    }

    /**
     * Every live site re-rendered, one after the other (the public-sites configuration changed, so
     * every canonical and og:url did). A site that fails is logged and the others go on.
     */
    async rerenderAllLive(reason: string): Promise<{ rendered: number; failed: number }> {
        let rendered = 0;
        let failed = 0;
        for (const deployment of await this.deploymentRepo.listLive()) {
            try {
                if (await this.rerenderLive(deployment.projectId, deployment.userId, reason)) rendered++;
            } catch (error) {
                failed++;
                this.seoDeps?.log({
                    projectId: deployment.projectId,
                    domain: "export",
                    eventType: "site_rerender_failed",
                    level: "warn",
                    status: "failure",
                    metadata: { publishId: deployment.publishId, reason, error: error instanceof Error ? error.message.slice(0, 300) : "unknown" },
                });
            }
        }
        return { rendered, failed };
    }

    /** Text files, then the binary ones (the og:image copy). Returns every file name written. */
    private async writeSite(directory: string, rendered: RenderedSite): Promise<string[]> {
        const written = await this.storage.writePublishFiles(directory, rendered.files);
        for (const [name, bytes] of Object.entries(rendered.binaryFiles)) {
            await this.storage.writePublishBinaryFile(directory, name, bytes);
            written.push(name);
        }
        return written;
    }

    private async renderSite(input: SiteRenderInput, knownProject?: Project | null): Promise<RenderedSite> {
        const { snapshot } = input;
        this.assertPublishableMedia(snapshot.artifacts, { projectId: input.projectId, userId: input.userId, snapshotId: snapshot.id });

        assertGeneratedJavaScriptSyntax(snapshot.artifacts.js);
        assertArtifactConformance(snapshot.artifacts, snapshot.serviceManifest);
        const formRuntime = prepareArtifactServices({
            artifacts: snapshot.artifacts,
            serviceManifest: snapshot.serviceManifest,
            formSettings: input.formSettings,
            delivery: "external-files",
            publishId: input.publishId,
            accessibilityCompanion: await this.accessibilityCompanion(input.presetId, input.accessibility),
        });
        const rawProcessed = postProcess(formRuntime.artifacts);
        const processed = {
            html: normalizePublishedMediaUrls(rawProcessed.html),
            css: normalizePublishedMediaUrls(rawProcessed.css),
            js: normalizePublishedMediaUrls(rawProcessed.js),
        };
        const version = computeContentVersion(processed.css, processed.js);
        let html = injectVersionHash(processed.html, version);
        const platformConfig = this.platformConfigRepo ? await this.platformConfigRepo.get().catch(() => null) : null;

        // SEO head (SEO_PUBLISHED_SITES.md): after every service, before governance. Its absolute
        // URLs never point at /p/media, so the media normalisation below leaves them alone.
        const binaryFiles: Record<string, Buffer> = {};
        let seo: SiteSeo | null = null;
        if (this.seoDeps) {
            const project = knownProject !== undefined ? knownProject : await this.seoDeps.projects.findByIdForUser(input.projectId, input.userId);
            if (project) {
                const config = resolvePublicSitesConfig(platformConfig);
                const address = { publishId: input.publishId, customSlug: input.customSlug };
                const publication = sitePublicationAddress({ deployment: address, publicSitesConfig: config, platformSeo: resolvePlatformSeoSettings(platformConfig) });
                const canonical = publication.canonicalUrl;
                const siteUrl = siteAbsoluteUrl(address, config);
                const { choice, skipped } = await chooseSeoImage(this.seoDeps.images, {
                    projectId: input.projectId,
                    userId: input.userId,
                    imageAssetId: project.seo?.imageAssetId,
                    coverAssetId: project.coverAssetId,
                    snapshot,
                    read: true,
                });
                const imageBase = canonical ?? siteUrl;
                if (choice?.bytes && imageBase) binaryFiles[choice.fileName] = choice.bytes;
                seo = computeSiteSeo({
                    project,
                    html: snapshot.artifacts.html,
                    canonical,
                    instanceNoindex: publication.instanceNoindex,
                    siteUrl,
                    image: choice ? {
                        source: choice.source,
                        url: choice.bytes && imageBase ? `${imageBase}${choice.fileName}` : null,
                        mimeType: choice.mimeType,
                        ...(choice.assetId ? { assetId: choice.assetId } : {}),
                        ...(choice.snapshotId ? { snapshotId: choice.snapshotId } : {}),
                    } : null,
                });
                const injected = injectSeoHead(html, seo);
                html = injected.html;
                if (!injected.injected || skipped.length > 0) {
                    this.seoDeps?.log({
                        projectId: input.projectId,
                        snapshotId: snapshot.id,
                        domain: "export",
                        eventType: "site_seo_partial",
                        level: "warn",
                        status: "partial",
                        metadata: { publishId: input.publishId, injected: injected.injected, imageSkipped: skipped },
                    });
                }
            }
        }

        // Governance HTML injections (operator-configured per presetId)
        const injections = platformConfig?.governanceByProduct?.[input.presetId ?? "default"]?.injections;
        if (injections) {
            html = injectGovernanceHtml(html, injections);
        }
        html = normalizePublishedMediaUrls(html);

        const files: Record<string, string> = { "index.html": html };
        if (processed.css) files["style.css"] = processed.css;
        if (processed.js) files["script.js"] = processed.js;
        Object.assign(files, formRuntime.runtimeFiles);
        return { files, binaryFiles, seo };
    }

    private assertPublishableMedia(
        artifacts: { html: string; css: string },
        context: { projectId: string; userId: string; snapshotId: string },
    ): void {
        try {
            assertNoUnresolvedMediaPlaceholders(artifacts, {
                operation: "publish",
                ...context,
            });
        } catch (error) {
            if (error instanceof UnresolvedMediaPlaceholderError) {
                SystemNotifier.instance.emit({
                    projectId: context.projectId,
                    userId: context.userId,
                    audience: "both",
                    domain: "publish",
                    severity: "error",
                    title: "Pubblicazione bloccata: media non risolti",
                    message: `Risolvi o rigenera i media prima di pubblicare. Placeholder: ${error.keys.join(", ")}.`,
                    sourceEventType: "publish_blocked_unresolved_media",
                    metadata: {
                        snapshotId: context.snapshotId,
                        unresolvedMediaKeys: error.keys,
                    },
                });
            }
            throw error;
        }
    }
}
