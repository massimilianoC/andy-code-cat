import type { KioskEditorGrant, KioskRunKind } from "../entities/Kiosk";

export interface KioskEditorRepository {
    /** 409 KIOSK_EDITOR_EXISTS when this owner already granted the editor. */
    create(input: { ownerUserId: string; editorUserId: string; monthlyCreations: number; monthlyImprovements: number }): Promise<KioskEditorGrant>;
    find(ownerUserId: string, editorUserId: string): Promise<KioskEditorGrant | null>;
    listByOwner(ownerUserId: string): Promise<KioskEditorGrant[]>;
    countByOwner(ownerUserId: string): Promise<number>;
    updateLimits(ownerUserId: string, editorUserId: string, limits: { monthlyCreations: number; monthlyImprovements: number }): Promise<KioskEditorGrant | null>;
    /**
     * Takes one unit of `kind` for `month` when the grant's limit allows it, atomically: true when
     * taken, false when the limit is reached or the grant is gone.
     */
    reserve(ownerUserId: string, editorUserId: string, kind: KioskRunKind, month: string): Promise<boolean>;
    /** Gives back a unit taken by reserve() when the run could not start. */
    release(ownerUserId: string, editorUserId: string, kind: KioskRunKind, month: string): Promise<void>;
    remove(ownerUserId: string, editorUserId: string): Promise<boolean>;
    /** Account deletion: every grant the user gave (as owner) or holds (as editor). */
    deleteByUser(userId: string): Promise<number>;
}
