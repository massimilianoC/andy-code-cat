"use client";

import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Activity, Coins, Eye, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import AiUsageSummaryPanel from "@/components/AiUsageSummaryPanel";
import { getProjectAiAnalytics, type AiUsageAnalyticsDto } from "@/lib/api/assets";
import { HubVisitsPanel } from "./HubVisitsPanel";
import { HubCard } from "./HubCard";
import { HubSiteEventsPanel } from "./HubSiteEventsPanel";

interface HubAnalyticsTabProps {
    projectId: string;
    token: string;
    active: boolean;
}

/**
 * ANALYTICS tab of the Project Hub, one page (owner, 2026-12-01: no sub-tabs): anonymous visits
 * of the published site (A1), then the project's AI costs.
 */
export function HubAnalyticsTab({ projectId, token, active }: HubAnalyticsTabProps) {
    const { t, i18n } = useTranslation();
    const [analytics, setAnalytics] = useState<AiUsageAnalyticsDto | null>(null);
    const [loading, setLoading] = useState(false);
    // Manual refresh, and an opt-in live mode (off by default): every 15 s, the server's flush period.
    const [refreshKey, setRefreshKey] = useState(0);
    const [live, setLive] = useState(false);
    const [updatedAt, setUpdatedAt] = useState(() => new Date());
    const refresh = () => { setRefreshKey((n) => n + 1); setUpdatedAt(new Date()); };
    useEffect(() => {
        if (!live || !active) return;
        const timer = setInterval(() => { setRefreshKey((n) => n + 1); setUpdatedAt(new Date()); }, 15_000);
        return () => clearInterval(timer);
    }, [live, active]);

    useEffect(() => {
        if (!active || !token) return;
        let live = true;
        setLoading(true);
        getProjectAiAnalytics(token, projectId)
            .then((next) => { if (live) setAnalytics(next); })
            .catch(() => {})
            .finally(() => { if (live) setLoading(false); });
        return () => { live = false; };
    }, [active, token, projectId, refreshKey]);

    return (
        <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-end gap-3 text-sm">
                <span className="text-xs text-muted-foreground tabular-nums">{t("hub.analytics.updatedAt", { time: updatedAt.toLocaleTimeString(i18n.language || undefined) })}</span>
                <label className="inline-flex items-center gap-2 cursor-pointer text-foreground">
                    <input type="checkbox" className="w-4 h-4 accent-primary cursor-pointer" checked={live} onChange={(event) => setLive(event.target.checked)} />
                    {t("hub.analytics.live")}
                    {live ? <span className="inline-block w-2 h-2 rounded-full bg-emerald-400 animate-pulse" aria-hidden="true" /> : null}
                </label>
                <Button variant="outline" size="sm" className="gap-1.5" onClick={refresh}>
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />{t("hub.analytics.refresh")}
                </Button>
            </div>
            <HubCard id="hub-analytics-visits" title={t("hub.analytics.visitsTitle")} icon={<Eye className="w-4 h-4" />}>
                <HubVisitsPanel projectId={projectId} token={token} active={active} refreshKey={refreshKey} />
            </HubCard>
            <HubCard id="hub-analytics-events" title={t("hub.events.title")} description={t("hub.events.hint")} icon={<Activity className="w-4 h-4" />}>
                <HubSiteEventsPanel projectId={projectId} token={token} active={active} refreshKey={refreshKey} />
            </HubCard>
            <HubCard id="hub-analytics-costs" title={t("hub.analytics.costsTitle")} icon={<Coins className="w-4 h-4" />}>
                <AiUsageSummaryPanel analytics={analytics} loading={loading} projectId={projectId} />
            </HubCard>
        </div>
    );
}
