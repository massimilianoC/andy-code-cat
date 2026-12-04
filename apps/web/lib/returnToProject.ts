/**
 * Back to the project you came from (owner, 2026-12-04): the workspace remembers the open project
 * for this tab; the dashboard, once its cards are on screen, scrolls that card into view and
 * outlines it briefly. Session storage, not the URL or the history: it works the same from the
 * "Dashboard" button (a new navigation, which starts at the top) and from the browser's back.
 */
const KEY = "andy:return-project";
const HIGHLIGHT_MS = 2500;

export function rememberOpenProject(projectId: string): void {
    try { sessionStorage.setItem(KEY, projectId); } catch { /* private mode: nothing to return to */ }
}

/** The remembered project, forgotten as it is read (the next visit starts at the top again). */
export function takeReturnProject(): string | null {
    try {
        const id = sessionStorage.getItem(KEY);
        sessionStorage.removeItem(KEY);
        return id;
    } catch {
        return null;
    }
}

/** Scrolls the card of `projectId` to the middle of the screen and outlines it; false if absent. */
export function revealProjectCard(projectId: string, root: ParentNode = document): boolean {
    const card = Array.from(root.querySelectorAll<HTMLElement>("[data-project-id]")).find((el) => el.dataset.projectId === projectId);
    if (!card) return false;
    card.scrollIntoView({ block: "center" });
    card.dataset.returned = "true";
    window.setTimeout(() => { delete card.dataset.returned; }, HIGHLIGHT_MS);
    return true;
}
