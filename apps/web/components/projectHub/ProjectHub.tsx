"use client";

/**
 * Project Hub (docs/specs/PROJECT_HUB_SPEC.md): one place for a project's facts, media, collected
 * data, analytics and brief. The workspace shows it as its PROGETTO tab; the library opens the same
 * component in a large dialog (ProjectHubDialog). Tabs and sub-tabs, no nested popups.
 */
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { BarChart3, Database, FileText, Images, Info } from "lucide-react";
import { getToken } from "@/lib/token-store";
import { cn } from "@/lib/utils";
import { HubTabList } from "./HubTabList";
import { HubInfoTab, type HubProjectFacts } from "./HubInfoTab";
import { HubMediaTab } from "./HubMediaTab";
import { HubDataTab } from "./HubDataTab";
import { HubAnalyticsTab } from "./HubAnalyticsTab";
import { HubBriefTab } from "./HubBriefTab";
import { HUB_TABS, resolveSubtab, type HubLocation, type HubTab } from "./projectHubNav";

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
    className?: string;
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
    className,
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
    };
    const items = HUB_TABS.map((id) => ({ id, label: <>{icons[id]}{t(`hub.tabs.${id}`)}</> }));
    const ready = active && Boolean(token);

    return (
        <div className={cn("flex flex-col min-h-0 h-full bg-background text-foreground", className)}>
            <div className="shrink-0 px-4 py-3 border-b border-border bg-card/40">
                <HubTabList
                    items={items}
                    selected={tab}
                    onSelect={(id) => go(id as HubTab)}
                    label={t("hub.tabsLabel")}
                    idPrefix="hub"
                    variant="segmented"
                />
            </div>
            <div id="hub-panel" role="tabpanel" aria-labelledby={`hub-tab-${tab}`} className="flex-1 min-h-0 overflow-auto p-4 sm:p-5 flex flex-col">
                {!token ? (
                    <p className="text-sm text-muted-foreground py-8 text-center">{t("config.loading")}</p>
                ) : tab === "info" ? (
                    <HubInfoTab projectId={projectId} token={token} active={ready} projectName={projectName} onRename={onRename} facts={facts} onNavigate={onNavigate} onCoverChanged={onCoverChanged} />
                ) : tab === "media" ? (
                    <HubMediaTab projectId={projectId} token={token} active={ready} onAssetsChanged={onAssetsChanged} />
                ) : tab === "dati" ? (
                    <HubDataTab projectId={projectId} token={token} active={ready} sub={sub ?? "moduli"} onSubChange={(next) => go("dati", next)} onExportZip={onExportZip} />
                ) : tab === "analytics" ? (
                    <HubAnalyticsTab projectId={projectId} token={token} active={ready} sub={sub ?? "visite"} onSubChange={(next) => go("analytics", next)} />
                ) : (
                    <HubBriefTab projectId={projectId} token={token} active={ready} briefGuideQuestions={briefGuideQuestions} />
                )}
            </div>
        </div>
    );
}

export type { HubProjectFacts };
