import type { KioskSettings, KioskSkin, KioskStatus } from "@andy-code-cat/contracts";

/**
 * A kiosk (docs/specs/KIOSK_MODE.md §5): a shelf of the owner's published projects at `/k/{slug}`.
 * Items belong to the owner; the shelf only names them. Guests see an item while its project has a
 * live deployment, so publishing stays the one way something becomes public (§10.1).
 *
 * Stored as a project of kind "kiosk" (§12.4): `id` is that project's id, `title` its name and
 * `guideProjectId` its `parentProjectId`.
 */
export interface Kiosk {
    id: string;
    ownerUserId: string;
    /** Shares the published-site slug namespace (§10.3): never the slug of a live site. Null until
     *  the owner gives the kiosk an address (Arcade starts without one, §12.8). */
    slug: string | null;
    /** The account's default kiosk, Arcade (§12.4): at most one per owner. */
    isDefault: boolean;
    /** View, functions, access, caps, button text and generator (§12); defaults filled on read. */
    settings: KioskSettings;
    title: string;
    /** Project ids, in shelf order. */
    itemIds: string[];
    /** Guest creations waiting for the owner's approval; guests never see them. */
    pendingItemIds: string[];
    /**
     * Guest creations the owner rejected, newest last, at most KIOSK_MAX_REJECTED_ITEMS: what a
     * guest's run reads as "rejected" (an approved item later taken off the shelf is not here).
     */
    rejectedItemIds: string[];
    /** The guide project items created here inherit from (§9.1); null for none. */
    guideProjectId: string | null;
    /** The kiosk's cover, an image of its media (the project's `coverAssetId`, §12.4); absent for none. */
    coverAssetId?: string;
    /** Guest creations (and proposals) taken in `month` (UTC "YYYY-MM"); absent before the first one. */
    guestUsage?: { month: string; creations: number; proposals?: number };
    status: KioskStatus;
    skin: KioskSkin;
    brand: "owner";
    createdAt: Date;
    updatedAt: Date;
}

/**
 * How many rejected guest creations a kiosk remembers (the oldest goes first). A run ticket lives a
 * day, so this only has to cover the rejections a guest may still ask about.
 */
export const KIOSK_MAX_REJECTED_ITEMS = 100;

/**
 * An editor of one owner (§2, §10.2): may create and improve items in every kiosk of that owner,
 * within monthly counts. Usage is reserved atomically before a run starts, so two concurrent
 * requests cannot both take the last unit.
 */
export interface KioskEditorGrant {
    ownerUserId: string;
    editorUserId: string;
    monthlyCreations: number;
    monthlyImprovements: number;
    /** Usage of `month` (Europe/Rome since C2, "YYYY-MM"); another month reads as zero. */
    usage: { month: string; creations: number; improvements: number };
    createdAt: Date;
    updatedAt: Date;
}

export type KioskRunKind = "creations" | "improvements";

const ROME_MONTH = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit" });

/**
 * "YYYY-MM" of an instant in Europe/Rome, the one calendar of money (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md
 * §1): the window of a kiosk's monthly counts and caps. Until C2 (2026-12-11) it was the UTC month (R1).
 */
export function kioskUsageMonth(at: Date): string {
    const parts = Object.fromEntries(ROME_MONTH.formatToParts(at).map((part) => [part.type, part.value]));
    return `${parts.year}-${parts.month}`;
}

/** The usage of `month`: a grant last used in another month has used nothing in this one. */
export function kioskUsageOf(grant: KioskEditorGrant, month: string): { creations: number; improvements: number } {
    return grant.usage.month === month
        ? { creations: grant.usage.creations, improvements: grant.usage.improvements }
        : { creations: 0, improvements: 0 };
}
