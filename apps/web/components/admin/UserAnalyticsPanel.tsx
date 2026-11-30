"use client";

import { useEffect, useState } from "react";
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
            .catch((e: unknown) => { if (!cancelled) setError(e instanceof Error ? e.message : "Failed to load analytics"); })
            .finally(() => { if (!cancelled) setLoading(false); });
        return () => { cancelled = true; };
    }, [userId]);

    if (error) return <p className="text-sm text-destructive">{error}</p>;
    if (loading && !data) return <p className="text-sm text-muted-foreground">Loading analytics…</p>;
    if (!data) return null;

    const { activity, counts } = data;
    const runs = Object.entries(counts.backgroundRuns).sort(([a], [b]) => a.localeCompare(b));

    return (
        <div className="space-y-4">
            <Card>
                <CardHeader className="pb-2">
                    <CardTitle className="text-sm">Overview</CardTitle>
                </CardHeader>
                <CardContent className="grid grid-cols-2 gap-2">
                    <Stat label="Total cost" value={money(data.totals.totalCost)} hint={`LLM ${money(data.totals.llmCost)} · images ${money(data.totals.imageCost)}`} />
                    <Stat label="Tokens (journal)" value={tokens(data.totals.totalTokens)} hint={`lifetime counter ${tokens(data.tokensConsumedLifetime)}`} />
                    <Stat label="Generations" value={String(data.totals.llmRuns)} hint={`${activity.failedRuns} failed`} />
                    <Stat label={`Last ${activity.windowDays} days`} value={money(activity.window.totalCost)} hint={`${activity.window.runs} generations · ${tokens(activity.window.totalTokens)} tokens`} />
                    <Stat label="Projects" value={String(counts.projects)} hint={`${counts.liveSites} live`} />
                    <Stat label="Form submissions" value={String(counts.formSubmissions)} />
                    <Stat label="First activity" value={date(activity.firstAt)} />
                    <Stat label="Last activity" value={date(activity.lastAt)} />
                </CardContent>
                {runs.length > 0 ? (
                    <CardContent className="flex flex-wrap items-center gap-1 pt-0 text-xs">
                        <span className="text-muted-foreground">Background runs:</span>
                        {runs.map(([status, count]) => (
                            <Badge key={status} variant={status === "failed" ? "destructive" : "secondary"}>{status} {count}</Badge>
                        ))}
                    </CardContent>
                ) : null}
            </Card>

            <AiUsageSummaryPanel title="AI usage" subtitle="All projects of this user, deleted ones included." analytics={data} />

            <Card>
                <CardHeader className="pb-2">
                    <CardTitle className="text-sm">By month (UTC)</CardTitle>
                </CardHeader>
                <CardContent>
                    {activity.byMonth.length === 0 ? (
                        <p className="text-xs text-muted-foreground">No generations yet.</p>
                    ) : (
                        <table className="w-full text-xs">
                            <thead className="text-muted-foreground">
                                <tr><th className="text-left font-normal">Month</th><th className="text-right font-normal">Gen.</th><th className="text-right font-normal">Failed</th><th className="text-right font-normal">Tokens</th><th className="text-right font-normal">LLM cost</th></tr>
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
                    <CardTitle className="text-sm">By project</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                    {activity.byProject.length === 0 ? (
                        <p className="text-xs text-muted-foreground">No projects.</p>
                    ) : activity.byProject.map((row) => (
                        <div key={row.projectId} className="rounded-md border p-2 text-xs">
                            <div className="flex items-center justify-between gap-2">
                                {row.projectName ? (
                                    <span className="truncate font-medium" title={row.projectId}>{row.projectName}</span>
                                ) : (
                                    <span className="truncate italic text-muted-foreground">deleted project</span>
                                )}
                                <span className="font-mono">{money(row.totalCost)}</span>
                            </div>
                            <div className="mt-1 flex flex-wrap gap-x-3 text-muted-foreground">
                                <span>{row.runs} gen.{row.failedRuns ? ` · ${row.failedRuns} failed` : ""}</span>
                                <span>{tokens(row.totalTokens)} tokens</span>
                                {row.imageCost > 0 ? <span>images {money(row.imageCost)}</span> : null}
                                {row.formSubmissions > 0 ? <span>{row.formSubmissions} submissions</span> : null}
                                {row.live ? <Badge variant="secondary" className="h-4 px-1 text-[10px]">live</Badge> : null}
                                {row.lastAt ? <span>last {date(row.lastAt)}</span> : null}
                            </div>
                        </div>
                    ))}
                </CardContent>
            </Card>
        </div>
    );
}
