"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { KioskTotemSettings } from "@andy-code-cat/contracts";
import { createTotemWatcher, TOTEM_ACTIVE, totemPhaseCoversPage, type TotemContext, type TotemPhase, type TotemWatcher } from "./kioskTotem";

type WakeLockSentinelLike = { release(): Promise<void>; addEventListener?: (type: "release", listener: () => void) => void };
type WakeLockLike = { request(type: "screen"): Promise<WakeLockSentinelLike> };

/**
 * Totem mode on a kiosk page (KIOSK_MODE.md §6 step B): the idle watcher fed by every input the page
 * can see, and the Screen Wake Lock.
 *
 * The page sees keys, touch, mouse and wheel on itself, the gamepad (polled by the page, which calls
 * `noteInput`) and messages of the game (also `noteInput`). Inside a running game the keys and touches
 * go to the game's frame, on another origin, and the page cannot see them: focus moving into the
 * frame counts (window blur), and the countdown before a reset is the check — any input on it keeps
 * playing.
 *
 * While the attract screen or the countdown is shown, the key that ends it is not passed on (a key
 * that wakes the screen does not also start a game).
 */
export function useKioskTotem({ settings, context, onReset }: { settings: KioskTotemSettings; context: TotemContext; onReset: () => void }) {
    const [phase, setPhase] = useState<TotemPhase>(TOTEM_ACTIVE);
    const watcher = useRef<TotemWatcher | null>(null);
    const phaseRef = useRef<TotemPhase>(TOTEM_ACTIVE);
    const resetRef = useRef(onReset);
    resetRef.current = onReset;
    const contextRef = useRef(context);
    contextRef.current = context;
    const settingsRef = useRef(settings);
    settingsRef.current = settings;
    const enabled = settings.enabled;

    useEffect(() => {
        if (!enabled) {
            phaseRef.current = TOTEM_ACTIVE;
            setPhase(TOTEM_ACTIVE);
            return;
        }
        const created = createTotemWatcher({
            settings: settingsRef.current,
            context: contextRef.current,
            onPhase: (next) => {
                phaseRef.current = next;
                if (next.kind === "reset") resetRef.current();
                else setPhase(next);
            },
        });
        watcher.current = created;
        return () => {
            created.stop();
            watcher.current = null;
        };
    }, [enabled]);

    useEffect(() => { watcher.current?.setSettings(settings); }, [settings]);
    useEffect(() => { watcher.current?.setContext(context); }, [context]);

    /** Input the page saw; true when it only ended the attract screen or the countdown (swallow it). */
    const noteInput = useCallback((): boolean => {
        const covered = totemPhaseCoversPage(phaseRef.current);
        watcher.current?.input();
        return covered;
    }, []);

    // Every input on the page. Keys in the capture phase, so a key that ends the attract screen is
    // stopped before the page's own handlers act on it.
    useEffect(() => {
        if (!enabled) return;
        const onKey = (event: KeyboardEvent) => {
            if (noteInput()) {
                event.preventDefault();
                event.stopImmediatePropagation();
            }
        };
        // A touch or click on the attract screen is its own: it ends on its click, so the click does
        // not land on the shelf underneath once it is gone. Anything else (the countdown included,
        // which may sit beside a modal dialog that takes the pointer) counts at once.
        const onPointer = () => { if (phaseRef.current.kind !== "attract") noteInput(); };
        const onMouseMove = (event: PointerEvent) => { if (event.pointerType === "mouse") noteInput(); };
        // Focus moving into the game's frame is a tap or a click on the game.
        const onBlur = () => { if (document.activeElement?.tagName === "IFRAME") noteInput(); };
        window.addEventListener("keydown", onKey, true);
        window.addEventListener("pointerdown", onPointer, true);
        window.addEventListener("pointermove", onMouseMove, true);
        window.addEventListener("touchstart", onPointer, { capture: true, passive: true });
        window.addEventListener("wheel", onPointer, { capture: true, passive: true });
        window.addEventListener("blur", onBlur);
        return () => {
            window.removeEventListener("keydown", onKey, true);
            window.removeEventListener("pointerdown", onPointer, true);
            window.removeEventListener("pointermove", onMouseMove, true);
            window.removeEventListener("touchstart", onPointer, true);
            window.removeEventListener("wheel", onPointer, true);
            window.removeEventListener("blur", onBlur);
        };
    }, [enabled, noteInput]);

    // The screen stays on while the kiosk is open; the lock is lost when the page is hidden, so it
    // is taken again when the page is visible.
    const wakeLock = enabled && settings.wakeLock;
    useEffect(() => {
        if (!wakeLock) return;
        const api = (navigator as Navigator & { wakeLock?: WakeLockLike }).wakeLock;
        if (!api) return;
        let sentinel: WakeLockSentinelLike | null = null;
        let live = true;
        const acquire = async () => {
            if (document.visibilityState !== "visible" || sentinel) return;
            try {
                const next = await api.request("screen");
                if (!live) { void next.release().catch(() => undefined); return; }
                sentinel = next;
                next.addEventListener?.("release", () => { if (sentinel === next) sentinel = null; });
            } catch { /* refused (battery saver, no permission): the screen follows its own settings */ }
        };
        const onVisibility = () => { if (document.visibilityState === "visible") void acquire(); };
        void acquire();
        document.addEventListener("visibilitychange", onVisibility);
        return () => {
            live = false;
            document.removeEventListener("visibilitychange", onVisibility);
            void sentinel?.release().catch(() => undefined);
            sentinel = null;
        };
    }, [wakeLock]);

    return { phase, noteInput };
}
