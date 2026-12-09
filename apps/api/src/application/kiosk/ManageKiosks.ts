/**
 * The owner's kiosks (docs/specs/KIOSK_MODE.md §5.1): create, address, shelf, guide, pause,
 * delete. Every id that arrives in a request is resolved against its store before it is kept
 * (AGENTS.md, Rule Zero's second corollary): shelf items and the guide must be live projects of the
 * owner. Whether an item is published is decided at read time, because publishing changes.
 */
import {
    DEFAULT_KIOSK_TITLE,
    KIOSK_MAX_ITEMS,
    KIOSK_MAX_PER_OWNER,
    kioskPath,
    type CreateKioskInput,
    type KioskDto,
    type KioskOwnerUpdateInput,
} from "@andy-code-cat/contracts";
import type { Kiosk } from "../../domain/entities/Kiosk";
import type { Project } from "../../domain/entities/Project";
import type { KioskRepository } from "../../domain/repositories/KioskRepository";
import type { ProjectRepository } from "../../domain/repositories/ProjectRepository";
import type { ManageProject } from "../use-cases/ManageProject";
import { HttpError } from "../../presentation/http/errors/httpError";

/** `publicUrl`: the third-level address when the installation offers one (KIOSK_MODE.md §6 step B). */
export function toKioskDto(kiosk: Kiosk, publicUrl: string | null = null): KioskDto {
    return {
        id: kiosk.id,
        slug: kiosk.slug,
        isDefault: kiosk.isDefault,
        settings: kiosk.settings,
        title: kiosk.title,
        status: kiosk.status,
        skin: kiosk.skin,
        brand: kiosk.brand,
        itemIds: [...kiosk.itemIds],
        pendingItemIds: [...kiosk.pendingItemIds],
        guideProjectId: kiosk.guideProjectId,
        ...(kiosk.coverAssetId ? { coverAssetId: kiosk.coverAssetId } : {}),
        path: kiosk.slug ? kioskPath(kiosk.slug) : null,
        publicUrl: kiosk.slug ? publicUrl : null,
        createdAt: kiosk.createdAt.toISOString(),
        updatedAt: kiosk.updatedAt.toISOString(),
    };
}

export function kioskNotFound(): HttpError {
    return new HttpError("Kiosk not found", { statusCode: 404, code: "KIOSK_NOT_FOUND" });
}

export interface ManageKiosksDependencies {
    kiosks: KioskRepository;
    projects: Pick<ProjectRepository, "findByIdForUser">;
    guides: Pick<ManageProject, "assertGuide">;
    /**
     * Publishes the project's active version, as the dashboard's publish does (auto slug): the
     * approval of a guest creation. Throws the publish's own refusal.
     */
    publishActiveVersion: (ownerUserId: string, project: Project) => Promise<void>;
    /** Removes every guest draft of the kiosk (paused, address taken away, deleted). Never throws. */
    sweepGuestDrafts: (kiosk: Pick<Kiosk, "id" | "ownerUserId">) => Promise<unknown>;
    /** The third-level address of a slug (resolveKioskPublicUrl), null when none; absent = none. */
    publicUrlOf?: (slug: string) => Promise<string | null>;
}

export class ManageKiosks {
    constructor(private readonly deps: ManageKiosksDependencies) { }

    private async dto(kiosk: Kiosk): Promise<KioskDto> {
        const publicUrl = kiosk.slug && this.deps.publicUrlOf ? await this.deps.publicUrlOf(kiosk.slug).catch(() => null) : null;
        return toKioskDto(kiosk, publicUrl);
    }

    /** Every kiosk of the owner, Arcade (the default, created on first use) first. */
    async list(ownerUserId: string): Promise<KioskDto[]> {
        await this.deps.kiosks.ensureDefault(ownerUserId, DEFAULT_KIOSK_TITLE);
        const kiosks = await this.deps.kiosks.listByOwner(ownerUserId);
        return Promise.all([...kiosks.filter((kiosk) => kiosk.isDefault), ...kiosks.filter((kiosk) => !kiosk.isDefault)].map((kiosk) => this.dto(kiosk)));
    }

