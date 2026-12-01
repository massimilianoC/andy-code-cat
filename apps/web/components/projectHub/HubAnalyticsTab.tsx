"use client";

import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import AiUsageSummaryPanel from "@/components/AiUsageSummaryPanel";
import { getProjectAiAnalytics, type AiUsageAnalyticsDto } from "@/lib/api/assets";
import { HubTabList } from "./HubTabList";
import { HubVisitsPanel } from "./HubVisitsPanel";
import { HUB_SUBTABS } from "./projectHubNav";

interface HubAnalyticsTabProps {
    projectId: string;
    token: string;
    active: boolean;
    sub: string;
    onSubChange: (sub: string) => void;
}

/**
 * ANALYTICS tab of the Project Hub: anonymous visits (A1) and AI costs. Runtime errors (A2) are
 * specified in docs/specs/PROJECT_HUB_SPEC.md §7 and not collected yet — the tab says so.
 */
export function HubAnalyticsTab({ projectId, token, active, sub, onSubChange }: HubAnalyticsTabProps) {
    const { t } = useTranslation();
    const [analytics, setAnalytics] = useState<AiUsageAnalyticsDto | null>(null);
    const [loading, setLoading] = useState(false);
    const items = HUB_SUBTABS.analytics.map((id) => ({ id, label: t(`hub.analytics.sub.${id}`) }));

    useEffect(() => {
        if (!active || !token || sub !== "costi") return;
        let live = true;
        setLoading(true);
        getProjectAiAnalytics(token, projectId)
            .then((next) => { if (live) setAnalytics(next); })
            .catch(() => {})
            .finally(() => { if (live) setLoading(false); });
        return () => { live = false; };
    }, [active, token, projectId, sub]);

    return (
        <div className="flex flex-col gap-3 min-h-0">
            <HubTabList items={items} selected={sub} onSelect={onSubChange} label={t("hub.analytics.subLabel")} idPrefix="hub-analytics" variant="pills" />
            <div id="hub-analytics-panel" role="tabpanel" aria-labelledby={`hub-analytics-tab-${sub}`}>
                {sub === "costi" ? (
                    <AiUsageSummaryPanel analytics={analytics} loading={loading} projectId={projectId} />
                ) : sub === "visite" ? (
                    <HubVisitsPanel projectId={projectId} token={token} active={active} />
                ) : (
                    <div className="rounded-md border border-dashed border-border p-6 space-y-2 max-w-2xl">
                        <p className="text-sm font-medium text-foreground">{t(`hub.analytics.${sub}.title`)}</p>
                        <p className="text-sm text-muted-foreground">{t(`hub.analytics.${sub}.planned`)}</p>
                    </div>
                )}
            </div>
        </div>
    );
}
