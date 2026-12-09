"use client";

import React, { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Activity, Coins, Eye } from "lucide-react";
import AiUsageSummaryPanel from "@/components/AiUsageSummaryPanel";
import { getProjectAiAnalytics, type AiUsageAnalyticsDto } from "@/lib/api/assets";
import { HubVisitsPanel } from "./HubVisitsPanel";
import { HubCard } from "./HubCard";
import { HubSiteEventsPanel } from "./HubSiteEventsPanel";

interface HubAnalyticsTabProps {
    projectId: string;
    token: string;
    active: boolean;
    /** The hub's shared Refresh / live mode. */
    refreshKey?: number;
    /**
     * A kiosk (KIOSK_MODE.md §11): its page's visits, then its own activity card in place of the
     * site's runtime events and AI costs (a kiosk's costs are in its Costi section).
     */
    kiosk?: { activity: ReactNode; visitsHint?: string };
}

/**
 * ANALYTICS tab of the Project Hub, one page (owner, 2026-12-01: no sub-tabs): anonymous visits
 * of the published site (A1), then the project's AI costs.
 */
export function HubAnalyticsTab({ projectId, token, active, refreshKey = 0, kiosk }: HubAnalyticsTabProps) {
    const { t } = useTranslation();
    const [analytics, setAnalytics] = useState<AiUsageAnalyticsDto | null>(null);
    const [loading, setLoading] = useState(false);
    const isKiosk = Boolean(kiosk);
    useEffect(() => {
        if (!active || !token || isKiosk) return;
        let live = true;
        setLoading(true);
        getProjectAiAnalytics(token, projectId)
            .then((next) => { if (live) setAnalytics(next); })
            .catch(() => {})
            .finally(() => { if (live) setLoading(false); });
        return () => { live = false; };
    }, [active, token, projectId, refreshKey, isKiosk]);

    const visits = (
        <HubCard id="hub-analytics-visits" title={t("hub.analytics.visitsTitle")} description={kiosk?.visitsHint} icon={<Eye className="w-4 h-4" />}>
            <HubVisitsPanel projectId={projectId} token={token} active={active} refreshKey={refreshKey} />
        </HubCard>
    );
    if (kiosk) {
        return (
            <div className="space-y-5">
                {visits}
                {kiosk.activity}
            </div>
        );
    }
    return (
        <div className="space-y-5">
            {visits}
            <HubCard id="hub-analytics-events" title={t("hub.events.title")} description={t("hub.events.hint")} icon={<Activity className="w-4 h-4" />}>
                <HubSiteEventsPanel projectId={projectId} token={token} active={active} refreshKey={refreshKey} />
            </HubCard>
            <HubCard id="hub-analytics-costs" title={t("hub.analytics.costsTitle")} icon={<Coins className="w-4 h-4" />}>
                <AiUsageSummaryPanel analytics={analytics} loading={loading} projectId={projectId} />
            </HubCard>
        </div>
    );
}