    /** The owner's Arcade (KIOSK_MODE.md §12.8), created with the Arcade settings on first use. */
    async getDefault(ownerUserId: string): Promise<KioskDto> {
        return this.dto(await this.deps.kiosks.ensureDefault(ownerUserId, DEFAULT_KIOSK_TITLE));
    }

    async get(kioskId: string, ownerUserId: string): Promise<KioskDto> {
        const kiosk = await this.deps.kiosks.findByIdForOwner(kioskId, ownerUserId);
        if (!kiosk) throw kioskNotFound();
        return this.dto(kiosk);
    }

    async create(ownerUserId: string, input: CreateKioskInput): Promise<KioskDto> {
        if (await this.deps.kiosks.countByOwner(ownerUserId) >= KIOSK_MAX_PER_OWNER) {
            throw new HttpError(`At most ${KIOSK_MAX_PER_OWNER} kiosks per account`, { statusCode: 409, code: "KIOSK_LIMIT_REACHED", details: { max: KIOSK_MAX_PER_OWNER } });
        }
        return this.dto(await this.deps.kiosks.create({ ownerUserId, slug: input.slug, title: input.title }));
    }

    async update(kioskId: string, ownerUserId: string, input: KioskOwnerUpdateInput): Promise<KioskDto> {
        const current = await this.deps.kiosks.findByIdForOwner(kioskId, ownerUserId);
        if (!current) throw kioskNotFound();
        if (input.itemIds) {
            for (const projectId of input.itemIds) {
                // Only the owner's live projects: a stranger's id, a deleted project, a guess → refused.
                if (!(await this.deps.projects.findByIdForUser(projectId, ownerUserId))) {
                    throw new HttpError("A shelf item is not one of your projects", { statusCode: 400, code: "KIOSK_ITEM_INVALID", details: { projectId } });
                }
            }
        }
        if (input.guideProjectId) {
            // The G2 rule: a live project of the owner without a guide of its own (GUIDE_* codes);
            // never a kiosk (the kiosk is itself the guide of what is created in it, §11).
            await this.deps.guides.assertGuide(input.guideProjectId, ownerUserId, { kiosk: "refused" });
        }
        const updated = await this.deps.kiosks.update(kioskId, ownerUserId, {
            ...(input.title !== undefined ? { title: input.title } : {}),
            ...(input.slug !== undefined ? { slug: input.slug } : {}),
            ...(input.itemIds !== undefined ? { itemIds: input.itemIds } : {}),
            ...(input.itemIds !== undefined && input.itemIdsBase !== undefined ? { itemIdsBase: input.itemIdsBase } : {}),
            ...(input.guideProjectId !== undefined ? { guideProjectId: input.guideProjectId } : {}),
            ...(input.status !== undefined ? { status: input.status } : {}),
            ...(input.settings !== undefined ? { settings: input.settings } : {}),
        });
        if (!updated) {
            // The shelf the Hub edited is no longer the stored one (a guest's item was appended, or
            // another tab saved): nothing was written; the Hub reloads and shows the fresh shelf.
            if (input.itemIdsBase && await this.deps.kiosks.findByIdForOwner(kioskId, ownerUserId)) {
                throw new HttpError("The shelf changed meanwhile: reload it, then edit", { statusCode: 409, code: "KIOSK_SHELF_CHANGED" });
            }
            throw kioskNotFound();
        }
        // Guests can no longer reach the kiosk: their proposals' drafts go now, not at expiry.
        if ((input.status === "paused" && current.status !== "paused") || (input.slug === null && current.slug)) {
            await this.deps.sweepGuestDrafts(updated);
        }
        return this.dto(updated);
    }

