"use client";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import AiUsageSummaryPanel from "@/components/AiUsageSummaryPanel";
import { getToken } from "@/lib/token-store";
import { getAdminUserAnalytics, type AdminUserAnalyticsDto } from "@/lib/api/admin";

function money(amount: number): string {
    if (amount <= 0) return "€0.00";
    if (amount < 0.01) return `€${amount.toFixed(4)}`;
    if (amount < 1) return `€${amount.toFixed(3)}`;
    return `€${amount.toFixed(2)}`;
}

function tokens(value: number): string {
    if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
    if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
    return String(value);
}

function date(value: string | undefined): string {
    return value ? new Date(value).toLocaleString() : "—";
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
    return (
        <div className="rounded-md border p-2">
            <div className="text-[11px] text-muted-foreground">{label}</div>
            <div className="font-mono text-sm font-medium">{value}</div>
            {hint ? <div className="text-[11px] text-muted-foreground">{hint}</div> : null}
        </div>
    );
}

/** Superadmin → Users → Analytics: everything one account spent and produced, across its projects. */
export default function UserAnalyticsPanel({ userId }: { userId: string }) {
    const { t } = useTranslation();
    const [data, setData] = useState<AdminUserAnalyticsDto | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        const token = getToken();
        if (!token) return;
        let cancelled = false;
        setLoading(true);
        setError(null);
        getAdminUserAnalytics(token, userId)
            .then((next) => { if (!cancelled) setData(next); })
            .catch((e: unknown) => { if (!cancelled) setError(e instanceof Error ? e.message : t("adminPages.users.analytics.loadFailed")); })
            .finally(() => { if (!cancelled) setLoading(false); });
        return () => { cancelled = true; };
    }, [userId]);

    if (error) return <p className="text-sm text-destructive">{error}</p>;
    if (loading && !data) return <p className="text-sm text-muted-foreground">{t("adminPages.users.analytics.loading")}</p>;
    if (!data) return null;

    const { activity, counts } = data;
    const runs = Object.entries(counts.backgroundRuns).sort(([a], [b]) => a.localeCompare(b));

    return (
        <div className="space-y-4">
            <Card>
                <CardHeader className="pb-2">
                    <CardTitle className="text-sm">{t("adminPages.users.analytics.overview")}</CardTitle>
                </CardHeader>
                <CardContent className="grid grid-cols-2 gap-2">
                    <Stat label={t("adminPages.users.analytics.totalCost")} value={money(data.totals.totalCost)} hint={t("adminPages.users.analytics.costHint", { llm: money(data.totals.llmCost), images: money(data.totals.imageCost) })} />
                    <Stat label={t("adminPages.users.analytics.tokens")} value={tokens(data.totals.totalTokens)} hint={t("adminPages.users.analytics.lifetimeHint", { value: tokens(data.tokensConsumedLifetime) })} />
                    <Stat label={t("adminPages.users.analytics.generations")} value={String(data.totals.llmRuns)} hint={t("adminPages.users.analytics.failed", { count: activity.failedRuns })} />
                    <Stat label={t("adminPages.users.analytics.lastDays", { count: activity.windowDays })} value={money(activity.window.totalCost)} hint={t("adminPages.users.analytics.windowHint", { count: activity.window.runs, tokens: tokens(activity.window.totalTokens) })} />
                    <Stat label={t("adminPages.users.analytics.projects")} value={String(counts.projects)} hint={t("adminPages.users.analytics.liveHint", { count: counts.liveSites })} />
                    <Stat label={t("adminPages.users.analytics.forms")} value={String(counts.formSubmissions)} />
                    <Stat label={t("adminPages.users.analytics.firstActivity")} value={date(activity.firstAt)} />
                    <Stat label={t("adminPages.users.analytics.lastActivity")} value={date(activity.lastAt)} />
                </CardContent>
                {runs.length > 0 ? (
                    <CardContent className="flex flex-wrap items-center gap-1 pt-0 text-xs">
                        <span className="text-muted-foreground">{t("adminPages.users.analytics.runs")}</span>
                        {runs.map(([status, count]) => (
                            <Badge key={status} variant={status === "failed" ? "destructive" : "secondary"}>{t(`adminPages.users.analytics.runStatus.${status}`, { defaultValue: status })} {count}</Badge>
                        ))}
                    </CardContent>
                ) : null}
            </Card>

            <AiUsageSummaryPanel title={t("adminPages.users.analytics.aiTitle")} subtitle={t("adminPages.users.analytics.aiSubtitle")} analytics={data} />

            <Card>
                <CardHeader className="pb-2">
                    <CardTitle className="text-sm">{t("adminPages.users.analytics.byMonth")}</CardTitle>
                </CardHeader>
                <CardContent>
                    {activity.byMonth.length === 0 ? (
                        <p className="text-xs text-muted-foreground">{t("adminPages.users.analytics.noGenerations")}</p>
                    ) : (
                        <table className="w-full text-xs">
                            <thead className="text-muted-foreground">
                                <tr><th className="text-left font-normal">{t("adminPages.users.analytics.month")}</th><th className="text-right font-normal">{t("adminPages.users.analytics.gen")}</th><th className="text-right font-normal">{t("adminPages.users.analytics.failedCol")}</th><th className="text-right font-normal">{t("adminPages.users.analytics.tokensCol")}</th><th className="text-right font-normal">{t("adminPages.users.analytics.llmCost")}</th></tr>
                            </thead>
                            <tbody className="font-mono">
                                {[...activity.byMonth].reverse().map((row) => (
                                    <tr key={row.month}>
                                        <td>{row.month}</td>
                                        <td className="text-right">{row.runs}</td>
                                        <td className="text-right">{row.failedRuns}</td>
                                        <td className="text-right">{tokens(row.totalTokens)}</td>
                                        <td className="text-right">{money(row.totalCost)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                </CardContent>
            </Card>

            <Card>
                <CardHeader className="pb-2">
                    <CardTitle className="text-sm">{t("adminPages.users.analytics.byProject")}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                    {activity.byProject.length === 0 ? (
                        <p className="text-xs text-muted-foreground">{t("adminPages.common.noProjects")}</p>
                    ) : activity.byProject.map((row) => (
                        <div key={row.projectId} className="rounded-md border p-2 text-xs">
                            <div className="flex items-center justify-between gap-2">
                                {row.projectName ? (
                                    <span className="truncate font-medium" title={row.projectId}>{row.projectName}</span>
                                ) : (
                                    <span className="truncate italic text-muted-foreground">{t("adminPages.users.analytics.deletedProject")}</span>
                                )}
                                <span className="font-mono">{money(row.totalCost)}</span>
                            </div>
                            <div className="mt-1 flex flex-wrap gap-x-3 text-muted-foreground">
                                <span>{t("adminPages.users.analytics.rowGen", { count: row.runs })}{row.failedRuns ? t("adminPages.users.analytics.rowFailed", { count: row.failedRuns }) : ""}</span>
                                <span>{t("adminPages.users.analytics.rowTokens", { tokens: tokens(row.totalTokens) })}</span>
                                {row.imageCost > 0 ? <span>{t("adminPages.users.analytics.rowImages", { cost: money(row.imageCost) })}</span> : null}
                                {row.formSubmissions > 0 ? <span>{t("adminPages.users.analytics.rowSubmissions", { count: row.formSubmissions })}</span> : null}
                                {row.live ? <Badge variant="secondary" className="h-4 px-1 text-[10px]">{t("adminPages.users.analytics.live")}</Badge> : null}
                                {row.lastAt ? <span>{t("adminPages.users.analytics.rowLast", { date: date(row.lastAt) })}</span> : null}
                            </div>
                        </div>
                    ))}
                </CardContent>
            </Card>
        </div>
    );
}
