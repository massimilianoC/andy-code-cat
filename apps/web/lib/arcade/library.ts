/**
 * The Arcade library (docs/specs/ARCADE_LIBRARY_REVIEW.md): order of the games and the rows of the
 * list. Pure, so the shell's behaviour is tested without a browser.
 */
import { orderShelf } from "./shelf";

export const ARCADE_SORTS = ["recent", "new", "az", "record"] as const;
export type ArcadeSort = (typeof ARCADE_SORTS)[number];

const SORT_KEY = "andy-arcade:sort:v1";

export function nextArcadeSort(sort: ArcadeSort): ArcadeSort {
    return ARCADE_SORTS[(ARCADE_SORTS.indexOf(sort) + 1) % ARCADE_SORTS.length]!;
}

export function loadArcadeSort(): ArcadeSort {
    try {
        const raw = window.localStorage.getItem(SORT_KEY);
        return (ARCADE_SORTS as readonly string[]).includes(raw ?? "") ? raw as ArcadeSort : "recent";
    } catch {
        return "recent";
    }
}

export function saveArcadeSort(sort: ArcadeSort): void {
    try { window.localStorage.setItem(SORT_KEY, sort); } catch { /* per session only */ }
}

/**
 * The games in the chosen order:
 * - recent: played on this device first (most recent first), then newest — today's shelf order;
 * - new: newest first;
 * - az: by name, in the UI language;
 * - record: highest best score first, games without a score last (newest first among them).
 */
export function sortArcadeGames<T extends { id: string; name: string; createdAt: string }>(
    games: readonly T[],
    sort: ArcadeSort,
    context: { recent: readonly string[]; best: ReadonlyMap<string, { best: { score: number } }>; locale: string },
): T[] {
    if (sort === "recent") return orderShelf(games, context.recent);
    const newest = (a: T, b: T) => b.createdAt.localeCompare(a.createdAt);
    if (sort === "new") return [...games].sort(newest);
    if (sort === "az") return [...games].sort((a, b) => a.name.localeCompare(b.name, context.locale, { sensitivity: "base" }) || newest(a, b));
    return [...games].sort((a, b) => {
        const sa = context.best.get(a.id)?.best.score;
        const sb = context.best.get(b.id)?.best.score;
        if (sa === undefined && sb === undefined) return newest(a, b);
        if (sa === undefined) return 1;
        if (sb === undefined) return -1;
        return sb - sa || newest(a, b);
    });
}

/**
 * The games on the shelf: a project the run is still writing is a "being written" row, not a game —
 * the run gives it the game preset at its first step, long before a version exists. A game is on the
 * shelf once it has an active version and no first generation in flight. A game being improved (a
 * workspace turn) keeps its version and stays on the shelf.
 */
export function shelfGames<P extends { id: string; activeSnapshotId?: string }>(
    projects: readonly P[],
    firstGenerationsInFlight: readonly { projectId: string }[],
): P[] {
    const writing = new Set(firstGenerationsInFlight.map((run) => run.projectId));
    return projects.filter((project) => Boolean(project.activeSnapshotId) && !writing.has(project.id));
}

/**
 * A row of the library list: the composer first (unless creating is off), then games being written,
 * failed runs, the owner's work in progress ("In sviluppo", a kiosk's owner only), games.
 */
export type ArcadeLibraryRow<G, R, D = never> =
    | { kind: "new" }
    | { kind: "writing"; run: R }
    | { kind: "failed"; run: R }
    | { kind: "draft"; draft: D }
    | { kind: "game"; game: G };

export function buildArcadeRows<G, R, D = never>(
    games: readonly G[],
    writing: readonly R[],
    failed: readonly R[],
    options: { composer?: boolean; drafts?: readonly D[] } = {},
): Array<ArcadeLibraryRow<G, R, D>> {
    return [
        ...(options.composer === false ? [] : [{ kind: "new" as const }]),
        ...writing.map((run) => ({ kind: "writing" as const, run })),
        ...failed.map((run) => ({ kind: "failed" as const, run })),
        ...(options.drafts ?? []).map((draft) => ({ kind: "draft" as const, draft })),
        ...games.map((game) => ({ kind: "game" as const, game })),
    ];
}

function rowKey<G extends { id: string }, R extends { id: string }, D extends { projectId: string }>(row: ArcadeLibraryRow<G, R, D>): string {
    switch (row.kind) {
        case "new": return "new";
        case "game": return `game:${row.game.id}`;
        case "draft": return `draft:${row.draft.projectId}`;
        default: return `${row.kind}:${row.run.id}`;
    }
}

/** The row to keep selected after the list changed: the same game, run or draft if still there, else the nearest index. */
export function keepSelection<G extends { id: string }, R extends { id: string }, D extends { projectId: string } = never>(
    before: ArcadeLibraryRow<G, R, D> | undefined,
    rows: ReadonlyArray<ArcadeLibraryRow<G, R, D>>,
    fallbackIndex: number,
): number {
    if (before) {
        const key = rowKey(before);
        const index = rows.findIndex((row) => rowKey(row) === key);
        if (index >= 0) return index;
    }
    return Math.max(0, Math.min(rows.length - 1, fallbackIndex));
}

/**
 * What A, START or Enter (and a click on the focused row) does on a row: open the composer, play the
 * game, retry the failed run, or open the workspace of a work in progress (never a game). Nothing on a
 * game being written.
 */
export type ArcadeRowIntent = "compose" | "play" | "retry" | "openDraft" | null;

export function arcadeRowIntent(row: { kind: ArcadeLibraryRow<unknown, unknown, unknown>["kind"] } | undefined): ArcadeRowIntent {
    switch (row?.kind) {
        case "new": return "compose";
        case "game": return "play";
        case "failed": return "retry";
        case "draft": return "openDraft";
        default: return null;
    }
}

/** Symbols on the composer's reels, by recipe option id. Unknown ids show a neutral mark. */
export const ARCADE_OPTION_ICONS: Readonly<Record<string, string>> = {
    platformer: "🏃", shmup: "🚀", maze: "🌀", blocks: "🧩", runner: "👟", breakout: "🧱", racer: "🏁", arena: "⚔️",
    snake: "🐍", flapper: "🪽", survivor: "🛡️", towers: "🗼", minigolf: "⛳",
    "pixel-8bit": "👾", "pixel-16bit": "🕹️", "neon-vector": "💠", handheld: "🟩", "lowpoly-3d": "🔺", "crt-arcade": "📺", "paper-cut": "✂️", "pastel-cozy": "🍬",
    "neon-city": "🌃", "space-station": "🛰️", "haunted-castle": "🏰", underwater: "🌊", "jungle-temple": "🌴", "candy-land": "🍭", "clockwork-city": "⚙️", "cloud-kingdom": "☁️",
    "cat-astronaut": "🐱", "robot-chef": "🤖", "tiny-dragon": "🐉", "skater-ghost": "👻", "snail-knight": "🐌", "paper-plane": "✈️", mushroom: "🍄",
    none: "—", "gravity-flip": "🙃", "time-still": "⏳", "one-button": "1️⃣", shrinking: "🔻", "daily-seed": "📅", fog: "🌫️", "rising-lava": "🌋", mutators: "🎲",
};

export function arcadeOptionIcon(id: string): string {
    return ARCADE_OPTION_ICONS[id] ?? "•";
}
