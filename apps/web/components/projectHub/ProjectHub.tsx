"use client";

/**
 * Project Hub (docs/specs/PROJECT_HUB_SPEC.md): one place for a project's facts, media, collected
 * data, analytics and brief. The workspace shows it as its PROGETTO tab; the library opens the same
 * component in a large dialog (ProjectHubDialog). Tabs and sub-tabs, no nested popups.
 *
 * The new interface's layout (sidebar) also takes its sections as a prop (`sections`): the Kiosk Hub
 * is this Hub with the kiosk's sections (docs/specs/KIOSK_MODE.md §12.1.4). Without it, the
 * project's own sections, unchanged.
 */
import React, { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { BarChart3, Database, Download, Euro, ExternalLink, FileText, Gamepad2, Globe, Image, Images, Inbox, Info, Table2 } from "lucide-react";
import { getToken } from "@/lib/token-store";
import { cn } from "@/lib/utils";
import { HubTabList } from "./HubTabList";
import { HubInfoTab, type HubProjectFacts } from "./HubInfoTab";
import { HubMediaTab } from "./HubMediaTab";
import { HubDataTab } from "./HubDataTab";
import { HubAnalyticsTab } from "./HubAnalyticsTab";
import { HubBriefTab } from "./HubBriefTab";
import { HubSeoTab } from "./HubSeoTab";
import { LiveRefreshControl, useLiveRefresh } from "@/components/ui/live-refresh";
import { DATA_SUBTAB_CAPABILITIES, HUB_TABS, formatHubParam, parseHubParam, resolveSubtab, type HubLocation, type HubTab } from "./projectHubNav";
import { HUB_TILE, HubSidebar, type HubNavGroup, type HubNavItem } from "@/components/hub-v2/HubSidebar";
import { getProjectDataSummary } from "@/lib/api/projectData";
import { HubCostsTab } from "@/components/hub-v2/HubCostsTab";
import { ownerSiteLink } from "@/app/workspace/features/header/publishUrl";
import { Button } from "@/components/ui/button";

/** A section of the Hub given by the caller: its sidebar row and the panel it opens. */
export interface HubSection extends HubNavItem {
    render: () => ReactNode;
}

/** The sections of a Hub that is not a project's (the Kiosk Hub), with the open one. */
export interface HubSections {
    groups: Array<{ label?: string; items: HubSection[] }>;
    active: string;
    onSelect: (key: string) => void;
    /** Under the title in the sidebar (Online, In pausa…). */
    status?: ReactNode;
    /** Right of the section title (open as a guest…). */
    actions?: ReactNode;
}

/** A project's Hub navigates by location; another Hub by its own sections. */
export type HubContent =
    | { sections?: undefined; location: HubLocation; onNavigate: (location: HubLocation) => void }
    | { sections: HubSections; location?: undefined; onNavigate?: undefined };

export type ProjectHubProps = ProjectHubBaseProps & HubContent;

interface ProjectHubBaseProps {
    projectId: string;
    /** False while the hub is hidden: tabs fetch nothing. */
    active: boolean;
    projectName?: string;
    onRename?: (name: string) => void;
    facts?: HubProjectFacts;
    briefGuideQuestions?: string[];
    onExportZip?: () => void;
    onAssetsChanged?: () => void;
    onCoverChanged?: (coverAssetId: string | undefined) => void;
    /** Shown left of the tabs, on the same bar (the dialog has no separate header). */
    title?: string;
    className?: string;
    /** "tabs" (classic) or "sidebar" (new interface, UI_DESIGN_SYSTEM.md — the reference screen). */
    layout?: "tabs" | "sidebar";
}

export function ProjectHub(props: ProjectHubProps) {
    if (props.sections) return <SectionsHub title={props.title ?? props.projectName} sections={props.sections} className={props.className} />;
    return <ProjectSectionsHub {...props} location={props.location} onNavigate={props.onNavigate} />;
}

/** The sidebar layout's frame: sidebar, the open section's title and actions, its panel. */
function HubSidebarFrame({ sidebar, sectionTitle, actions, className, children }: { sidebar: ReactNode; sectionTitle: string; actions?: ReactNode; className?: string; children: ReactNode }) {
    return (
        <div className={cn("flex min-h-0 h-full min-w-0 flex-col bg-background text-foreground md:flex-row", className)}>
            {sidebar}
            <div className="flex min-w-0 flex-1 flex-col">
                <div className="flex h-12 shrink-0 items-center gap-3 border-0 border-b border-solid border-border px-4 md:h-14 md:pl-6 md:pr-20">
                    <h2 className="m-0 truncate text-title font-semibold">{sectionTitle}</h2>
                    <div className="ml-auto flex items-center gap-2">{actions}</div>
                </div>
                <div id="hub-panel" className="flex min-h-0 flex-1 flex-col overflow-auto px-4 py-4 md:px-6 md:py-5">
                    {children}
                </div>
            </div>
        </div>
    );
}

function SectionsHub({ title, sections, className }: { title?: string; sections: HubSections; className?: string }) {
    const all = sections.groups.flatMap((group) => group.items);
    const current = all.find((section) => section.key === sections.active) ?? all[0];
    return (
        <HubSidebarFrame
            className={className}
            sectionTitle={current?.label ?? ""}
            actions={sections.actions}
            sidebar={<HubSidebar title={title} status={sections.status} groups={sections.groups} activeKey={current?.key ?? ""} onSelect={sections.onSelect} panelId="hub-panel" />}
        >
            {current?.render()}
        </HubSidebarFrame>
    );
}

/** Records per DATI sub-section, for the sidebar's counters. */
function useHubDataCounts(projectId: string, token: string, enabled: boolean): Record<string, number> {
    const [counts, setCounts] = useState<Record<string, number>>({});
    useEffect(() => {
        if (!enabled || !token) return;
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
    }, [projectId, token, enabled]);
    return counts;
}

function ProjectSectionsHub({
    projectId,
    active,
    location,
    onNavigate,
    projectName,
    onRename,
    facts = {},
    briefGuideQuestions,
    onExportZip,
    onAssetsChanged,
    onCoverChanged,
    title,
    className,
    layout = "tabs",
}: ProjectHubBaseProps & { location: HubLocation; onNavigate: (location: HubLocation) => void }) {
    const { t } = useTranslation();
    const [token, setToken] = useState("");
    useEffect(() => { if (active) setToken(getToken() ?? ""); }, [active]);

    const tab = location.tab;
    const sub = resolveSubtab(tab, location.sub);
    const go = (nextTab: HubTab, nextSub?: string) => onNavigate({ tab: nextTab, sub: nextSub });
    const icons: Record<HubTab, React.ReactNode> = {
        info: <Info className="w-4 h-4" aria-hidden="true" />,
        brief: <FileText className="w-4 h-4" aria-hidden="true" />,
        dati: <Database className="w-4 h-4" aria-hidden="true" />,
        analytics: <BarChart3 className="w-4 h-4" aria-hidden="true" />,
        media: <Images className="w-4 h-4" aria-hidden="true" />,
        costi: <Euro className="w-4 h-4" aria-hidden="true" />,
        seo: <Globe className="w-4 h-4" aria-hidden="true" />,
    };
    const items = HUB_TABS.map((id) => ({ id, label: <>{icons[id]}{t(`hub.tabs.${id}`)}</> }));
    const ready = active && Boolean(token);

    // Refresh and live mode, shared by DATI and ANALYTICS (owner, 2026-12-01). Live is off by
    // default and only ticks while one of those tabs is shown.
    const refreshable = tab === "dati" || tab === "analytics" || tab === "costi";
    const { refreshKey, live, setLive, refresh, updatedAt } = useLiveRefresh(ready && refreshable);
    const counts = useHubDataCounts(projectId, token, layout === "sidebar");

    const panel = (
            <>
                {!token ? (
                    <p className="text-sm text-muted-foreground py-8 text-center">{t("config.loading")}</p>
                ) : tab === "info" ? (
                    <HubInfoTab projectId={projectId} token={token} active={ready} projectName={projectName} onRename={onRename} facts={facts} onNavigate={onNavigate} onCoverChanged={onCoverChanged} />
                ) : tab === "media" ? (
                    <HubMediaTab projectId={projectId} token={token} active={ready} onAssetsChanged={onAssetsChanged} />
                ) : tab === "dati" ? (
                    <HubDataTab projectId={projectId} token={token} active={ready} sub={sub ?? "moduli"} onSubChange={(next) => go("dati", next)} onExportZip={onExportZip} refreshKey={refreshKey} hideSubNav={layout === "sidebar"} />
                ) : tab === "costi" ? (
                    <HubCostsTab projectId={projectId} active={ready} refreshKey={refreshKey} />
                ) : tab === "analytics" ? (
                    <HubAnalyticsTab projectId={projectId} token={token} active={ready} refreshKey={refreshKey} />
                ) : tab === "seo" ? (
                    <HubSeoTab projectId={projectId} token={token} active={ready} />
                ) : (
                    <HubBriefTab projectId={projectId} token={token} active={ready} briefGuideQuestions={briefGuideQuestions} />
                )}
            </>
    );

    if (layout === "sidebar") {
        const siteHref = facts.publishedUrl ? ownerSiteLink(facts.publishedUrl) : null;
        const sectionTitle = tab === "dati" ? `${t("hubV2.nav.data")} · ${t(`hub.data.sub.${sub ?? "moduli"}`)}` : t(`hubV2.nav.${tab}`);
        const item = (at: HubLocation, icon: ReactNode, tile: string, count?: number | string): HubNavItem => ({
            key: formatHubParam(at),
            label: at.tab === "dati" ? t(`hub.data.sub.${at.sub}`) : t(`hubV2.nav.${at.tab}`),
            icon,
            tile,
            count,
        });
        const groups: HubNavGroup[] = [
            {
                items: [
                    item({ tab: "info" }, <Info className="h-4 w-4" />, HUB_TILE.info),
                    item({ tab: "brief" }, <FileText className="h-4 w-4" />, HUB_TILE.brief),
                    item({ tab: "seo" }, <Globe className="h-4 w-4" />, HUB_TILE.settings),
                ],
            },
            {
                label: t("hubV2.nav.data"),
                items: [
                    item({ tab: "dati", sub: "moduli" }, <Inbox className="h-4 w-4" />, HUB_TILE.data, counts.moduli),
                    item({ tab: "dati", sub: "arcade" }, <Gamepad2 className="h-4 w-4" />, HUB_TILE.arcade, counts.arcade),
                    item({ tab: "dati", sub: "record" }, <Table2 className="h-4 w-4" />, HUB_TILE.record, counts.record),
                    item({ tab: "dati", sub: "export" }, <Download className="h-4 w-4" />, HUB_TILE.settings),
                ],
            },
            {
                label: t("hubV2.nav.results"),
                items: [
                    item({ tab: "analytics" }, <BarChart3 className="h-4 w-4" />, HUB_TILE.analytics),
                    item({ tab: "media" }, <Image className="h-4 w-4" />, HUB_TILE.media),
                    item({ tab: "costi" }, <Euro className="h-4 w-4" />, HUB_TILE.costs, facts.totalCostEur ? `€${facts.totalCostEur.toFixed(2)}` : undefined),
                ],
            },
        ];
        return (
            <HubSidebarFrame
                className={className}
                sectionTitle={sectionTitle}
                sidebar={
                    <HubSidebar
                        title={title ?? projectName}
                        status={siteHref ? <span className="text-success">● {t("dashboardV2.card.online")}</span> : <span className="text-faint">{t("dashboardV2.card.draft")}</span>}
                        groups={groups}
                        activeKey={formatHubParam({ tab, sub })}
                        onSelect={(key) => onNavigate(parseHubParam(key))}
                        panelId="hub-panel"
                    />
                }
                actions={
                    <>
                        {refreshable && ready ? <LiveRefreshControl live={live} onLiveChange={setLive} onRefresh={refresh} updatedAt={updatedAt} /> : null}
                        {siteHref ? (
                            <Button asChild variant="ghost" size="bar" className="text-muted-strong">
                                <a href={siteHref} target="_blank" rel="noopener noreferrer" title={t("hubV2.openSiteTitle")}>
                                    <ExternalLink className="h-4 w-4" />
                                    <span className="hidden sm:inline">{t("hubV2.openSite")}</span>
                                </a>
                            </Button>
                        ) : null}
                    </>
                }
            >
                {panel}
            </HubSidebarFrame>
        );
    }

    return (
        <div className={cn("flex flex-col min-h-0 h-full bg-background text-foreground", className)}>
            <div className="shrink-0 pl-5 pr-20 py-2.5 border-b border-border bg-gradient-to-r from-primary/15 via-card/40 to-card/40 flex flex-wrap items-center gap-x-5 gap-y-2">
                {title ? <h2 className="text-base font-semibold text-foreground truncate max-w-[18rem]" title={title}>{title}</h2> : null}
                <HubTabList
                    items={items}
                    selected={tab}
                    onSelect={(id) => go(id as HubTab)}
                    label={t("hub.tabsLabel")}
                    idPrefix="hub"
                    variant="segmented"
                />
                {refreshable && ready ? <LiveRefreshControl className="ml-auto" live={live} onLiveChange={setLive} onRefresh={refresh} updatedAt={updatedAt} /> : null}
            </div>
            <div id="hub-panel" role="tabpanel" aria-labelledby={`hub-tab-${tab}`} className="flex-1 min-h-0 overflow-auto p-4 sm:p-5 flex flex-col">
                {panel}
            </div>
        </div>
    );
}

export type { HubProjectFacts };
