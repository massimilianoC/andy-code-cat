"use client";

import React, { useRef } from "react";
import { cn } from "@/lib/utils";

export interface HubTabItem {
    id: string;
    label: React.ReactNode;
}

interface HubTabListProps {
    items: readonly HubTabItem[];
    selected: string;
    onSelect: (id: string) => void;
    label: string;
    /** Prefix of the tab and panel ids, unique per tab list on the page. */
    idPrefix: string;
    variant?: "tabs" | "pills" | "segmented";
    className?: string;
}

/** Accessible tab list (arrow keys, Home, End) used for the hub's tabs and sub-tabs. */
export function HubTabList({ items, selected, onSelect, label, idPrefix, variant = "tabs", className }: HubTabListProps) {
    const refs = useRef<Record<string, HTMLButtonElement | null>>({});

    function onKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
        const step: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1 };
        let next: number | undefined;
        if (event.key in step) next = (index + step[event.key] + items.length) % items.length;
        if (event.key === "Home") next = 0;
        if (event.key === "End") next = items.length - 1;
        if (next === undefined) return;
        event.preventDefault();
        const target = items[next];
        onSelect(target.id);
        refs.current[target.id]?.focus();
    }

    return (
        <div
            role="tablist"
            aria-label={label}
            className={cn(
                "flex gap-1 overflow-x-auto overflow-y-hidden",
                variant === "tabs" && "border-b border-border",
                variant === "segmented" && "w-fit max-w-full rounded-xl border border-border bg-muted/50 p-1",
                className,
            )}
        >
            {items.map((item, index) => {
                const isSelected = item.id === selected;
                return (
                    <button
                        key={item.id}
                        ref={(node) => { refs.current[item.id] = node; }}
                        type="button"
                        role="tab"
                        id={`${idPrefix}-tab-${item.id}`}
                        aria-selected={isSelected}
                        aria-controls={`${idPrefix}-panel`}
                        tabIndex={isSelected ? 0 : -1}
                        onClick={() => onSelect(item.id)}
                        onKeyDown={(event) => onKeyDown(event, index)}
                        className={cn(
                            "shrink-0 whitespace-nowrap text-sm font-medium rounded-none bg-transparent hover:bg-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            variant === "tabs"
                                ? cn("px-3 py-2 -mb-px border-b-2 font-medium", isSelected ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")
                                : variant === "segmented"
                                    ? cn(
                                        "inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg",
                                        isSelected
                                            ? "bg-primary/20 hover:bg-primary/20 text-foreground ring-1 ring-primary/60 shadow-[0_0_12px_-4px_rgba(99,102,241,0.7)]"
                                            : "text-muted-foreground hover:text-foreground hover:bg-card",
                                    )
                                    : cn(
                                        "px-3 py-1 rounded-full border",
                                        isSelected
                                            ? "border-primary bg-primary hover:bg-primary text-white"
                                            : "border-border bg-card text-muted-foreground hover:text-foreground hover:border-primary/50 hover:bg-card",
                                    ),
                        )}
                    >
                        {item.label}
                    </button>
                );
            })}
        </div>
    );
}