    async remove(kioskId: string, ownerUserId: string): Promise<void> {
        const kiosk = await this.deps.kiosks.findByIdForOwner(kioskId, ownerUserId);
        if (!kiosk) throw kioskNotFound();
        if (kiosk.isDefault) {
            throw new HttpError("Arcade is the account's default kiosk and cannot be deleted", { statusCode: 409, code: "KIOSK_DEFAULT_UNDELETABLE" });
        }
        // The guests' drafts first (the kiosk tracks them), through the guarded discard.
        await this.deps.sweepGuestDrafts(kiosk);
        // Items are the owner's projects and stay; only the shelf goes (§3 "Delete").
        if (!(await this.deps.kiosks.deleteById(kioskId, ownerUserId))) throw kioskNotFound();
    }

    // ── Approval queue (KIOSK_MODE.md §12.8, publish mode "La approvo io") ─────────────────────

    /**
     * A guest creation is approved: its active version is published (the dashboard's publish, auto
     * slug) and only then it leaves the queue — for the end of a hand-picked shelf, or just off the
     * queue on an automatic shelf (which lists every published game). The project is resolved against
     * the owner's live projects first: a deleted one is refused. A refused publish leaves it queued
     * and answers the reason.
     */
    async approvePending(kioskId: string, ownerUserId: string, projectId: string): Promise<KioskDto> {
        const kiosk = await this.deps.kiosks.findByIdForOwner(kioskId, ownerUserId);
        if (!kiosk) throw kioskNotFound();
        if (!kiosk.pendingItemIds.includes(projectId)) throw pendingNotFound(projectId);
        const project = await this.deps.projects.findByIdForUser(projectId, ownerUserId);
        if (!project) {
            throw new HttpError("The creation is no longer one of your projects", { statusCode: 400, code: "KIOSK_ITEM_INVALID", details: { projectId } });
        }
        const shelve = kiosk.settings.shelfSource === "manual";
        // Checked before publishing too, so a full shelf publishes nothing (the write re-checks it).
        if (shelve && !kiosk.itemIds.includes(projectId) && kiosk.itemIds.length >= KIOSK_MAX_ITEMS) throw shelfFull();
        try {
            await this.deps.publishActiveVersion(ownerUserId, project);
        } catch (error) {
            const { code, statusCode, message } = error as { code?: unknown; statusCode?: unknown; message?: unknown };
            const reason = typeof code === "string" ? code : "PUBLISH_FAILED";
            console.warn("[kiosk] approval publish refused", { kioskId, projectId, reason, status: typeof statusCode === "number" ? statusCode : null });
            throw new HttpError("The creation could not be published: it stays waiting for approval", {
                statusCode: 409,
                code: "KIOSK_APPROVAL_PUBLISH_FAILED",
                details: { projectId, reason, ...(typeof message === "string" ? { message: message.slice(0, 200) } : {}) },
            });
        }
        const outcome = await this.deps.kiosks.approvePending(kioskId, ownerUserId, projectId, KIOSK_MAX_ITEMS, shelve);
        if (outcome === "notPending") throw pendingNotFound(projectId);
        if (outcome === "shelfFull") throw shelfFull();
        return this.get(kioskId, ownerUserId);
    }

    /** A guest creation leaves the queue; the project stays among the owner's projects. */
    async rejectPending(kioskId: string, ownerUserId: string, projectId: string): Promise<KioskDto> {
        if (!(await this.deps.kiosks.findByIdForOwner(kioskId, ownerUserId))) throw kioskNotFound();
        if (!(await this.deps.kiosks.rejectPending(kioskId, ownerUserId, projectId))) throw pendingNotFound(projectId);
        return this.get(kioskId, ownerUserId);
    }
}

function shelfFull(): HttpError {
    return new HttpError(`The shelf holds at most ${KIOSK_MAX_ITEMS} items`, { statusCode: 409, code: "KIOSK_SHELF_FULL", details: { max: KIOSK_MAX_ITEMS } });
}

function pendingNotFound(projectId: string): HttpError {
    return new HttpError("Not waiting for approval in this kiosk", { statusCode: 404, code: "KIOSK_PENDING_NOT_FOUND", details: { projectId } });
}
