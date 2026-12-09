"use client";

import Link from "next/link";
import type { ComponentType } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Ban, ChevronRight, Euro, FolderKanban, Globe, Hourglass, ImageOff, KeyRound, Mail, MailWarning, Users, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import AiUsageSummaryPanel from "@/components/AiUsageSummaryPanel";
import type { PlatformStatsDto } from "@/lib/api/admin";
import type { AiUsageAnalyticsDto } from "@/lib/api/assets";
import type { AdminCostDashboardDto } from "@/lib/api/cost";
import { cn } from "@/lib/utils";
import { buildWatchItems, COST_PERIODS, type CostPeriod, type WatchInput, type WatchKey } from "./overviewWatch";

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
 * the classic overview), the role distribution and "Da guardare" (things that need a look, from
 * the existing APIs only). The cost period applies to the cost ledger, the only source with a date
 * range. The quick-access cards of the classic overview are not repeated: the sidebar, the find box
 * and ⌘K reach every section.
 */
export function AdminOverview({
    stats,
    aiAnalytics,
    costDashboard,
    loading,
    costPeriod = "all",
    onCostPeriod,
    watch,
}: {
    stats: PlatformStatsDto;
    aiAnalytics: AiUsageAnalyticsDto | null;
    costDashboard: AdminCostDashboardDto | null;
    loading: boolean;
    costPeriod?: CostPeriod;
    onCostPeriod?: (period: CostPeriod) => void;
    /** Null while the sources load. */
    watch?: WatchInput | null;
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
            sub: costPeriod === "all"
                ? t("adminV2.overview.kpi.costSub", { count: costDashboard.summary.txCount })
                : t("adminV2.overview.kpi.costSubPeriod", { count: costDashboard.summary.txCount, period: t(`adminV2.overview.period.${costPeriod}`) }),
            href: "/admin/costs",
        });
    }

    const roles = Object.entries(stats.usersByRole);

    return (
        <div className="flex max-w-[1400px] flex-col gap-6">
            {onCostPeriod ? (
                <div className="-mb-3 flex items-center justify-end gap-2">
                    <span className="text-caption text-faint">{t("adminV2.overview.period.label")}</span>
                    <div role="group" aria-label={t("adminV2.overview.period.label")} className="flex rounded-md border border-solid border-border-strong bg-card p-0.5">
                        {COST_PERIODS.map((period) => (
                            <Button
                                key={period}
                                type="button"
                                size="xs"
                                variant="ghost"
                                aria-pressed={costPeriod === period}
                                className={cn("h-6 px-2.5", costPeriod === period ? "bg-surface-3 text-foreground" : "bg-transparent text-muted-strong")}
                                onClick={() => onCostPeriod(period)}
                            >
                                {t(`adminV2.overview.period.${period}`)}
                            </Button>
                        ))}
                    </div>
                </div>
            ) : null}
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

            {watch !== undefined ? <WatchBox input={watch} /> : null}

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

const WATCH_ICON: Record<WatchKey, ComponentType<{ className?: string }>> = {
    keys: KeyRound,
    emails: Mail,
    emailCritical: MailWarning,
    emailCap: Hourglass,
    users: Ban,
    sites: AlertTriangle,
    images: ImageOff,
};

/** "Da guardare": each line says what and how many, and opens the section where it is handled. */
function WatchBox({ input }: { input: WatchInput | null }) {
    const { t } = useTranslation();
    const items = input ? buildWatchItems(input) : null;
    return (
        <section className="rounded-lg border border-solid border-border-strong bg-card px-4 py-3">
            <h2 className="m-0 mb-2 text-caption font-semibold uppercase tracking-wide text-faint">{t("adminV2.overview.watch.title")}</h2>
            {items === null ? (
                <p className="m-0 text-label text-muted-foreground">{t("adminV2.loading")}</p>
            ) : items.length === 0 ? (
                <p className="m-0 text-label text-muted-foreground">{t("adminV2.overview.watch.none")}</p>
            ) : (
                <ul className="m-0 flex list-none flex-col gap-1 p-0">
                    {items.map((item) => {
                        const Icon = WATCH_ICON[item.key];
                        const text = t(`adminV2.overview.watch.${item.key}`, {
                            count: item.count,
                            shown: item.more ? t("adminV2.overview.watch.atLeast", { count: item.count }) : String(item.count),
                            names: item.names?.join(", ") ?? "",
                        });
                        const body = (
                            <>
                                <Icon className="h-4 w-4 shrink-0 text-warning" />
                                <span className="flex-1">{text}</span>
                                {item.href ? <ChevronRight className="h-4 w-4 shrink-0 text-faint" /> : null}
                            </>
                        );
                        return (
                            <li key={item.key}>
                                {item.href ? (
                                    <Link href={item.href} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-label text-foreground no-underline hover:bg-surface-2">
                                        {body}
                                    </Link>
                                ) : (
                                    <div className="flex items-center gap-2 px-2 py-1.5 text-label text-foreground">{body}</div>
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}
        </section>
    );
}
