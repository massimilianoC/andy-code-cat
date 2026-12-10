"use client";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRight, Coins, Eye, Globe, Inbox, Sparkles, Wallet } from "lucide-react";
import type { MyCreditsDto } from "@andy-code-cat/contracts";
import { Button } from "@/components/ui/button";
import { getMyUsage, type MyUsageDto } from "@/lib/api/admin";
import { getMyCredits } from "@/lib/api/credits";
import { formatCredits } from "@/lib/credits";
import { formatEur } from "./format";

/**
 * Recap of the user's consumption before the projects (UI_DESIGN_SYSTEM.md §5 KpiStrip): a few
 * figures at a glance; a click opens the full "Consumi" tab (UsageDashboard). Hidden if the
 * figures cannot be loaded.
 */
export function KpiStrip({ token, onOpen }: { token: string; onOpen: () => void }) {
    const { t, i18n } = useTranslation();
    const [usage, setUsage] = useState<MyUsageDto | null>(null);
    const [failed, setFailed] = useState(false);
    const [credits, setCredits] = useState<MyCreditsDto | null>(null);

    useEffect(() => {
        let live = true;
        getMyUsage(token).then((data) => { if (live) setUsage(data); }).catch(() => { if (live) setFailed(true); });
        // Only a prepaid account has a balance; a failure leaves the strip as it was before credits.
        getMyCredits(token).then((data) => { if (live) setCredits(data); }).catch(() => undefined);
        return () => { live = false; };
    }, [token]);

    if (failed) return null;
    const number = (n: number) => n.toLocaleString(i18n.language || undefined);
    const items = usage
        ? [
            ...(credits?.mode === "prepaid" && credits.balanceMicroCredits !== undefined
                ? [{ icon: Wallet, label: t("dashboardV2.kpi.serviceCredits"), value: formatCredits(credits.balanceMicroCredits, i18n.language || undefined) }]
                : []),
            { icon: Coins, label: t("dashboardV2.kpi.spend30"), value: formatEur(usage.activity.window.totalCost) },
            { icon: Sparkles, label: t("dashboardV2.kpi.generations30"), value: number(usage.activity.window.runs) },
            ...(usage.siteVisits ? [{ icon: Eye, label: t("dashboardV2.kpi.visits30"), value: number(usage.siteVisits.total) }] : []),
            { icon: Globe, label: t("dashboardV2.kpi.liveSites"), value: `${number(usage.counts.liveSites)} / ${number(usage.counts.projects)}` },
            { icon: Inbox, label: t("dashboardV2.kpi.submissions"), value: number(usage.counts.formSubmissions) },
        ]
        : [];

    return (
        <Button
            type="button"
            variant="outline"
            className="mb-6 flex h-auto w-full items-stretch justify-start gap-0 overflow-hidden rounded-xl border-border-strong bg-card p-0 text-left hover:bg-surface-2"
            onClick={onOpen}
            aria-label={t("dashboardV2.kpi.open")}
        >
            {usage ? (
                items.map(({ icon: Icon, label, value }) => (
                    <span key={label} className="flex min-w-0 flex-1 flex-col gap-0.5 border-0 border-r border-solid border-border px-4 py-3">
                        <span className="flex items-center gap-1.5 truncate text-caption text-faint">
                            <Icon className="h-3.5 w-3.5 text-primary" />
                            {label}
                        </span>
                        <span className="truncate text-title font-semibold tabular-nums text-foreground">{value}</span>
                    </span>
                ))
            ) : (
                <span className="h-16 flex-1 animate-pulse bg-surface-2" aria-busy="true" />
            )}
            <span className="flex shrink-0 items-center gap-1 px-4 text-label text-primary">
                {t("dashboardV2.kpi.details")}
                <ChevronRight className="h-4 w-4" />
            </span>
        </Button>
    );
}
