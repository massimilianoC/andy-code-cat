/**
 * The Arcade library with the owner's work in progress (KIOSK_MODE.md §11, "In sviluppo"): the rows
 * the page passes as `drafts` show the same badge and state line as the Libreria card, before the
 * games, and their detail opens the workspace (A), not a game. Without `drafts` (a guest) none shows.
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import type { KioskInProgressItemDto } from "@andy-code-cat/contracts";
import type { Project } from "@/lib/api/projects";
import { ArcadeLibrary, type ArcadeLibraryProps } from "../ArcadeLibrary";

const game: Project = { id: "a".repeat(24), name: "Neon Cat", ownerUserId: "", createdAt: "2026-12-01T10:00:00.000Z" };
const draft: KioskInProgressItemDto = {
    projectId: "b".repeat(24), title: "Bozza nel kiosk", synopsis: "Ancora in prova.", coverUrl: null, state: "draft", updatedAt: "2026-12-09T10:00:00.000Z",
};

const render = (props: Partial<ArcadeLibraryProps>) => renderToString(createElement(ArcadeLibrary, {
    token: null, guest: true, features: { create: false, surprise: false, leaderboards: false, controls: false },
    games: [game], recentGames: [], best: new Map(), writing: [], failed: [], loading: false, error: null, lang: "it", creating: false,
    onPlay: () => undefined, onBoard: () => undefined, onControls: () => undefined, onCreate: async () => false, onRetry: () => undefined,
    ...props,
}));

describe("ArcadeLibrary: the owner's work in progress", () => {
    it("lists it before the games, marked, with its state, and its detail opens the workspace", () => {
        const html = render({ drafts: [draft, { ...draft, projectId: "c".repeat(24), title: "Seconda bozza", state: "update" }], onOpenDraft: () => undefined });
        expect(html).toContain('data-in-progress="draft"');
        expect(html).toContain('data-in-progress="update"');
        expect(html).toContain("kiosk.inProgressDraft");
        expect(html).toContain("kiosk.inProgressUpdate");
        expect(html).toMatch(/kiosk\.inProgress(<!-- -->)? · (<!-- -->)?2/);
        expect(html.indexOf("Bozza nel kiosk")).toBeLessThan(html.indexOf("Neon Cat"));
        expect(html.indexOf("Seconda bozza")).toBeLessThan(html.indexOf("arcade.lib.yourGames"));
        // The first row (a draft, Crea being off) is the focused one: its detail and the legend's A open the workspace.
        expect(html).toContain("Ancora in prova.");
        expect(html).toContain("card.openWorkspace");
        expect(html).not.toContain("arcade.play<");
    });

    it("shows none without drafts (a guest)", () => {
        const html = render({});
        expect(html).not.toContain("kiosk.inProgress");
        expect(html).not.toContain("data-in-progress");
        expect(html).not.toContain("card.openWorkspace");
        expect(html).toContain("Neon Cat");
    });
});
