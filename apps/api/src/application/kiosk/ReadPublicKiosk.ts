/**
 * The public read of a kiosk (docs/specs/KIOSK_MODE.md §5.2, §12.1.6): what a guest may see,
 * decided from the stores on every read.
 *
 * - A kiosk is public while it is active and its owner's account is usable (not blocked, not gone).
 * - The shelf is the kiosk's own list (shelf source "manual") or every game of the owner (shelf
 *   source "allGames": the Arcade's filter, a game preset), the newest KIOSK_MAX_ITEMS of them; never
 *   an item waiting for the owner's approval (nor one it rejected: approval mode never publishes it).
 * - An item is shown while it is a live project of the kiosk's owner with a live, unblocked
 *   deployment (§10.1: guests see only published items), at the published address.
 * - Its leaderboard is on when the published version declares one (artifactProfile capability
 *   `leaderboard`, §10.4); a version without a profile (written before the scanner) has none.
 * - The optional card fields (author, date, record, NUOVO, cost) are read and sent only when the
 *   kiosk shows them.
 */
import {
    ARCADE_GAME_PRESET_IDS,
    KIOSK_MAX_ITEMS,
    LEADERBOARD_DEFAULT_BOARD_ID,
    type KioskExperienceDto,
    type KioskPublicDto,
    type KioskPublicItemDto,
} from "@andy-code-cat/contracts";
import type { Kiosk } from "../../domain/entities/Kiosk";
import type { Project } from "../../domain/entities/Project";
import type { SiteDeployment } from "../../domain/entities/SiteDeployment";
import type { PublicSitesConfig } from "../../domain/entities/PlatformConfig";
import type { BrandAsset } from "../../domain/entities/BrandAsset";
import type { User } from "../../domain/entities/User";
import type { KioskRepository } from "../../domain/repositories/KioskRepository";
import type { ProjectRepository } from "../../domain/repositories/ProjectRepository";
import type { SiteDeploymentRepository } from "../../domain/repositories/SiteDeploymentRepository";
import type { PreviewSnapshotRepository } from "../../domain/repositories/PreviewSnapshotRepository";
import type { UserRepository } from "../../domain/repositories/UserRepository";
import type { BrandAssetRepository } from "../../domain/repositories/BrandAssetRepository";
import type { LeaderboardRepository } from "../../domain/repositories/LeaderboardRepository";
import type { ICostTransactionRepository } from "../../domain/repositories/ICostTransactionRepository";
import { resolvePublicSiteUrl } from "../publish/publicSiteAddress";
import { kioskNotFound } from "./ManageKiosks";

const PROJECT_ID_RE = /^[a-f0-9]{24}$/;
const MAX_THEME_COLORS = 5;
const SYNOPSIS_MAX_CHARS = 400;
const TAGS_MAX = 8;
const AUTHOR_MAX_CHARS = 60;
/** "NUOVO": published in the last 7 days. */
export const KIOSK_NEW_ITEM_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const GAME_PRESETS = new Set<string>(ARCADE_GAME_PRESET_IDS);

export interface PublicKioskItem {
    project: Project;
    deployment: SiteDeployment;
    leaderboard: boolean;
    /** The live version has a screenshot, published as the site's `og-image.jpg` (SEO head). */
    hasScreenshot?: boolean;
}

/**
 * A shelf card's picture, in the og:image order of the SEO head (application/seo/seoImage.ts): the
 * owner's featured image, then the social image override, then the live version's screenshot, which
 * publication copies into the site as `og-image.jpg`. Null when there is none.
 */
export function kioskItemCoverUrl(project: Pick<Project, "coverAssetId" | "seo">, hasScreenshot: boolean | undefined, publicUrl: string | null): string | null {
    const assetId = project.coverAssetId ?? project.seo?.imageAssetId;
    if (assetId) return `/p/media/${encodeURIComponent(assetId)}`;
    if (hasScreenshot && publicUrl) return `${publicUrl.replace(/\/+$/, "")}/og-image.jpg`;
    return null;
}

export interface ReadPublicKioskDependencies {
    kiosks: Pick<KioskRepository, "findBySlug">;
    users: Pick<UserRepository, "findById">;
    projects: Pick<ProjectRepository, "findById" | "listForUser">;
    deployments: Pick<SiteDeploymentRepository, "findActiveByProjectId">;
    snapshots: Pick<PreviewSnapshotRepository, "findById">;
    brandAssets: Pick<BrandAssetRepository, "listByUser" | "listByProject">;
    /** The record card field: the best score of each game of the owner. */
    leaderboard: Pick<LeaderboardRepository, "bestPerProject">;
    /** The cost card field: what each project of the owner cost (the ledger). */
    costs: Pick<ICostTransactionRepository, "summarizeProjectsByUser">;
    publicSites: () => Promise<PublicSitesConfig>;
    now?: () => Date;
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
        totem: { ...settings.totem },
    };
}

/** The author card field: the owner's name as the account gives it; never the e-mail. */
export function kioskAuthorName(owner: Pick<User, "firstName" | "lastName">): string {
    return [owner.firstName, owner.lastName].map((part) => part?.trim() ?? "").filter(Boolean).join(" ").slice(0, AUTHOR_MAX_CHARS);
}

/** On the kiosk's shelf: the kiosk's list, or (all games) a game; never one waiting for approval. */
export function onKioskShelf(kiosk: Pick<Kiosk, "settings" | "itemIds" | "pendingItemIds">, project: Pick<Project, "id" | "presetId">): boolean {
    if (kiosk.pendingItemIds.includes(project.id)) return false;
    return kiosk.settings.shelfSource === "allGames"
        ? Boolean(project.presetId && GAME_PRESETS.has(project.presetId))
        : kiosk.itemIds.includes(project.id);
}

