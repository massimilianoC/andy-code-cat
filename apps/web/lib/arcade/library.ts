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

/** A row of the library list: the composer first (unless creating is off), then games being written, failed runs, games. */
export type ArcadeLibraryRow<G, R> =
    | { kind: "new" }
    | { kind: "writing"; run: R }
    | { kind: "failed"; run: R }
    | { kind: "game"; game: G };

export function buildArcadeRows<G, R>(games: readonly G[], writing: readonly R[], failed: readonly R[], options: { composer?: boolean } = {}): Array<ArcadeLibraryRow<G, R>> {
    return [
        ...(options.composer === false ? [] : [{ kind: "new" as const }]),
        ...writing.map((run) => ({ kind: "writing" as const, run })),
        ...failed.map((run) => ({ kind: "failed" as const, run })),
        ...games.map((game) => ({ kind: "game" as const, game })),
    ];
}

/** The row to keep selected after the list changed: the same game or run if still there, else the nearest index. */
export function keepSelection<G extends { id: string }, R extends { id: string }>(
    before: ArcadeLibraryRow<G, R> | undefined,
    rows: ReadonlyArray<ArcadeLibraryRow<G, R>>,
    fallbackIndex: number,
): number {
    if (before) {
        const id = before.kind === "game" ? before.game.id : before.kind === "new" ? "new" : before.run.id;
        const index = rows.findIndex((row) => (row.kind === "game" ? row.game.id : row.kind === "new" ? "new" : row.run.id) === id && row.kind === before.kind);
        if (index >= 0) return index;
    }
    return Math.max(0, Math.min(rows.length - 1, fallbackIndex));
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
