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

    // ── Approval (owner side) ──
    /**
     * Moves a guest creation from the approval queue to the end of the shelf, in one atomic write:
     * only while it is queued and the shelf has room (`maxItems`).
     */
    approvePending(id: string, ownerUserId: string, projectId: string, maxItems: number): Promise<KioskApprovalOutcome>;
    /** Takes a guest creation off the approval queue; the project stays among the owner's projects. */
    rejectPending(id: string, ownerUserId: string, projectId: string): Promise<boolean>;

    // ── Guest creation ────────────────────────────────────────────────────────────────────────
    // KIOSK_MODE.md §12.6 K4: what anonymous guests create at the owner's expense, within the caps.

    /**
     * Takes one guest creation of `month` (UTC "YYYY-MM") when fewer than `limit` were taken in it:
     * atomic, so two concurrent starts cannot both take the last one. Another month reads as zero.
     */
    reserveGuestCreation(kioskId: string, month: string, limit: number): Promise<boolean>;
    /** Gives back one creation of `month` (the start was refused after the reservation). */
    releaseGuestCreation(kioskId: string, month: string): Promise<void>;
    /** A guest's item waiting for the owner's approval (publish mode "approve"): never on the shelf. */
    appendPendingItem(id: string, ownerUserId: string, projectId: string, maxItems: number): Promise<boolean>;
    /** Remembers the draft project of a guest's proposal until `expiresAt`; no run takes it → removed. */
    addGuestDraft(kioskId: string, projectId: string, expiresAt: Date): Promise<void>;
    /** Takes a live draft for a run or a new proposal, once: false when it is not there or expired. */
    takeGuestDraft(kioskId: string, projectId: string, now: Date): Promise<boolean>;
    /** Takes every draft expired at `now` (each taken once, also under concurrent sweeps), for removal. */
    takeExpiredGuestDrafts(kioskId: string, now: Date): Promise<string[]>;
}

/** What an approval did: moved, or why not (the kiosk itself is checked by the caller). */
export type KioskApprovalOutcome = "approved" | "notPending" | "shelfFull";
