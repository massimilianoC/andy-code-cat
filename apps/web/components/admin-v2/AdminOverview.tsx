"use client";

import Link from "next/link";
import type { ComponentType } from "react";
import { useTranslation } from "react-i18next";
import { Ban, Euro, FolderKanban, Globe, Users, Zap } from "lucide-react";
import AiUsageSummaryPanel from "@/components/AiUsageSummaryPanel";
import type { PlatformStatsDto } from "@/lib/api/admin";
import type { AiUsageAnalyticsDto } from "@/lib/api/assets";
import type { AdminCostDashboardDto } from "@/lib/api/cost";
import { cn } from "@/lib/utils";

interface Kpi {
    key: string;
    icon: ComponentType<{ className?: string }>;
    value: string;
    sub: string;
    href?: string;
    tone?: "bad" | "ok";
}

function KpiTile({ kpi, label }: { kpi: Kpi; label: string }) {
    const Icon = kpi.icon;
    const body = (
        <>
            <div className="flex items-center gap-1.5 text-caption font-medium uppercase tracking-wide text-faint">
                <Icon className="h-3.5 w-3.5" />
                {label}
            </div>
            <div
                className={cn(
                    "mt-1 text-title font-semibold tabular-nums",
                    kpi.tone === "bad" ? "text-destructive" : kpi.tone === "ok" ? "text-success" : "text-foreground",
                )}
            >
                {kpi.value}
            </div>
            <div className="text-caption text-muted-foreground">{kpi.sub}</div>
        </>
    );
    const box = cn(
        "block rounded-lg border border-solid bg-card px-4 py-3 no-underline transition-colors",
        kpi.tone === "bad" ? "border-destructive/50" : "border-border-strong",
    );
    return kpi.href ? (
        <Link href={kpi.href} className={cn(box, "text-foreground hover:border-primary/60 hover:bg-surface-2")}>
            {body}
        </Link>
    ) : (
        <div className={box}>{body}</div>
    );
}

/**
 * Panoramica of the new console: one row of clickable KPI tiles (the full cost ledger lives in
 * Costi e tariffe; here only its total, linked), the platform AI usage panel (same component as
 * the classic overview) and the role distribution. The quick-access cards of the classic overview
 * are not repeated: the sidebar and the find box reach every section.
 */
export function AdminOverview({
    stats,
    aiAnalytics,
    costDashboard,
    loading,
}: {
    stats: PlatformStatsDto;
    aiAnalytics: AiUsageAnalyticsDto | null;
    costDashboard: AdminCostDashboardDto | null;
    loading: boolean;
}) {
    const { t } = useTranslation();
    const tokens = stats.totalTokensConsumedLifetime ?? 0;
    const kpis: Kpi[] = [
        { key: "users", icon: Users, value: stats.totalUsers.toLocaleString(), sub: t("adminV2.overview.kpi.usersSub"), href: "/admin/users" },
        {
            key: "blocked",
            icon: Ban,
            value: stats.blockedUsers.toLocaleString(),
            sub: stats.blockedUsers > 0 ? t("adminV2.overview.kpi.blockedAttention") : t("adminV2.overview.kpi.blockedClear"),
            href: "/admin/users?blocked=true",
            tone: stats.blockedUsers > 0 ? "bad" : undefined,
        },
        { key: "projects", icon: FolderKanban, value: (stats.totalProjects ?? 0).toLocaleString(), sub: t("adminV2.overview.kpi.projectsSub"), href: "/admin/projects" },
        { key: "live", icon: Globe, value: stats.totalLiveDeployments.toLocaleString(), sub: t("adminV2.overview.kpi.liveSub"), href: "/admin/projects", tone: "ok" },
        { key: "tokens", icon: Zap, value: tokens >= 1_000_000 ? `${(tokens / 1_000_000).toFixed(1)}M` : `${(tokens / 1000).toFixed(1)}K`, sub: t("adminV2.overview.kpi.tokensSub") },
    ];
    if (costDashboard) {
        kpis.push({
            key: "cost",
            icon: Euro,
            value: `€ ${costDashboard.summary.totalEur.toFixed(2)}`,
            sub: t("adminV2.overview.kpi.costSub", { count: costDashboard.summary.txCount }),
            href: "/admin/costs",
        });
    }

    const roles = Object.entries(stats.usersByRole);

    return (
        <div className="flex max-w-[1400px] flex-col gap-6">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
                {kpis.map((kpi) => (
                    <KpiTile key={kpi.key} kpi={kpi} label={t(`adminV2.overview.kpi.${kpi.key}`)} />
                ))}
            </div>

            <AiUsageSummaryPanel
                title={t("adminV2.overview.aiTitle")}
                subtitle={t("adminV2.overview.aiSubtitle")}
                analytics={aiAnalytics}
                loading={loading}
            />

            <section className="rounded-lg border border-solid border-border-strong bg-card px-4 py-3">
                <h2 className="m-0 mb-2 text-caption font-semibold uppercase tracking-wide text-faint">{t("adminV2.overview.roles")}</h2>
                <div className="flex flex-wrap gap-2">
                    {roles.map(([role, count], index) => (
                        <span key={role} className="flex items-center gap-2 rounded-md bg-surface-2 px-2.5 py-1 text-label">
                            <span
                                className={cn("h-2 w-2 rounded-full", role === "superadmin" ? "bg-primary" : index % 2 ? "bg-section-info" : "bg-section-data")}
                                aria-hidden
                            />
                            <span className="text-muted-strong">{role}</span>
                            <span className="font-semibold tabular-nums text-foreground">{Number(count).toLocaleString()}</span>
                        </span>
                    ))}
                </div>
            </section>
        </div>
    );
}
