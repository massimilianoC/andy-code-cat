import type { KioskSettings } from "@andy-code-cat/contracts";
import type { Kiosk } from "../entities/Kiosk";

export interface CreateKioskRecord {
    ownerUserId: string;
    slug: string;
    title: string;
}

export type KioskPatch = Partial<Pick<Kiosk, "title" | "itemIds" | "guideProjectId" | "status">> & {
    /** A new address; null removes it (the kiosk is no longer reachable by link). */
    slug?: string | null;
    /** Changed settings only; the stored others are kept. */
    settings?: Partial<KioskSettings>;
};

export interface KioskRepository {
    /**
     * Claims the slug in the shared site/kiosk namespace: 409 KIOSK_SLUG_TAKEN when a kiosk or a
     * deploying/live site holds it, also when a site claimed it concurrently.
     */
    create(input: CreateKioskRecord): Promise<Kiosk>;
    findById(id: string): Promise<Kiosk | null>;
    findByIdForOwner(id: string, ownerUserId: string): Promise<Kiosk | null>;
    findBySlug(slug: string): Promise<Kiosk | null>;
    listByOwner(ownerUserId: string): Promise<Kiosk[]>;
    /**
     * The owner's default kiosk (Arcade), created on first use with the Arcade settings and no slug.
     * Concurrent first calls create one: a unique partial index on (owner, isDefault) decides.
     */
    ensureDefault(ownerUserId: string, title: string): Promise<Kiosk>;
    countByOwner(ownerUserId: string): Promise<number>;
    /** Same namespace rule as create when the slug changes. */
    update(id: string, ownerUserId: string, patch: KioskPatch): Promise<Kiosk | null>;
    /** Appends a project to the end of the shelf unless it is there already or the shelf is full. */
    appendItem(id: string, ownerUserId: string, projectId: string, maxItems: number): Promise<boolean>;
    deleteById(id: string, ownerUserId: string): Promise<boolean>;
    /** Account deletion: every kiosk of the owner. */
    deleteByOwner(ownerUserId: string): Promise<number>;
}
