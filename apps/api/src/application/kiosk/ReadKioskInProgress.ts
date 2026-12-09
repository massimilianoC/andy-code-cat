/**
 * The owner's work in progress in a kiosk (docs/specs/KIOSK_MODE.md §11, "In sviluppo"): what the
 * signed-in owner sees on the kiosk's shelf besides what guests see, opening the workspace instead
 * of the site. Read only through the owner's route; the public read (ReadPublicKiosk) is unchanged
 * and guests never receive any of it.
 *
 * An item is the kiosk's when it was created in it (its guide is the kiosk, §11) or is on its shelf
 * (the hand-picked list, or every game of the owner on an "allGames" shelf). It is in progress when
 * its project has a version and that version is not what guests see: never published (`draft`), or
 * published with a newer version not yet published (`update`). Never:
 * - a guest creation waiting for approval (the Kiosk Hub's approval queue shows those) or rejected;
 * - a project without a version (a proposal's draft, a run still writing: the run banners show those);
 * - a project whose deployment an admin blocked.
 */
import { KIOSK_MAX_ITEMS, type KioskInProgressItemDto, type KioskInProgressState } from "@andy-code-cat/contracts";
import type { Kiosk } from "../../domain/entities/Kiosk";
import type { Project } from "../../domain/entities/Project";
import type { KioskRepository } from "../../domain/repositories/KioskRepository";
import type { PreviewSnapshotRepository } from "../../domain/repositories/PreviewSnapshotRepository";
import type { ProjectRepository } from "../../domain/repositories/ProjectRepository";
import type { SiteDeploymentRepository } from "../../domain/repositories/SiteDeploymentRepository";
import { kioskNotFound } from "./ManageKiosks";
import { kioskItemCoverUrl, onKioskShelf } from "./ReadPublicKiosk";

const SYNOPSIS_MAX_CHARS = 400;

export interface ReadKioskInProgressDependencies {
    kiosks: Pick<KioskRepository, "findByIdForOwner">;
    projects: Pick<ProjectRepository, "listForUser">;
    deployments: Pick<SiteDeploymentRepository, "findActiveByProjectId">;
    snapshots: Pick<PreviewSnapshotRepository, "getActiveForProjects">;
}

/** Created in the kiosk or on its shelf, and not a guest creation the owner has yet to decide or rejected. */
export function isKioskWork(kiosk: Pick<Kiosk, "id" | "settings" | "itemIds" | "pendingItemIds" | "rejectedItemIds">, project: Pick<Project, "id" | "presetId" | "parentProjectId">): boolean {
    if (kiosk.pendingItemIds.includes(project.id) || kiosk.rejectedItemIds.includes(project.id)) return false;
    return project.parentProjectId === kiosk.id || onKioskShelf(kiosk, project);
}

/**
 * Whether guests see the version the owner works on: null when they do (nothing in progress), else
 * the card's state. A blocked deployment is nobody's work in progress here: null.
 */
export function kioskInProgressState(activeSnapshotId: string, deployment: { status: string; snapshotId: string; isAdminBlocked?: boolean } | null): KioskInProgressState | null {
    if (deployment?.isAdminBlocked) return null;
    if (!deployment || deployment.status !== "live") return "draft";
    return deployment.snapshotId === activeSnapshotId ? null : "update";
}

export class ReadKioskInProgress {
    constructor(private readonly deps: ReadKioskInProgressDependencies) { }

    async execute(kioskId: string, ownerUserId: string): Promise<KioskInProgressItemDto[]> {
        const kiosk = await this.deps.kiosks.findByIdForOwner(kioskId, ownerUserId);
        if (!kiosk) throw kioskNotFound();
        // The newest projects (listForUser's order) first, cut before any version or deployment is read.
        const candidates = (await this.deps.projects.listForUser(ownerUserId))
            .filter((project) => isKioskWork(kiosk, project))
            .slice(0, KIOSK_MAX_ITEMS);
        if (!candidates.length) return [];
        const active = await this.deps.snapshots.getActiveForProjects(candidates.map((project) => project.id));
        const items = await Promise.all(candidates.map(async (project): Promise<KioskInProgressItemDto | null> => {
            const version = active.get(project.id);
            if (!version) return null;
            const deployment = await this.deps.deployments.findActiveByProjectId(project.id).catch(() => null);
            const state = kioskInProgressState(version.id, deployment && deployment.userId === ownerUserId ? deployment : null);
            if (!state) return null;
            return {
                projectId: project.id,
                title: project.name,
                synopsis: (project.siteMeta?.synopsis ?? "").slice(0, SYNOPSIS_MAX_CHARS),
                coverUrl: kioskItemCoverUrl(project, false, null),
                state,
                updatedAt: version.createdAt.toISOString(),
            };
        }));
        // The most recently changed first: the version the owner is working on.
        return items
            .filter((item): item is KioskInProgressItemDto => item !== null)
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    }
}
