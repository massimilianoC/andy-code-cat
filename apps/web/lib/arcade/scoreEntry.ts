/**
 * Score entry after a game over, driven by keyboard, gamepad or arcade cabinet.
 *
 * Space and the A button are also what most games use to play, so a player still hammering them
 * when the game ends must not save or skip by accident. As on arcade cabinets, only START saves
 * (Enter on the keyboard); A moves to the next letter, B to the previous one, and SELECT (Escape)
 * skips. Every input in the first moments after the screen opens is ignored, so a press meant for
 * the game is not read by the menu.
 */
import type { ArcadeAction } from "./gamepad";

/** How long the screen ignores input after it opens. */
export const SCORE_ENTRY_INPUT_GUARD_MS = 700;

export type ScoreEntryCommand = "left" | "right" | "up" | "down" | "next" | "previous" | "save" | "skip";

const COMMANDS: Record<ArcadeAction, ScoreEntryCommand | null> = {
    left: "left",
    right: "right",
    up: "up",
    down: "down",
    a: "next",
    b: "previous",
    start: "save",
    select: "skip",
    x: null,
    y: null,
};

export function scoreEntryCommand(action: ArcadeAction, openedAt: number, now: number): ScoreEntryCommand | null {
    if (now - openedAt < SCORE_ENTRY_INPUT_GUARD_MS) return null;
    return COMMANDS[action];
}

/** The game-over and leaderboard sheets that follow get the same guard before A restarts. */
export function inputGuardPassed(openedAt: number, now: number): boolean {
    return now - openedAt >= SCORE_ENTRY_INPUT_GUARD_MS;
}
