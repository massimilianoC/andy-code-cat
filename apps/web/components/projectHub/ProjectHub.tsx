"use client";

/**
 * Project Hub (docs/specs/PROJECT_HUB_SPEC.md): one place for a project's facts, media, collected
 * data, analytics and brief. The workspace shows it as its PROGETTO tab; the library opens the same
 * component in a large dialog (ProjectHubDialog). Tabs and sub-tabs, no nested popups.
 */
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { BarChart3, Database, Euro, ExternalLink, FileText, Images, Info } from "lucide-react";
import { getToken } from "@/lib/token-store";
import { cn } from "@/lib/utils";
import { HubTabList } from "./HubTabList";
import { HubInfoTab, type HubProjectFacts } from "./HubInfoTab";
import { HubMediaTab } from "./HubMediaTab";
import { HubDataTab } from "./HubDataTab";
import { HubAnalyticsTab } from "./HubAnalyticsTab";
import { HubBriefTab } from "./HubBriefTab";
import { LiveRefreshControl, useLiveRefresh } from "@/components/ui/live-refresh";
import { HUB_TABS, resolveSubtab, type HubLocation, type HubTab } from "./projectHubNav";
import { HubSidebar } from "@/components/hub-v2/HubSidebar";
import { HubCostsTab } from "@/components/hub-v2/HubCostsTab";
import { ownerSiteLink } from "@/app/workspace/features/header/publishUrl";
import { Button } from "@/components/ui/button";

export interface ProjectHubProps {
    projectId: string;
    /** False while the hub is hidden: tabs fetch nothing. */
    active: boolean;
    location: HubLocation;
    onNavigate: (location: HubLocation) => void;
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

export function ProjectHub({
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
}: ProjectHubProps) {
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
    };
    const items = HUB_TABS.map((id) => ({ id, label: <>{icons[id]}{t(`hub.tabs.${id}`)}</> }));
    const ready = active && Boolean(token);

    // Refresh and live mode, shared by DATI and ANALYTICS (owner, 2026-12-01). Live is off by
    // default and only ticks while one of those tabs is shown.
    const refreshable = tab === "dati" || tab === "analytics" || tab === "costi";
    const { refreshKey, live, setLive, refresh, updatedAt } = useLiveRefresh(ready && refreshable);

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
                ) : (
                    <HubBriefTab projectId={projectId} token={token} active={ready} briefGuideQuestions={briefGuideQuestions} />
                )}
            </>
    );

    if (layout === "sidebar") {
        const siteHref = facts.publishedUrl ? ownerSiteLink(facts.publishedUrl) : null;
        const sectionTitle = tab === "dati" ? `${t("hubV2.nav.data")} · ${t(`hub.data.sub.${sub ?? "moduli"}`)}` : t(`hubV2.nav.${tab}`);
        return (
            <div className={cn("flex min-h-0 h-full min-w-0 flex-col bg-background text-foreground md:flex-row", className)}>
                <HubSidebar
                    projectId={projectId}
                    token={token}
                    title={title ?? projectName}
                    status={siteHref ? <span className="text-success">● {t("dashboardV2.card.online")}</span> : <span className="text-faint">{t("dashboardV2.card.draft")}</span>}
                    location={{ tab, sub }}
                    onNavigate={onNavigate}
                    panelId="hub-panel"
                    costLabel={facts.totalCostEur ? `€${facts.totalCostEur.toFixed(2)}` : undefined}
                />
                <div className="flex min-w-0 flex-1 flex-col">
                    <div className="flex h-12 shrink-0 items-center gap-3 border-0 border-b border-solid border-border px-4 md:h-14 md:pl-6 md:pr-20">
                        <h2 className="m-0 truncate text-title font-semibold">{sectionTitle}</h2>
                        <div className="ml-auto flex items-center gap-2">
                            {refreshable && ready ? <LiveRefreshControl live={live} onLiveChange={setLive} onRefresh={refresh} updatedAt={updatedAt} /> : null}
                            {siteHref ? (
                                <Button asChild variant="ghost" size="bar" className="text-muted-strong">
                                    <a href={siteHref} target="_blank" rel="noopener noreferrer" title={t("hubV2.openSiteTitle")}>
                                        <ExternalLink className="h-4 w-4" />
                                        <span className="hidden sm:inline">{t("hubV2.openSite")}</span>
                                    </a>
                                </Button>
                            ) : null}
                        </div>
                    </div>
                    <div id="hub-panel" className="flex min-h-0 flex-1 flex-col overflow-auto px-4 py-4 md:px-6 md:py-5">
                        {panel}
                    </div>
                </div>
            </div>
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
