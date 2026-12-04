"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { BarChart3, Download, Euro, FileText, Gamepad2, Image, Inbox, Info, Table2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getProjectDataSummary } from "@/lib/api/projectData";
import { DATA_SUBTAB_CAPABILITIES, type HubLocation, type HubTab } from "@/components/projectHub/projectHubNav";
import { cn } from "@/lib/utils";
import { HubFind } from "./HubFind";

interface NavItem {
    key: string;
    location: HubLocation;
    icon: ReactNode;
    /** Tailwind classes of the icon tile: one accent per section (UI_DESIGN_SYSTEM.md §4.1b). */
    tile: string;
    count?: number;
}

const TILE = {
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

export function isActiveItem(item: HubLocation, current: HubLocation): boolean {
    if (item.tab !== current.tab) return false;
    return item.tab !== "dati" || item.sub === (current.sub ?? "moduli");
}

/**
 * Sidebar of the Project Hub in the new interface (reference screen of the design system): the
 * project, a "find a function" box, then the sections grouped — the project, collected data,
 * results — each with its coloured tile and counter.
 */
export function HubSidebar({
    projectId,
    token,
    title,
    status,
    location,
    onNavigate,
    panelId,
    costLabel,
}: {
    projectId: string;
    token: string;
    title?: string;
    status?: ReactNode;
    location: HubLocation;
    onNavigate: (location: HubLocation) => void;
    panelId: string;
    costLabel?: string;
}) {
    const { t } = useTranslation();
    const [counts, setCounts] = useState<Record<string, number>>({});

    useEffect(() => {
        if (!token) return;
        let live = true;
        getProjectDataSummary(token, projectId)
            .then((summary) => {
                if (!live) return;
                const next: Record<string, number> = {};
                for (const [sub, ids] of Object.entries(DATA_SUBTAB_CAPABILITIES)) {
                    next[sub] = summary.capabilities.filter((c) => (ids as readonly string[]).includes(c.id)).reduce((n, c) => n + c.records, 0);
                }
                setCounts(next);
            })
            .catch(() => undefined);
        return () => { live = false; };
    }, [projectId, token]);

    const groups: Array<{ label?: string; items: NavItem[] }> = [
        {
            items: [
                { key: "info", location: { tab: "info" }, icon: <Info className="h-4 w-4" />, tile: TILE.info },
                { key: "brief", location: { tab: "brief" }, icon: <FileText className="h-4 w-4" />, tile: TILE.brief },
            ],
        },
        {
            label: t("hubV2.nav.data"),
            items: [
                { key: "moduli", location: { tab: "dati", sub: "moduli" }, icon: <Inbox className="h-4 w-4" />, tile: TILE.data, count: counts.moduli },
                { key: "arcade", location: { tab: "dati", sub: "arcade" }, icon: <Gamepad2 className="h-4 w-4" />, tile: TILE.arcade, count: counts.arcade },
                { key: "record", location: { tab: "dati", sub: "record" }, icon: <Table2 className="h-4 w-4" />, tile: TILE.record, count: counts.record },
                { key: "export", location: { tab: "dati", sub: "export" }, icon: <Download className="h-4 w-4" />, tile: TILE.settings },
            ],
        },
        {
            label: t("hubV2.nav.results"),
            items: [
                { key: "analytics", location: { tab: "analytics" }, icon: <BarChart3 className="h-4 w-4" />, tile: TILE.analytics },
                { key: "media", location: { tab: "media" }, icon: <Image className="h-4 w-4" />, tile: TILE.media },
                { key: "costi", location: { tab: "costi" }, icon: <Euro className="h-4 w-4" />, tile: TILE.costs },
            ],
        },
    ];

    // Phone: the sections are one scrolling row; keep the open one in view.
    const navRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        navRef.current?.querySelector<HTMLElement>("[aria-current=page]")?.scrollIntoView({ block: "nearest", inline: "center" });
    }, [location.tab, location.sub]);

    const labelOf = (item: NavItem) =>
        item.location.tab === "dati" ? t(`hub.data.sub.${item.location.sub}`) : t(`hubV2.nav.${item.location.tab as HubTab}`);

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
                <HubFind panelId={panelId} sectionKey={`${location.tab}.${location.sub ?? ""}`} />
            </div>
            <div ref={navRef} role="navigation" className="flex min-h-0 flex-1 flex-row gap-0.5 overflow-x-auto md:flex-col md:overflow-y-auto md:overflow-x-visible">
                {groups.map((group, gi) => (
                    <div key={gi} className="flex shrink-0 flex-row gap-0.5 md:flex-col">
                        {group.label ? <div className="mt-3 hidden px-2 pb-1 text-caption md:block font-semibold uppercase tracking-wide text-faint">{group.label}</div> : null}
                        {group.items.map((item) => {
                            const active = isActiveItem(item.location, location);
                            const count = item.key === "costi" ? costLabel : item.count;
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
                                    onClick={() => onNavigate(item.location)}
                                >
                                    {active ? <span className="absolute -left-2.5 top-1.5 hidden h-6 w-0.5 rounded-full bg-primary md:block" /> : null}
                                    <span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-md", active ? "bg-primary text-primary-foreground" : item.tile)}>
                                        {item.icon}
                                    </span>
                                    <span className="flex-1 whitespace-nowrap text-left md:truncate">{labelOf(item)}</span>
                                    {count !== undefined && count !== 0 ? (
                                        <span className={cn("rounded-full px-1.5 text-caption tabular-nums", active ? "bg-primary text-primary-foreground" : "bg-surface-3 text-muted-strong")}>
                                            {count}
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


