/**
 * How a game fills the screen in the Arcade players (/arcade and the kiosk player /k/{slug}):
 *
 * - the rotate hint: a game that declared `orientation: "landscape" | "portrait"` in
 *   `AndyArcade.configure()` is covered by a "turn your phone" overlay, and paused, while a phone or
 *   tablet is held the other way. Never for `any`, never on a desktop or laptop screen;
 * - the fit mode: a canvas sized by `AndyArcade.fit()` is letterboxed (`fit`, aspect kept) or
 *   stretched over the whole frame (`expand`). The player's choice is kept per device.
 *
 * Pure decisions first (tested in __tests__/viewport.test.ts), then the hooks the two players share.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { isArcadeFitMode, type ArcadeFitMode, type ArcadeOrientation } from "@andy-code-cat/contracts";

export type DeviceOrientation = "portrait" | "landscape";

/** The longest short side of a screen that is held in the hand (a 12.9" tablet is 1024 CSS px). */
export const ROTATABLE_MAX_SHORT_SIDE = 1024;

export const ARCADE_FIT_MODE_KEY = "andy-arcade:fit-mode:v1";

/** A device the player can turn: its main pointer is a finger, its screen tablet-sized or smaller. */
export function isRotatableScreen(screen: { coarsePointer: boolean; width: number; height: number }): boolean {
    return screen.coarsePointer && Math.min(screen.width, screen.height) <= ROTATABLE_MAX_SHORT_SIDE;
}

/** The game wants the device held the other way. `any`, or no declaration yet, never does. */
export function orientationMismatch(declared: ArcadeOrientation | null | undefined, current: DeviceOrientation): boolean {
    if (declared === "landscape") return current === "portrait";
    if (declared === "portrait") return current === "landscape";
    return false;
}

/**
 * Whether the player shows the rotate hint: a mismatch on a device that can be turned, unless the
 * player chose to play anyway, or something else covers the game (pause menu, score entry, a sheet,
 * the "not responding" screen): those come first and the hint returns after them.
 */
export function shouldShowRotateHint(state: {
    declared: ArcadeOrientation | null | undefined;
    current: DeviceOrientation;
    rotatable: boolean;
    dismissed: boolean;
    covered: boolean;
}): boolean {
    return state.rotatable && !state.dismissed && !state.covered && orientationMismatch(state.declared, state.current);
}

/** Reads the stored fit mode; anything unknown, or no storage, is the default `fit`. */
export function readArcadeFitMode(storage: Pick<Storage, "getItem"> | null = browserStorage()): ArcadeFitMode {
    try {
        const stored = storage?.getItem(ARCADE_FIT_MODE_KEY);
        return isArcadeFitMode(stored) ? stored : "fit";
    } catch {
        return "fit";
    }
}

/** Keeps the fit mode on this device; without storage the choice lasts for this visit. */
export function saveArcadeFitMode(mode: ArcadeFitMode, storage: Pick<Storage, "setItem"> | null = browserStorage()): void {
    try { storage?.setItem(ARCADE_FIT_MODE_KEY, mode); } catch { /* storage blocked */ }
}

export function nextArcadeFitMode(mode: ArcadeFitMode): ArcadeFitMode {
    return mode === "fit" ? "expand" : "fit";
}

function browserStorage(): Storage | null {
    try { return typeof window === "undefined" ? null : window.localStorage; } catch { return null; }
}

/** The device's orientation now, and whether it is a device the player can turn. */
export function useDeviceOrientation(): { orientation: DeviceOrientation; rotatable: boolean } {
    const [state, setState] = useState<{ orientation: DeviceOrientation; rotatable: boolean }>({ orientation: "landscape", rotatable: false });
    useEffect(() => {
        const portrait = window.matchMedia("(orientation: portrait)");
        const coarse = window.matchMedia("(pointer: coarse)");
        const update = () => {
            const width = window.screen?.width || window.innerWidth;
            const height = window.screen?.height || window.innerHeight;
            const orientation: DeviceOrientation = portrait.matches ? "portrait" : "landscape";
            const rotatable = isRotatableScreen({ coarsePointer: coarse.matches, width, height });
            setState((current) => (current.orientation === orientation && current.rotatable === rotatable ? current : { orientation, rotatable }));
        };
        update();
        portrait.addEventListener("change", update);
        coarse.addEventListener("change", update);
        window.addEventListener("resize", update);
        return () => {
            portrait.removeEventListener("change", update);
            coarse.removeEventListener("change", update);
            window.removeEventListener("resize", update);
        };
    }, []);
    return state;
}

/** The player's fit mode, read once from this device and saved on every change. */
export function useArcadeFitMode(): { fitMode: ArcadeFitMode; toggleFitMode: () => void } {
    const [fitMode, setFitMode] = useState<ArcadeFitMode>("fit");
    useEffect(() => { setFitMode(readArcadeFitMode()); }, []);
    const toggleFitMode = useCallback(() => {
        setFitMode((current) => {
            const next = nextArcadeFitMode(current);
            saveArcadeFitMode(next);
            return next;
        });
    }, []);
    return { fitMode, toggleFitMode };
}

/**
 * Holds the game paused while the rotate hint is up, with the SDK's own pause and resume messages.
 * When the hint goes because the device was turned (or "play anyway"), the game resumes; when the
 * pause menu took over meanwhile, its own "resume" will. `frameKey` is the game's frame: a new
 * frame (restart, another game) starts unpaused. Returns whether the hint is holding the game, so
 * the player's pause does not send a second "pause" (a game without a pause listener gets P, which
 * would toggle it back).
 */
export function useRotateHold(shown: boolean, paused: boolean, frameKey: number, post: (message: Record<string, unknown>) => void): { readonly current: boolean } {
    const held = useRef(false);
    useEffect(() => { held.current = false; }, [frameKey]);
    useEffect(() => {
        if (shown && !held.current) {
            held.current = true;
            post({ type: "pause" });
        } else if (!shown && held.current) {
            held.current = false;
            if (!paused) post({ type: "resume" });
        }
    }, [shown, paused, post]);
    return held;
}
