import type { ProjectSeoDto, SiteSeoViewDto, UpdateProjectSeoInput } from "@andy-code-cat/contracts";
import type { Project, ProjectSeo } from "../../domain/entities/Project";
import type { ProjectRepository } from "../../domain/repositories/ProjectRepository";
import type { SiteDeploymentRepository } from "../../domain/repositories/SiteDeploymentRepository";
import type { PreviewSnapshotRepository } from "../../domain/repositories/PreviewSnapshotRepository";
import type { PlatformConfigRepository } from "../../domain/repositories/PlatformConfigRepository";
import type { PublishProject } from "../use-cases/PublishProject";
import { ExecutionLogger } from "../services/ExecutionLogger";
import { resolvePublicSitesConfig, resolvePublicSiteUrl } from "../publish/publicSiteAddress";
import { resolvePlatformSeoSettings } from "./platformSeoSettings";
import { buildSeoHead, computeSiteSeo, extractSeoTags, siteAbsoluteUrl, sitePublicationAddress } from "./siteSeo";
import { chooseSeoImage, type SeoImageDeps } from "./seoImage";

function refused(statusCode: number, code: string, userMessage: string): Error {
    return Object.assign(new Error(userMessage), { statusCode, code, userMessage });
}

export interface ProjectSeoServiceDeps {
    projects: Pick<ProjectRepository, "findByIdForUser" | "setSeo">;
    deployments: Pick<SiteDeploymentRepository, "findActiveByProjectId">;
    snapshots: Pick<PreviewSnapshotRepository, "findById" | "getActiveForProject">;
    platformConfig: Pick<PlatformConfigRepository, "get">;
    images: SeoImageDeps;
    publish: Pick<PublishProject, "rerenderLive">;
    /** The live index.html of a site, or null. */
    readLiveIndex(publishId: string): Promise<string | null>;
}

const OG_TYPES = /^image\/(jpeg|jpg|png|webp|gif)$/i;

function overridesDto(seo: ProjectSeo | undefined): ProjectSeoDto {
    return {
        ...(seo?.title ? { title: seo.title } : {}),
        ...(seo?.description ? { description: seo.description } : {}),
        ...(seo?.imageAssetId ? { imageAssetId: seo.imageAssetId } : {}),
        indexable: seo?.indexable !== false,
    };
}

/**
 * The Hub's SEO tab (SEO_PUBLISHED_SITES.md, PROJECT_HUB_SPEC.md): every tag the live site carries,
 * computed by the same functions the publish uses; the owner's overrides; the re-render of the live
 * head. Ownership is the caller's sandbox check, and every read here is scoped to the owner again.
 */
export class ProjectSeoService {
    constructor(private readonly deps: ProjectSeoServiceDeps) { }

    async view(projectId: string, userId: string): Promise<SiteSeoViewDto> {
        const project = await this.deps.projects.findByIdForUser(projectId, userId);
        if (!project) throw refused(404, "PROJECT_NOT_FOUND", "Project not found.");
        return this.viewOf(project, userId);
    }

    async update(projectId: string, userId: string, input: UpdateProjectSeoInput): Promise<SiteSeoViewDto & { metadataRendered: boolean | null }> {
        const project = await this.deps.projects.findByIdForUser(projectId, userId);
        if (!project) throw refused(404, "PROJECT_NOT_FOUND", "Project not found.");
        if (input.imageAssetId) {
            const asset = await this.deps.images.assets.findById(input.imageAssetId, projectId, userId);
            if (!asset || asset.externalUrl) throw refused(404, "SEO_IMAGE_NOT_FOUND", "This image is not in the project's media.");
            if (!OG_TYPES.test(asset.mimeType.split(";")[0]!.trim())) {
                throw refused(400, "SEO_IMAGE_NOT_SUPPORTED", "The social image must be a JPEG, PNG, WebP or GIF image.");
            }
        }
        const next: ProjectSeo = { ...(project.seo ?? {}) };
        for (const key of ["title", "description", "imageAssetId"] as const) {
            const value = input[key];
            if (value === undefined) continue;
            if (value === null || value === "") delete next[key];
            else next[key] = value;
        }
        if (input.indexable !== undefined) next.indexable = input.indexable;
        const saved = await this.deps.projects.setSeo(projectId, userId, next);
        if (!saved) throw refused(404, "PROJECT_NOT_FOUND", "Project not found.");
        const metadataRendered = await this.rerenderQuietly(projectId, userId, "seo-overrides");
        return { ...(await this.viewOf(saved, userId)), metadataRendered };
    }

