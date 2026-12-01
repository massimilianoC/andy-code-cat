import type { ArcadeStateEntry, ArcadeStateProjectScope, ArcadeStateScope } from "../entities/ArcadeState";

export type ArcadeStateWriteOutcome =
    | { outcome: "written"; entry: ArcadeStateEntry }
    | { outcome: "stale" }
    | { outcome: "key_limit" };

export interface ArcadeStateRepository {
    /** The player's keys, without values. */
    listKeys(scope: ArcadeStateScope): Promise<ArcadeStateEntry[]>;
    get(scope: ArcadeStateScope, key: string): Promise<ArcadeStateEntry | null>;
    /**
     * revision 0 creates the key (stale if it exists; key_limit at `maxKeys`); any other revision
     * updates it only if it still has that revision (stale otherwise). A write increments it.
     */
    put(scope: ArcadeStateScope, key: string, write: { valueJson: string; sizeBytes: number; revision: number; maxKeys: number }): Promise<ArcadeStateWriteOutcome>;
    /** Removes the key only if it still has `revision`. */
    remove(scope: ArcadeStateScope, key: string, revision: number): Promise<"removed" | "stale" | "missing">;

    // ── Owner data panel and deletion: every player of the project ───────────────────────────────
    /** One group per key: how many players hold it, and the latest write. */
    keys(scope: ArcadeStateProjectScope): Promise<Array<{ key: string; entries: number; lastWriteAt: Date }>>;
    /** Newest first; `subjectContains` matches the player key as plain text; range on updatedAt. */
    listNewest(scope: ArcadeStateProjectScope, query: { key?: string; subjectContains?: string; from?: Date; to?: Date; skip: number; limit: number }): Promise<{ items: ArcadeStateEntry[]; total: number }>;
    deleteInProject(scope: ArcadeStateProjectScope, id: string): Promise<boolean>;
    clear(scope: ArcadeStateProjectScope, key?: string): Promise<number>;
}
