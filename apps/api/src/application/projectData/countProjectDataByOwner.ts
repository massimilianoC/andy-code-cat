/** A store of project data that can count its records per project for one owner. */
export interface ProjectDataCountSource {
    countByProjectForOwner(ownerUserId: string): Promise<Record<string, number>>;
}

/**
 * Collected records of every project of the owner, summed over the data stores (form submissions,
 * leaderboard scores, Arcade saves, records). One aggregate per store, not one query per project:
 * the library shows a data badge on each card (docs/specs/PROJECT_HUB_SPEC.md §4).
 */
export async function countProjectDataByOwner(sources: readonly ProjectDataCountSource[], ownerUserId: string): Promise<Record<string, number>> {
    const totals: Record<string, number> = {};
    const maps = await Promise.all(sources.map((source) => source.countByProjectForOwner(ownerUserId)));
    for (const map of maps) {
        for (const [projectId, count] of Object.entries(map)) totals[projectId] = (totals[projectId] ?? 0) + count;
    }
    return totals;
}
