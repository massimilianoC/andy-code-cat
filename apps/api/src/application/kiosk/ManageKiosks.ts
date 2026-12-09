/**
 * The owner's kiosks (docs/specs/KIOSK_MODE.md §5.1): create, address, shelf, guide, pause,
 * delete. Every id that arrives in a request is resolved against its store before it is kept
 * (AGENTS.md, Rule Zero's second corollary): shelf items and the guide must be live projects of the
 * owner. Whether an item is published is decided at read time, because publishing changes.
 */
import {
    DEFAULT_KIOSK_TITLE,
    KIOSK_MAX_PER_OWNER,
    kioskPath,
    type CreateKioskInput,
    type KioskDto,
    type UpdateKioskInput,
} from "@andy-code-cat/contracts";
import type { Kiosk } from "../../domain/entities/Kiosk";
import type { KioskRepository } from "../../domain/repositories/KioskRepository";
import type { ProjectRepository } from "../../domain/repositories/ProjectRepository";
import type { ManageProject } from "../use-cases/ManageProject";
import { HttpError } from "../../presentation/http/errors/httpError";

export function toKioskDto(kiosk: Kiosk): KioskDto {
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
        path: kiosk.slug ? kioskPath(kiosk.slug) : null,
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
}

export class ManageKiosks {
    constructor(private readonly deps: ManageKiosksDependencies) { }

    /** Every kiosk of the owner, Arcade (the default, created on first use) first. */
    async list(ownerUserId: string): Promise<KioskDto[]> {
        await this.deps.kiosks.ensureDefault(ownerUserId, DEFAULT_KIOSK_TITLE);
        const kiosks = await this.deps.kiosks.listByOwner(ownerUserId);
        return [...kiosks.filter((kiosk) => kiosk.isDefault), ...kiosks.filter((kiosk) => !kiosk.isDefault)].map(toKioskDto);
    }

    /** The owner's Arcade (KIOSK_MODE.md §12.8), created with the Arcade settings on first use. */
    async getDefault(ownerUserId: string): Promise<KioskDto> {
        return toKioskDto(await this.deps.kiosks.ensureDefault(ownerUserId, DEFAULT_KIOSK_TITLE));
    }

    async get(kioskId: string, ownerUserId: string): Promise<KioskDto> {
        const kiosk = await this.deps.kiosks.findByIdForOwner(kioskId, ownerUserId);
        if (!kiosk) throw kioskNotFound();
        return toKioskDto(kiosk);
    }

    async create(ownerUserId: string, input: CreateKioskInput): Promise<KioskDto> {
        if (await this.deps.kiosks.countByOwner(ownerUserId) >= KIOSK_MAX_PER_OWNER) {
            throw new HttpError(`At most ${KIOSK_MAX_PER_OWNER} kiosks per account`, { statusCode: 409, code: "KIOSK_LIMIT_REACHED", details: { max: KIOSK_MAX_PER_OWNER } });
        }
        return toKioskDto(await this.deps.kiosks.create({ ownerUserId, slug: input.slug, title: input.title }));
    }

    async update(kioskId: string, ownerUserId: string, input: UpdateKioskInput): Promise<KioskDto> {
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
            // The G2 rule: a live project of the owner without a guide of its own (GUIDE_* codes).
            await this.deps.guides.assertGuide(input.guideProjectId, ownerUserId);
        }
        const updated = await this.deps.kiosks.update(kioskId, ownerUserId, {
            ...(input.title !== undefined ? { title: input.title } : {}),
            ...(input.slug !== undefined ? { slug: input.slug } : {}),
            ...(input.itemIds !== undefined ? { itemIds: input.itemIds } : {}),
            ...(input.guideProjectId !== undefined ? { guideProjectId: input.guideProjectId } : {}),
            ...(input.status !== undefined ? { status: input.status } : {}),
            ...(input.settings !== undefined ? { settings: input.settings } : {}),
        });
        if (!updated) throw kioskNotFound();
        return toKioskDto(updated);
    }

    async remove(kioskId: string, ownerUserId: string): Promise<void> {
        const kiosk = await this.deps.kiosks.findByIdForOwner(kioskId, ownerUserId);
        if (!kiosk) throw kioskNotFound();
        if (kiosk.isDefault) {
            throw new HttpError("Arcade is the account's default kiosk and cannot be deleted", { statusCode: 409, code: "KIOSK_DEFAULT_UNDELETABLE" });
        }
        // Items are the owner's projects and stay; only the shelf goes (§3 "Delete").
        if (!(await this.deps.kiosks.deleteById(kioskId, ownerUserId))) throw kioskNotFound();
    }
}
