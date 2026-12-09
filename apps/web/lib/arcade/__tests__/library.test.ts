import { describe, expect, it } from "vitest";
import { ARCADE_WHEELS, type ArcadeOption } from "../arcadeRecipe";
import { ARCADE_OPTION_ICONS, ARCADE_SORTS, arcadeRowIntent, buildArcadeRows, keepSelection, nextArcadeSort, shelfGames, sortArcadeGames, type ArcadeSort } from "../library";

const game = (id: string, name: string, createdAt: string) => ({ id, name, createdAt });
const A = game("a", "Zebra Run", "2026-12-01T10:00:00Z");
const B = game("b", "alpaca jump", "2026-12-05T10:00:00Z");
const C = game("c", "Miagolo", "2026-12-03T10:00:00Z");
const best = new Map([["a", { best: { score: 50 } }], ["c", { best: { score: 900 } }]]);

describe("arcade library: order of the games", () => {
    it("recent: played on this device first, then newest (today's shelf order)", () => {
        expect(sortArcadeGames([A, B, C], "recent", { recent: ["a"], best, locale: "it" }).map((g) => g.id)).toEqual(["a", "b", "c"]);
    });
    it("new, A–Z (case-insensitive) and record (games without a score last)", () => {
        const ctx = { recent: [], best, locale: "it" };
        expect(sortArcadeGames([A, B, C], "new", ctx).map((g) => g.id)).toEqual(["b", "c", "a"]);
        expect(sortArcadeGames([A, B, C], "az", ctx).map((g) => g.id)).toEqual(["b", "c", "a"]);
        expect(sortArcadeGames([A, B, C], "record", ctx).map((g) => g.id)).toEqual(["c", "a", "b"]);
    });
    it("X cycles through every order and back", () => {
        let sort: ArcadeSort = ARCADE_SORTS[0];
        const seen: ArcadeSort[] = [sort];
        for (let i = 0; i < ARCADE_SORTS.length; i++) { sort = nextArcadeSort(sort); seen.push(sort); }
        expect(seen).toEqual([...ARCADE_SORTS, ARCADE_SORTS[0]]);
    });
});

describe("arcade library: rows", () => {
    it("composer first, then games being written, failed runs, games", () => {
        const rows = buildArcadeRows([A], [{ id: "r1" }], [{ id: "r2" }]);
        expect(rows.map((row) => row.kind)).toEqual(["new", "writing", "failed", "game"]);
    });
    it("has no composer row where creating is off (a kiosk without Crea)", () => {
        expect(buildArcadeRows([A], [], [], { composer: false }).map((row) => row.kind)).toEqual(["game"]);
    });
    it("keeps the same game selected when the list changes, else the nearest row", () => {
        const before = buildArcadeRows([A, B], [], []);
        const after = buildArcadeRows([A, B], [{ id: "r1" }], []);
        expect(keepSelection(before[2], after, 2)).toBe(3);
        expect(keepSelection(before[0], after, 0)).toBe(0);
        expect(keepSelection({ kind: "game", game: C }, after, 9)).toBe(after.length - 1);
        expect(keepSelection(undefined, after, -3)).toBe(0);
    });
    it("lists the owner's work in progress after the runs and before the games (none when not given)", () => {
        const drafts = [{ projectId: "d1" }, { projectId: "d2" }];
        const rows = buildArcadeRows([A], [{ id: "r1" }], [{ id: "r2" }], { drafts });
        expect(rows.map((row) => row.kind)).toEqual(["new", "writing", "failed", "draft", "draft", "game"]);
        expect(buildArcadeRows([A], [], [], { composer: false, drafts }).map((row) => row.kind)).toEqual(["draft", "draft", "game"]);
        expect(buildArcadeRows([A], [], [], { drafts: [] }).map((row) => row.kind)).toEqual(["new", "game"]);
    });
    it("keeps the same work in progress selected when the list changes", () => {
        const before = buildArcadeRows([A], [], [], { drafts: [{ projectId: "d1" }, { projectId: "d2" }] });
        const after = buildArcadeRows([A, B], [{ id: "r1" }], [], { drafts: [{ projectId: "d0" }, { projectId: "d2" }] });
        expect(keepSelection(before[2], after, 2)).toBe(3); // d2: new, r1, d0, d2
        expect(keepSelection(before[1], after, 1)).toBe(1); // d1 gone: the nearest row
        // A draft and a game of the same project are different rows.
        const same = buildArcadeRows([game("x", "X", "2026-12-01T10:00:00Z")], [], [], { drafts: [{ projectId: "x" }] });
        expect(keepSelection({ kind: "game", game: game("x", "X", "") }, same, 0)).toBe(2);
    });
    it("A, START and Enter: compose, play, retry, or open a work in progress — never a game for a draft", () => {
        const rows = buildArcadeRows([A], [{ id: "r1" }], [{ id: "r2" }], { drafts: [{ projectId: "d1" }] });
        expect(rows.map((row) => arcadeRowIntent(row))).toEqual(["compose", null, "retry", "openDraft", "play"]);
        expect(arcadeRowIntent(undefined)).toBeNull();
    });
    it("every option of every reel has its own symbol", () => {
        const missing = ARCADE_WHEELS.flatMap((wheel) => (wheel.options as readonly ArcadeOption[]).map((option) => option.id)).filter((id) => !ARCADE_OPTION_ICONS[id]);
        expect(missing).toEqual([]);
    });
});

describe("shelfGames", () => {
    it("keeps games with a version, leaves out one still being written and one without a version", () => {
        const projects = [
            { id: "ready", activeSnapshotId: "s1" },
            { id: "writing" }, // preset set by the run's first step, no version yet
            { id: "writing-again", activeSnapshotId: "s0" }, // a version exists, but a first generation is in flight
            { id: "failed" }, // failed run: shown as a failed row, not as a game
        ];
        expect(shelfGames(projects, [{ projectId: "writing" }, { projectId: "writing-again" }]).map((p) => p.id)).toEqual(["ready"]);
    });
});
