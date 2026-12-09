/**
 * Names of projects and kiosks by id, deleted ones included — what a cost statement needs to label
 * the rows of a project that no longer shows anywhere else (a soft delete keeps the row and its name).
 */
export interface ProjectNameEntry {
    name: string;
    deleted: boolean;
    kind: "project" | "kiosk";
}

export interface ProjectNameDirectory {
    /** Ids that resolve to nothing (removed rows, malformed ids) are absent from the answer. */
    namesByIds(ids: readonly string[]): Promise<Record<string, ProjectNameEntry>>;
}