    /** The Hub's "update published metadata": refused when nothing is published. */
    async rerender(projectId: string, userId: string): Promise<SiteSeoViewDto> {
        const project = await this.deps.projects.findByIdForUser(projectId, userId);
        if (!project) throw refused(404, "PROJECT_NOT_FOUND", "Project not found.");
        const result = await this.deps.publish.rerenderLive(projectId, userId, "owner");
        if (!result) throw refused(409, "SITE_NOT_PUBLISHED", "The project has no published site.");
        return this.viewOf(project, userId);
    }

    /** True when re-rendered, false when it failed (logged), null when nothing is published. */
    private async rerenderQuietly(projectId: string, userId: string, reason: string): Promise<boolean | null> {
        try {
            return (await this.deps.publish.rerenderLive(projectId, userId, reason)) ? true : null;
        } catch (error) {
            ExecutionLogger.instance.emit({
                projectId,
                domain: "export",
                eventType: "site_rerender_failed",
                level: "warn",
                status: "failure",
                metadata: { reason, error: error instanceof Error ? error.message.slice(0, 300) : "unknown" },
            });
            return false;
        }
    }

    private async viewOf(project: Project, userId: string): Promise<SiteSeoViewDto> {
        const deployment = await this.deps.deployments.findActiveByProjectId(project.id);
        const live = deployment && deployment.userId === userId ? deployment : null;
        const snapshot = live
            ? await this.deps.snapshots.findById(project.id, live.snapshotId)
            : await this.deps.snapshots.getActiveForProject(project.id);
        const platformConfig = await this.deps.platformConfig.get().catch(() => null);
        const config = resolvePublicSitesConfig(platformConfig);
        const platformSeo = resolvePlatformSeoSettings(platformConfig);
        const canonical = live ? sitePublicationAddress({ deployment: live, publicSitesConfig: config, platformSeo }).canonicalUrl : null;
        const siteUrl = live ? siteAbsoluteUrl(live, config) : null;
        const { choice } = snapshot
            ? await chooseSeoImage(this.deps.images, {
                projectId: project.id,
                userId,
                imageAssetId: project.seo?.imageAssetId,
                coverAssetId: project.coverAssetId,
                snapshot,
                // Live: read the files as the render does, so a source that cannot be read is skipped
                // here too and the view matches the page exactly.
                read: !!live,
            })
            : { choice: null };
        const base = canonical ?? siteUrl;
        let seo = computeSiteSeo({
            project,
            html: snapshot?.artifacts.html ?? "",
            canonical,
            instanceNoindex: platformSeo.indexing === false,
            siteUrl,
            image: choice ? {
                source: choice.source,
                url: base && (!live || choice.bytes) ? `${base}${choice.fileName}` : null,
                mimeType: choice.mimeType,
                ...(choice.assetId ? { assetId: choice.assetId } : {}),
                ...(choice.snapshotId ? { snapshotId: choice.snapshotId } : {}),
            } : null,
        });
        // Not published yet: the address is assigned at publish, so the robots value shown is the one
        // the installation will give it (indexable in subdomain mode unless the owner said no).
        if (!live && seo.noindexReason === "no-publication-domain" && config.urlMode === "subdomain" && config.publicDomain) {
            seo = { ...seo, indexable: true, noindexReason: null, robots: "index, follow" };
        }
        const tags = buildSeoHead(seo);
        let inSync: boolean | null = null;
        if (live) {
            const html = await this.deps.readLiveIndex(live.publishId).catch(() => null);
            inSync = html === null ? null : extractSeoTags(html).join("") === tags.join("");
        }
        return {
            overrides: overridesDto(project.seo),
            computed: {
                title: seo.title,
                titleSource: seo.titleSource,
                description: seo.description,
                descriptionSource: seo.descriptionSource,
                language: seo.language,
                canonical: seo.canonical,
                indexable: seo.indexable,
                noindexReason: seo.noindexReason,
                robots: seo.robots,
                image: seo.image ? {
                    source: seo.image.source,
                    url: seo.image.url,
                    ...(seo.image.assetId ? { assetId: seo.image.assetId } : {}),
                    ...(seo.image.snapshotId ? { snapshotId: seo.image.snapshotId } : {}),
                } : null,
                twitterCard: seo.twitterCard,
                schemaType: seo.schemaType,
                jsonLd: seo.jsonLd,
                tags,
            },
            snapshotId: snapshot?.id ?? null,
            site: { published: !!live, publicUrl: live ? resolvePublicSiteUrl(live, config) : null, inSync },
        };
    }
}
