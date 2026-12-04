"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * A panel anchored under its trigger (no popover primitive is installed). Closes on Esc and on a
 * click outside — unless `keepOpen` says the panel holds unsaved input (manual §7).
 */
export function AnchoredPanel({
    open,
    onClose,
    keepOpen = false,
    align = "end",
    side = "bottom",
    trigger,
    className,
    children,
}: {
    open: boolean;
    onClose: () => void;
    keepOpen?: boolean;
    align?: "start" | "end";
    side?: "bottom" | "top";
    trigger: ReactNode;
    className?: string;
    children: ReactNode;
}) {
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!open) return;
        const onDown = (event: MouseEvent) => {
            if (keepOpen) return;
            const target = event.target as Element | null;
            // Menus opened from inside the panel (Radix) render in a portal on <body>: still "inside".
            if (target?.closest?.("[data-radix-popper-content-wrapper], [role=menu], [role=listbox], [role=dialog]")) return;
            if (ref.current && !ref.current.contains(target as Node)) onClose();
        };
        const onKey = (event: KeyboardEvent) => {
            if (event.key === "Escape" && !keepOpen) onClose();
        };
        document.addEventListener("mousedown", onDown);
        document.addEventListener("keydown", onKey);
        return () => {
            document.removeEventListener("mousedown", onDown);
            document.removeEventListener("keydown", onKey);
        };
    }, [open, keepOpen, onClose]);
    return (
        <div ref={ref} className="relative">
            {trigger}
            {open ? (
                <div
                    role="dialog"
                    className={cn(
                        "absolute z-[300] rounded-lg border border-solid border-border-strong bg-surface-2 p-3 text-label text-foreground shadow-2xl",
                        align === "end" ? "right-0" : "left-0",
                        side === "bottom" ? "top-[calc(100%+6px)]" : "bottom-[calc(100%+6px)]",
                        className,
                    )}
                >
                    {children}
                </div>
            ) : null}
        </div>
    );
}