export class ReadPublicKiosk {
    constructor(private readonly deps: ReadPublicKioskDependencies) { }

    /** The kiosk a guest may open, or null (unknown, paused, owner blocked or gone). */
    async kiosk(slug: string): Promise<Kiosk | null> {
        return (await this.kioskAndOwner(slug))?.kiosk ?? null;
    }

    private async kioskAndOwner(slug: string): Promise<{ kiosk: Kiosk; owner: User } | null> {
        const kiosk = await this.deps.kiosks.findBySlug(slug);
        if (!kiosk || kiosk.status !== "active") return null;
        const owner = await this.deps.users.findById(kiosk.ownerUserId);
        if (!owner || owner.isBlocked) return null;
        return { kiosk, owner };
    }

    /** One shelf item as a guest may use it, or null. */
    async item(kiosk: Kiosk, projectId: string): Promise<PublicKioskItem | null> {
        if (!PROJECT_ID_RE.test(projectId)) return null;
        // The kiosk's list is checked before any read; "all games" needs the project's preset.
        if (kiosk.settings.shelfSource === "manual" && !onKioskShelf(kiosk, { id: projectId })) return null;
        const project = await this.deps.projects.findById(projectId);
        if (!project || project.ownerUserId !== kiosk.ownerUserId || !onKioskShelf(kiosk, project)) return null;
        return this.published(kiosk, project);
    }

    private async published(kiosk: Kiosk, project: Project): Promise<PublicKioskItem | null> {
        const deployment = await this.deps.deployments.findActiveByProjectId(project.id);
        if (!deployment || deployment.status !== "live" || deployment.isAdminBlocked || deployment.userId !== kiosk.ownerUserId) return null;
        const snapshot = await this.deps.snapshots.findById(project.id, deployment.snapshotId);
        const leaderboard = snapshot?.metadata?.artifactProfile?.capabilities.includes("leaderboard") ?? false;
        return { project, deployment, leaderboard, hasScreenshot: Boolean(snapshot?.thumbnailPath) };
    }

    /** The shelf in order: the kiosk's list, or every game of the owner, newest first. */
    private async shelf(kiosk: Kiosk): Promise<PublicKioskItem[]> {
        const settle = (item: Promise<PublicKioskItem | null>) => item.catch(() => null);
        if (kiosk.settings.shelfSource === "manual") {
            const resolved = await Promise.all(kiosk.itemIds.map((projectId) => settle(this.item(kiosk, projectId))));
            return resolved.filter((item): item is PublicKioskItem => item !== null);
        }
        // The newest KIOSK_MAX_ITEMS games only, cut before any deployment or version is read: a
        // public read costs at most that many lookups, however many games the owner has.
        const games = (await this.deps.projects.listForUser(kiosk.ownerUserId))
            .filter((project) => onKioskShelf(kiosk, project))
            .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
            .slice(0, KIOSK_MAX_ITEMS);
        const resolved = await Promise.all(games.map((project) => settle(this.published(kiosk, project))));
        return resolved.filter((item): item is PublicKioskItem => item !== null);
    }

    async execute(slug: string): Promise<KioskPublicDto> {
        const found = await this.kioskAndOwner(slug);
        if (!found) throw kioskNotFound();
        const { kiosk, owner } = found;
        const fields = new Set(kiosk.settings.cardFields);
        const [config, shelf, colors, best, costs] = await Promise.all([
            this.deps.publicSites(),
            this.shelf(kiosk),
            this.themeColors(kiosk),
            fields.has("record") ? this.deps.leaderboard.bestPerProject(kiosk.ownerUserId, LEADERBOARD_DEFAULT_BOARD_ID).catch(() => []) : Promise.resolve([]),
            fields.has("cost") ? this.deps.costs.summarizeProjectsByUser(kiosk.ownerUserId).catch(() => ({} as Record<string, number>)) : Promise.resolve({} as Record<string, number>),
        ]);
        const records = new Map(best.map((row) => [row.projectId, { player: row.best.player, score: row.best.score }]));
        const author = fields.has("author") ? kioskAuthorName(owner) : "";
        const now = (this.deps.now?.() ?? new Date()).getTime();
        const items = shelf.map((item): KioskPublicItemDto => {
            const dto = this.toItemDto(item, config);
            const publishedAt = item.deployment.createdAt;
            return {
                ...dto,
                ...(author ? { author } : {}),
                ...(fields.has("date") ? { publishedAt: publishedAt.toISOString() } : {}),
                ...(fields.has("record") && item.leaderboard ? { record: records.get(item.project.id) ?? null } : {}),
                ...(fields.has("newBadge") ? { isNew: now - publishedAt.getTime() < KIOSK_NEW_ITEM_WINDOW_MS } : {}),
                ...(fields.has("cost") ? { costEur: Math.round((costs[item.project.id] ?? 0) * 100) / 100 } : {}),
            };
        });
        return { slug: slug, title: kiosk.title, skin: kiosk.skin, experience: kioskExperience(kiosk), theme: { colors }, items };
    }

    private toItemDto({ project, deployment, leaderboard, hasScreenshot }: PublicKioskItem, config: PublicSitesConfig): KioskPublicItemDto {
        return {
            projectId: project.id,
            title: project.name,
            synopsis: (project.siteMeta?.synopsis ?? "").slice(0, SYNOPSIS_MAX_CHARS),
            tags: (project.siteMeta?.tags ?? []).slice(0, TAGS_MAX),
            coverUrl: kioskItemCoverUrl(project, hasScreenshot, resolvePublicSiteUrl(deployment, config)),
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
