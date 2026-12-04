"use client";

import { useEffect, useRef } from "react";

/**
 * Esc closes a side panel (UI_DESIGN_SYSTEM.md §7, dismissing overlays). A dialog open above the
 * panel (a confirmation) handles its own Esc first: the panel stays.
 */
export function useCloseOnEscape(active: boolean, close: () => void): void {
    const closeRef = useRef(close);
    closeRef.current = close;

    useEffect(() => {
        if (!active) return;
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== "Escape" || event.defaultPrevented) return;
            if (document.querySelector("[role='dialog'][data-state='open'], [role='alertdialog'][data-state='open']")) return;
            closeRef.current();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [active]);
}
