"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * The new interface (docs/guides/UI_DESIGN_SYSTEM.md) ships beside the current one, behind a
 * per-browser switch, until the owner promotes it. Nothing is removed from the classic interface
 * while the switch exists: a user can always go back.
 *
 * The switch is read from, in order: the `?ui=beta|classic` query parameter (which also persists
 * the choice, so a link can turn it on), then localStorage. Default: classic.
 */

export const UI_BETA_STORAGE_KEY = "andy_ui_beta";
export const UI_BETA_CHANGED_EVENT = "andy:ui-beta-changed";

export type UiVariant = "beta" | "classic";

/** Reads the variant a `?ui=` query parameter asks for, or null if it asks for none. */
export function parseUiQuery(search: string): UiVariant | null {
    const value = new URLSearchParams(search).get("ui");
    if (value === "beta" || value === "new") return "beta";
    if (value === "classic" || value === "old") return "classic";
    return null;
}

/** Resolves the variant from the query (wins) and the stored value. */
export function resolveUiVariant(search: string, stored: string | null): UiVariant {
    return parseUiQuery(search) ?? (stored === "1" ? "beta" : "classic");
}

function readStored(): string | null {
    try {
        return localStorage.getItem(UI_BETA_STORAGE_KEY);
    } catch {
        return null;
    }
}

function writeStored(on: boolean): void {
    try {
        if (on) localStorage.setItem(UI_BETA_STORAGE_KEY, "1");
        else localStorage.removeItem(UI_BETA_STORAGE_KEY);
    } catch {
        /* private mode: the switch lasts for this page only */
    }
}

/**
 * `[isBeta, setBeta]`. Every component using the hook stays in step: changing the switch in one
 * place (account menu, classic header) updates the others without a reload.
 */
export function useUiBeta(): [boolean, (on: boolean) => void] {
    const [beta, setBetaState] = useState(false);

    useEffect(() => {
        const fromQuery = parseUiQuery(window.location.search);
        if (fromQuery) writeStored(fromQuery === "beta");
        setBetaState(resolveUiVariant(window.location.search, readStored()) === "beta");

        const sync = () => setBetaState(readStored() === "1");
        window.addEventListener(UI_BETA_CHANGED_EVENT, sync);
        window.addEventListener("storage", sync);
        return () => {
            window.removeEventListener(UI_BETA_CHANGED_EVENT, sync);
            window.removeEventListener("storage", sync);
        };
    }, []);

    const setBeta = useCallback((on: boolean) => {
        writeStored(on);
        setBetaState(on);
        window.dispatchEvent(new Event(UI_BETA_CHANGED_EVENT));
    }, []);

    return [beta, setBeta];
}
