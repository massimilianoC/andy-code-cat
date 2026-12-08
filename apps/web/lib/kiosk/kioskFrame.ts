/**
 * The kiosk's game frame (docs/specs/KIOSK_MODE.md §3, §8): it loads the item's published page, on
 * the published sites' origin, and talks to it with the Arcade SDK messages.
 *
 * - The sandbox keeps the page's own origin only when that origin is not the app's: a page that
 *   shares the app origin (single-origin installs) must not get `allow-same-origin` together with
 *   `allow-scripts`, which would let it reach the kiosk page and remove its own sandbox.
 * - Messages are accepted only from the frame's window and the published page's origin, and the
 *   shell posts only to that origin.
 */
import { ARCADE_SHELL_SOURCE } from "@andy-code-cat/contracts";

export const KIOSK_FRAME_ALLOW = "autoplay; fullscreen; gamepad";

export function frameOrigin(frameUrl: string): string | null {
    try {
        const url = new URL(frameUrl);
        return url.protocol === "https:" || url.protocol === "http:" ? url.origin : null;
    } catch {
        return null;
    }
}

export function kioskFrameSandbox(frameUrl: string, pageOrigin: string): string {
    const origin = frameOrigin(frameUrl);
    const base = "allow-scripts allow-forms allow-pointer-lock";
    return origin && origin !== pageOrigin ? `${base} allow-same-origin` : base;
}

/**
 * The origin a message from the frame carries: the published origin, or "null" when the frame runs
 * as an opaque origin (same-origin installs, sandbox without allow-same-origin).
 */
export function expectedMessageOrigin(frameUrl: string, pageOrigin: string): string | null {
    const origin = frameOrigin(frameUrl);
    if (!origin) return null;
    return origin === pageOrigin ? "null" : origin;
}

export function acceptsFrameMessage(
    event: { source: unknown; origin: string },
    frameWindow: unknown,
    expectedOrigin: string | null,
): boolean {
    return Boolean(frameWindow) && event.source === frameWindow && expectedOrigin !== null && event.origin === expectedOrigin;
}

/** Where the shell posts: the published origin, or "*" to an opaque frame (no other value reaches it). */
export function postTarget(frameUrl: string, pageOrigin: string): string | null {
    const expected = expectedMessageOrigin(frameUrl, pageOrigin);
    if (expected === null) return null;
    return expected === "null" ? "*" : expected;
}

export function shellMessage(message: Record<string, unknown>): Record<string, unknown> {
    return { source: ARCADE_SHELL_SOURCE, ...message };
}

/** The owner's colours as CSS custom properties for the shell (accent first, then a second tone). */
export function kioskThemeVars(colors: readonly string[]): Record<string, string> {
    const valid = colors.filter((color) => /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(color));
    const vars: Record<string, string> = {};
    if (valid[0]) vars["--kiosk-accent"] = valid[0];
    if (valid[1]) vars["--kiosk-accent-2"] = valid[1];
    return vars;
}

/** Shelf navigation with arrows or a gamepad: a grid of `columns`, clamped at the edges. */
export function moveShelfFocus(focus: number, action: "up" | "down" | "left" | "right", count: number, columns: number): number {
    if (count <= 0) return 0;
    const cols = Math.max(1, columns);
    const next = action === "left" ? focus - 1 : action === "right" ? focus + 1 : action === "up" ? focus - cols : focus + cols;
    return Math.min(count - 1, Math.max(0, next));
}
