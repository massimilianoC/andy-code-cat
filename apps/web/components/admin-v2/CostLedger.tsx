"use client";

import { useTranslation } from "react-i18next";
import type { AdminCostDashboardDto } from "@/lib/api/cost";

/**
 * Registro costi (moved from the classic overview's "Cost Ledger"): total with transactions,
 * provider, infra and platform markup; breakdown by type; the five most expensive projects.
 */
export function CostLedger({ dashboard }: { dashboard: AdminCostDashboardDto }) {
    const { t } = useTranslation();
    const { summary } = dashboard;
    const kpis = [
        { key: "total", value: summary.totalEur, sub: t("adminV2.costs.ledger.transactions", { count: summary.txCount }) },
        { key: "provider", value: summary.providerCostEur },
        { key: "infra", value: summary.infraCostEur },
        { key: "markup", value: summary.platformMarkupEur },
    ];
    return (
        <section className="flex flex-col gap-3">
            <div className="flex items-baseline gap-3">
                <h2 className="m-0 text-title-sm font-semibold">{t("adminV2.costs.ledger.title")}</h2>
                <span className="text-caption text-faint">{t("adminV2.costs.ledger.hint")}</span>
            </div>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {kpis.map((kpi) => (
                    <div key={kpi.key} className="rounded-lg border border-solid border-border-strong bg-card px-4 py-3">
                        <div className="text-caption font-medium uppercase tracking-wide text-faint">{t(`adminV2.costs.ledger.${kpi.key}`)}</div>
                        <div className="mt-1 text-title font-semibold tabular-nums">€ {kpi.value.toFixed(2)}</div>
                        {kpi.sub ? <div className="text-caption text-muted-foreground">{kpi.sub}</div> : null}
                    </div>
                ))}
            </div>
            <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
                <div className="overflow-hidden rounded-lg border border-solid border-border-strong bg-card">
                    <div className="border-0 border-b border-solid border-border px-4 py-2.5 text-caption font-semibold uppercase tracking-wide text-faint">
                        {t("adminV2.costs.ledger.byType")}
                    </div>
                    {dashboard.breakdown.length === 0 ? (
                        <p className="m-0 px-4 py-3 text-label text-muted-foreground">{t("adminV2.costs.ledger.empty")}</p>
                    ) : (
                        dashboard.breakdown.map((row) => (
                            <div key={row.resourceType} className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-3 border-0 border-b border-solid border-border px-4 py-2 text-label last:border-b-0">
                                <span className="font-mono text-foreground">{row.resourceType}</span>
                                <span className="text-right text-muted-foreground">{t("adminV2.costs.ledger.tx", { count: row.txCount })}</span>
                                <span className="min-w-[80px] text-right text-muted-foreground">{t("adminV2.costs.ledger.prov")} € {row.providerCostEur.toFixed(3)}</span>
                                <span className="min-w-[70px] text-right font-semibold tabular-nums text-foreground">€ {row.totalEur.toFixed(3)}</span>
                            </div>
                        ))
                    )}
                </div>
                <div className="overflow-hidden rounded-lg border border-solid border-border-strong bg-card">
                    <div className="border-0 border-b border-solid border-border px-4 py-2.5 text-caption font-semibold uppercase tracking-wide text-faint">
                        {t("adminV2.costs.ledger.topProjects")}
                    </div>
                    {dashboard.topProjects.length === 0 ? (
                        <p className="m-0 px-4 py-3 text-label text-muted-foreground">{t("adminV2.costs.ledger.empty")}</p>
                    ) : (
                        dashboard.topProjects.slice(0, 5).map((project) => (
                            <div key={project.projectId} className="flex items-center justify-between gap-3 border-0 border-b border-solid border-border px-4 py-2 text-label last:border-b-0">
                                <span className="truncate font-mono text-muted-foreground">{project.projectId}</span>
                                <span className="font-semibold tabular-nums text-foreground">€ {project.totalEur.toFixed(3)}</span>
                            </div>
                        ))
                    )}
                </div>
            </div>
        </section>
    );
}
