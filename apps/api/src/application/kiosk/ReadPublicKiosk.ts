/**
 * The public read of a kiosk (docs/specs/KIOSK_MODE.md §5.2): what a guest may see, decided from
 * the stores on every read.
 *
 * - A kiosk is public while it is active and its owner's account is usable (not blocked, not gone).
 * - An item is shown while it is a live project of the kiosk's owner with a live, unblocked
 *   deployment (§10.1: guests see only published items), at the published address.
 * - Its leaderboard is on when the published version declares one (artifactProfile capability
 *   `leaderboard`, §10.4); a version without a profile (written before the scanner) has none.
 */
import type { KioskExperienceDto, KioskPublicDto, KioskPublicItemDto } from "@andy-code-cat/contracts";
import type { Kiosk } from "../../domain/entities/Kiosk";
import type { Project } from "../../domain/entities/Project";
import type { SiteDeployment } from "../../domain/entities/SiteDeployment";
import type { PublicSitesConfig } from "../../domain/entities/PlatformConfig";
import type { BrandAsset } from "../../domain/entities/BrandAsset";
import type { KioskRepository } from "../../domain/repositories/KioskRepository";
import type { ProjectRepository } from "../../domain/repositories/ProjectRepository";
import type { SiteDeploymentRepository } from "../../domain/repositories/SiteDeploymentRepository";
import type { PreviewSnapshotRepository } from "../../domain/repositories/PreviewSnapshotRepository";
import type { UserRepository } from "../../domain/repositories/UserRepository";
import type { BrandAssetRepository } from "../../domain/repositories/BrandAssetRepository";
import { resolvePublicSiteUrl } from "../publish/publicSiteAddress";
import { kioskNotFound } from "./ManageKiosks";

const PROJECT_ID_RE = /^[a-f0-9]{24}$/;
const MAX_THEME_COLORS = 5;
const SYNOPSIS_MAX_CHARS = 400;
const TAGS_MAX = 8;

export interface PublicKioskItem {
    project: Project;
    deployment: SiteDeployment;
    leaderboard: boolean;
}

export interface ReadPublicKioskDependencies {
    kiosks: Pick<KioskRepository, "findBySlug">;
    users: Pick<UserRepository, "findById">;
    projects: Pick<ProjectRepository, "findById">;
    deployments: Pick<SiteDeploymentRepository, "findActiveByProjectId">;
    snapshots: Pick<PreviewSnapshotRepository, "findById">;
    brandAssets: Pick<BrandAssetRepository, "listByUser" | "listByProject">;
    publicSites: () => Promise<PublicSitesConfig>;
}

/** Hex colours of a palette entry ("#112233, #abc …"), in order, without duplicates. */
export function paletteColors(value: string | undefined): string[] {
    const found = (value ?? "").match(/#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g) ?? [];
    return [...new Set(found.map((color) => color.toLowerCase()))].slice(0, MAX_THEME_COLORS);
}

function activePalette(assets: readonly BrandAsset[]): string[] {
    const palette = assets
        .filter((asset) => asset.isActive && asset.role === "brand_color_palette" && asset.valueType === "color_list")
        // Same order as the brand lists (priority ascending): the first one is the one in use.
        .sort((a, b) => a.priority - b.priority)[0];
    return paletteColors(palette?.textValue);
}

/** What a guest's view shows and allows (KIOSK_MODE.md §12): the settings, never the caps. */
export function kioskExperience(kiosk: Kiosk): KioskExperienceDto {
    const { settings } = kiosk;
    return {
        view: settings.view,
        guestCanSwitchView: settings.guestCanSwitchView,
        cardFields: [...settings.cardFields],
        functions: [...settings.functions],
        createLabel: settings.createLabel,
        guestCanCreate: kiosk.status === "active" && settings.access === "guests" && settings.functions.includes("create"),
        generator: settings.generator,
    };
}

export class ReadPublicKiosk {
    constructor(private readonly deps: ReadPublicKioskDependencies) { }

    /** The kiosk a guest may open, or null (unknown, paused, owner blocked or gone). */
    async kiosk(slug: string): Promise<Kiosk | null> {
        const kiosk = await this.deps.kiosks.findBySlug(slug);
        if (!kiosk || kiosk.status !== "active") return null;
        const owner = await this.deps.users.findById(kiosk.ownerUserId);
        if (!owner || owner.isBlocked) return null;
        return kiosk;
    }

    /** One shelf item as a guest may use it, or null. */
    async item(kiosk: Kiosk, projectId: string): Promise<PublicKioskItem | null> {
        if (!PROJECT_ID_RE.test(projectId) || !kiosk.itemIds.includes(projectId)) return null;
        const project = await this.deps.projects.findById(projectId);
        if (!project || project.ownerUserId !== kiosk.ownerUserId) return null;
        const deployment = await this.deps.deployments.findActiveByProjectId(projectId);
        if (!deployment || deployment.status !== "live" || deployment.isAdminBlocked || deployment.userId !== kiosk.ownerUserId) return null;
        const snapshot = await this.deps.snapshots.findById(projectId, deployment.snapshotId);
        const leaderboard = snapshot?.metadata?.artifactProfile?.capabilities.includes("leaderboard") ?? false;
        return { project, deployment, leaderboard };
    }

    async execute(slug: string): Promise<KioskPublicDto> {
        const kiosk = await this.kiosk(slug);
        if (!kiosk) throw kioskNotFound();
        const [config, resolved, colors] = await Promise.all([
            this.deps.publicSites(),
            Promise.all(kiosk.itemIds.map((projectId) => this.item(kiosk, projectId).catch(() => null))),
            this.themeColors(kiosk),
        ]);
        const items = resolved
            .filter((item): item is PublicKioskItem => item !== null)
            .map((item) => this.toItemDto(item, config));
        return { slug: slug, title: kiosk.title, skin: kiosk.skin, experience: kioskExperience(kiosk), theme: { colors }, items };
    }

    private toItemDto({ project, deployment, leaderboard }: PublicKioskItem, config: PublicSitesConfig): KioskPublicItemDto {
        return {
            projectId: project.id,
            title: project.name,
            synopsis: (project.siteMeta?.synopsis ?? "").slice(0, SYNOPSIS_MAX_CHARS),
            tags: (project.siteMeta?.tags ?? []).slice(0, TAGS_MAX),
            coverUrl: project.coverAssetId ? `/p/media/${encodeURIComponent(project.coverAssetId)}` : null,
            publicUrl: resolvePublicSiteUrl(deployment, config),
            leaderboard,
        };
    }

    /** The guide's palette first (§9.1: the guide themes the shell), then the owner's account palette. */
    private async themeColors(kiosk: Kiosk): Promise<string[]> {
        try {
            if (kiosk.guideProjectId) {
                const fromGuide = activePalette(await this.deps.brandAssets.listByProject(kiosk.guideProjectId, kiosk.ownerUserId));
                if (fromGuide.length) return fromGuide;
            }
            return activePalette((await this.deps.brandAssets.listByUser(kiosk.ownerUserId)).filter((asset) => asset.scope === "user"));
        } catch (error) {
            // The shell has its own colours; a brand that cannot be read is logged, never fatal.
            console.warn("[kiosk] brand colours not read", { kioskId: kiosk.id, error: error instanceof Error ? error.name : "unknown" });
            return [];
        }
    }
}
