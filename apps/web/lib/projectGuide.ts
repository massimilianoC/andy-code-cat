/**
 * Guide projects (docs/specs/KIOSK_MODE.md §9.1): a project may inherit brief, style and brand from
 * another live project of the same owner, one level deep. The server enforces the rules; these
 * helpers only decide what the UI offers, so the owner is not shown choices the server refuses.
 */

export interface GuideProjectLike {
    id: string;
    name?: string;
    parentProjectId?: string;
}

/** Drafts a Vibe or Sorprendimi request left behind ("Vibe draft — …"): never a guide worth offering. */
const VIBE_DRAFT_NAME = /^Vibe draft — /;

/** The projects that use `projectId` as their guide. */
export function guideChildren<T extends GuideProjectLike>(projects: readonly T[], projectId: string): T[] {
    return projects.filter((project) => project.parentProjectId === projectId);
}

/**
 * The projects that can be offered as the guide of `projectId` (or of a project not created yet):
 * not the project itself, not a project that has a guide of its own (a guide has none), and not a
 * leftover draft.
 */
export function guideCandidates<T extends GuideProjectLike>(projects: readonly T[], projectId?: string): T[] {
    return projects.filter((project) => project.id !== projectId && !project.parentProjectId
        && !VIBE_DRAFT_NAME.test(project.name ?? ""));
}

/** A stored guide id, kept only while it is still among the candidates. */
export function validGuideId(stored: string | null | undefined, candidates: readonly GuideProjectLike[]): string | null {
    return stored && candidates.some((project) => project.id === stored) ? stored : null;
}
