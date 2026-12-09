"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { HubFind } from "./HubFind";

/** One row of the Hub's sidebar: the section it opens, its icon tile and an optional counter. */
export interface HubNavItem {
    key: string;
    label: string;
    icon: ReactNode;
    /** Tailwind classes of the icon tile: one accent per section (UI_DESIGN_SYSTEM.md §4.1b). */
    tile: string;
    count?: number | string;
}

export interface HubNavGroup {
    label?: string;
    items: HubNavItem[];
}

/** The section accents, for the icon tiles only. */
export const HUB_TILE = {
    info: "bg-section-info/15 text-section-info",
    brief: "bg-section-brief/15 text-section-brief",
    data: "bg-section-data/15 text-section-data",
    arcade: "bg-section-arcade/15 text-section-arcade",
    record: "bg-section-record/15 text-section-record",
    analytics: "bg-section-analytics/15 text-section-analytics",
    media: "bg-section-media/15 text-section-media",
    settings: "bg-section-settings/15 text-section-settings",
    costs: "bg-warning/15 text-warning",
};

/**
 * Sidebar of the Hub in the new interface (reference screen of the design system): the item it
 * belongs to (a project, a kiosk), a "find a function" box, then the sections grouped, each with its
 * coloured tile and counter. The sections are given by the caller: the Project Hub passes the
 * project's, the Kiosk Hub the kiosk's (KIOSK_MODE.md §12.1.4).
 */
export function HubSidebar({
    title,
    status,
    groups,
    activeKey,
    onSelect,
    panelId,
}: {
    title?: string;
    status?: ReactNode;
    groups: HubNavGroup[];
    activeKey: string;
    onSelect: (key: string) => void;
    panelId: string;
}) {
    // Phone: the sections are one scrolling row; keep the open one in view.
    const navRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        navRef.current?.querySelector<HTMLElement>("[aria-current=page]")?.scrollIntoView({ block: "nearest", inline: "center" });
    }, [activeKey]);

    return (
        <aside className="flex min-h-0 w-full min-w-0 max-w-full shrink-0 flex-col gap-1 border-0 border-b border-solid border-border bg-card px-2.5 py-2 md:w-56 md:border-b-0 md:border-r md:py-3">
            <div className="mb-1 flex items-center gap-2.5 px-1.5 pr-12 md:mb-2 md:pr-1.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-section-media to-section-arcade text-title-sm font-bold text-white">
                    {(title ?? "?").charAt(0).toUpperCase()}
                </span>
                <div className="min-w-0">
                    <div className="truncate text-title-sm font-semibold" title={title}>{title}</div>
                    {status ? <div className="truncate text-caption">{status}</div> : null}
                </div>
            </div>
            <div className="mb-2 hidden px-0.5 md:block">
                <HubFind panelId={panelId} sectionKey={activeKey} />
            </div>
            <div ref={navRef} role="navigation" className="flex min-h-0 flex-1 flex-row gap-0.5 overflow-x-auto md:flex-col md:overflow-y-auto md:overflow-x-visible">
                {groups.map((group, gi) => (
                    <div key={gi} className="flex shrink-0 flex-row gap-0.5 md:flex-col">
                        {group.label ? <div className="mt-3 hidden px-2 pb-1 text-caption md:block font-semibold uppercase tracking-wide text-faint">{group.label}</div> : null}
                        {group.items.map((item) => {
                            const active = item.key === activeKey;
                            return (
                                <Button
                                    key={item.key}
                                    type="button"
                                    variant="ghost"
                                    aria-current={active ? "page" : undefined}
                                    className={cn(
                                        "relative h-9 w-auto shrink-0 justify-start gap-2 px-1.5 text-body font-normal md:w-full md:gap-2.5",
                                        active ? "bg-primary/15 text-foreground hover:bg-primary/20" : "bg-transparent text-muted-strong hover:bg-surface-2 hover:text-foreground",
                                    )}
                                    onClick={() => onSelect(item.key)}
                                >
                                    {active ? <span className="absolute -left-2.5 top-1.5 hidden h-6 w-0.5 rounded-full bg-primary md:block" /> : null}
                                    <span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-md", active ? "bg-primary text-primary-foreground" : item.tile)}>
                                        {item.icon}
                                    </span>
                                    <span className="flex-1 whitespace-nowrap text-left md:truncate">{item.label}</span>
                                    {item.count !== undefined && item.count !== 0 ? (
                                        <span className={cn("rounded-full px-1.5 text-caption tabular-nums", active ? "bg-primary text-primary-foreground" : "bg-surface-3 text-muted-strong")}>
                                            {item.count}
                                        </span>
                                    ) : null}
                                </Button>
                            );
                        })}
                    </div>
                ))}
            </div>
        </aside>
    );
}
