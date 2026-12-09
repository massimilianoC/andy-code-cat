"use client";

/**
 * The controls screen of the Arcade shell: the keyboard and the gamepad's default bindings, the
 * connected pads, and remapping one pad an action at a time. Used by /arcade and by a kiosk's guest
 * page (KIOSK_MODE.md §11): bindings are stored per device in this browser (localStorage,
 * lib/arcade/gamepad.ts), never on the server, so both pages on one device share them.
 *
 * While a pad is being remapped the page must not read the gamepad as menu input:
 * `onRemappingChange` tells it (pass it to useArcadeGamepad's `enabled`).
 */

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
    ARCADE_ACTIONS, DEFAULT_BINDINGS, connectedPads, describeBinding, detectBinding, loadBindings, saveBindings, type ArcadeAction,
} from "@/lib/arcade/gamepad";
import { applyRemapBinding, startRemap, type RemapState } from "@/lib/arcade/remap";

export const KEYBOARD_LABEL: Record<ArcadeAction, string> = {
    up: "W / ↑", down: "S / ↓", left: "A / ←", right: "D / →", a: "Space", b: "Shift", x: "K", y: "P", start: "Enter", select: "Esc Esc",
};

function bindingsChanged() {
    window.dispatchEvent(new Event("andy-arcade-bindings-changed"));
}

export function ArcadeControls({ touch, onRemappingChange }: { touch: boolean; onRemappingChange?: (remapping: boolean) => void }) {
    const { t } = useTranslation();
    const [pads, setPads] = useState<Gamepad[]>([]);
    const [remap, setRemap] = useState<RemapState | null>(null);

    useEffect(() => { onRemappingChange?.(Boolean(remap)); }, [remap, onRemappingChange]);
    // Leaving the screen mid-remap gives the gamepad back to the page.
    useEffect(() => () => onRemappingChange?.(false), [onRemappingChange]);

    useEffect(() => {
        const refresh = () => setPads(connectedPads());
        refresh();
        window.addEventListener("gamepadconnected", refresh);
        window.addEventListener("gamepaddisconnected", refresh);
        const timer = window.setInterval(refresh, 1500);
        return () => {
            window.removeEventListener("gamepadconnected", refresh);
            window.removeEventListener("gamepaddisconnected", refresh);
            window.clearInterval(timer);
        };
    }, []);

    // Remapping: poll the chosen pad directly, one action at a time. Each step first waits until
    // the pad is at rest, so the button that confirmed the previous step is not read again.
    useEffect(() => {
        if (!remap) return;
        const padAt = () => connectedPads().find((pad) => pad.index === remap.padIndex) ?? null;
        const start = padAt();
        if (!start) { setRemap(null); return; }
        const rest = { buttons: start.buttons.map(() => ({ pressed: false, value: 0 })), axes: start.axes.map((value) => (Math.abs(value) > 0.5 ? value : 0)) };
        let frame = 0;
        let waitRelease = true;
        const tick = () => {
            const pad = padAt();
            if (!pad) { setRemap(null); return; }
            const state = { buttons: pad.buttons.map((b) => ({ pressed: b.pressed, value: b.value })), axes: [...pad.axes] };
            const binding = detectBinding(state, rest);
            if (waitRelease) {
                if (!binding) waitRelease = false;
            } else if (binding) {
                const { next, completed } = applyRemapBinding(remap, binding);
                if (completed) {
                    saveBindings(pad.id, completed);
                    bindingsChanged();
                    setPads(connectedPads());
                }
                setRemap(next);
                return;
            }
            frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frame);
    }, [remap]);

    return (
        <>
            {touch ? <p className="mb-4 rounded-xl border-2 border-solid border-cyan-700 bg-cyan-950/40 p-3 text-sm text-cyan-100 sm:text-base">📱 {t("arcade.touchControlsNote")}</p> : null}
            <div className="mb-6 overflow-x-auto">
                <table className="w-full min-w-[22rem] border-collapse text-left text-base sm:text-lg">
                    <thead className="text-slate-400"><tr><th className="py-1">{t("arcade.action")}</th><th>{t("arcade.keyboard")}</th><th>{t("arcade.gamepad")}</th></tr></thead>
                    <tbody>
                        {ARCADE_ACTIONS.map((action) => (
                            <tr key={action} className="border-0 border-t border-solid border-slate-800">
                                <td className="py-1 font-bold uppercase">{action}</td>
                                <td>{KEYBOARD_LABEL[action]}</td>
                                <td>{DEFAULT_BINDINGS[action].map(describeBinding).join(" · ")}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            {!pads.length ? <p className="text-slate-400">{t("arcade.noPads")}</p> : null}
            {pads.map((pad) => {
                const custom = loadBindings(pad.id) !== DEFAULT_BINDINGS;
                return (
                    <div key={pad.index} className="mb-4 rounded-xl border-2 border-solid border-slate-700 p-4">
                        <p className="mb-2 truncate text-cyan-300">🎮 {pad.id} {pad.mapping === "standard" ? "" : `· ${t("arcade.nonStandard")}`}</p>
                        {remap?.padIndex === pad.index ? (
                            <p className="text-2xl font-bold text-yellow-300">
                                {t("arcade.pressFor")} <span className="uppercase">{ARCADE_ACTIONS[remap.step]}</span> ({remap.step + 1}/{ARCADE_ACTIONS.length})
                            </p>
                        ) : (
                            <div className="flex gap-3">
                                <button type="button" className="min-h-11 rounded-lg border-2 border-solid border-yellow-300 bg-transparent px-4 text-slate-100" onClick={() => setRemap(startRemap(pad.index))}>
                                    {t("arcade.remap")}
                                </button>
                                {custom ? (
                                    <button type="button" className="min-h-11 rounded-lg border-2 border-solid border-slate-500 bg-transparent px-4 text-slate-100" onClick={() => { saveBindings(pad.id, null); bindingsChanged(); setPads(connectedPads()); }}>
                                        {t("arcade.resetMapping")}
                                    </button>
                                ) : null}
                            </div>
                        )}
                    </div>
                );
            })}
            <p className="mt-4 text-sm text-slate-400">{t("arcade.controlsHint")}</p>
        </>
    );
}
