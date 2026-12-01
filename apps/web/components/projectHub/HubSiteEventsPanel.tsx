"use client";

import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { SiteEventsReportDto } from "@andy-code-cat/contracts";
import { getSiteEvents } from "@/lib/api/projectData";

/**
 * What the published page reports through the analytics runtime module (A1b/A2): page views of
 * multi-page sites, form outcomes and JavaScript errors, last 30 days. Compact by design.
 */
export function HubSiteEventsPanel({ projectId, token, active, refreshKey = 0 }: { projectId: string; token: string; active: boolean; refreshKey?: number }) {
    const { t, i18n } = useTranslation();
    const [report, setReport] = useState<SiteEventsReportDto | null>(null);

    useEffect(() => {
        if (!active || !token) return;
        let live = true;
        getSiteEvents(token, projectId).then((next) => { if (live) setReport(next); }).catch(() => {});
        return () => { live = false; };
    }, [active, token, projectId, refreshKey]);

    if (!report) return null;
    const number = (n: number) => n.toLocaleString(i18n.language || undefined);
    const topPage = report.pages[0]?.views ?? 0;
    const empty = report.pages.length === 0 && report.errors.length === 0 && report.forms.stored + report.forms.failed === 0;
    if (empty) return <p className="text-sm text-muted-foreground">{t("hub.events.empty")}</p>;

    return (
        <div className="grid gap-4 lg:grid-cols-3">
            <section aria-labelledby="hub-events-pages" className="space-y-2 min-w-0">
                <h4 id="hub-events-pages" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("hub.events.pages")}</h4>
                {report.pages.length === 0 ? <p className="text-sm text-muted-foreground">{t("hub.events.noPages")}</p> : (
                    <ul className="space-y-1.5 list-none p-0 m-0">
                        {report.pages.slice(0, 8).map((row) => (
                            <li key={row.page}>
                                <span className="flex justify-between gap-2 text-sm"><span className="truncate text-foreground">#{row.page}</span><span className="tabular-nums text-muted-foreground">{number(row.views)}</span></span>
                                <span className="mt-0.5 block h-1.5 rounded-full bg-muted/70 overflow-hidden" aria-hidden="true">
                                    <span className="block h-full rounded-full bg-primary" style={{ width: `${Math.max(4, (row.views / (topPage || 1)) * 100)}%` }} />
                                </span>
                            </li>
                        ))}
                    </ul>
                )}
            </section>
            <section aria-labelledby="hub-events-forms" className="space-y-2 min-w-0">
                <h4 id="hub-events-forms" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("hub.events.forms")}</h4>
                <div className="flex gap-3">
                    <div className="rounded-xl bg-muted/40 px-3 py-2"><div className="text-xs text-muted-foreground">{t("hub.events.stored")}</div><div className="text-xl font-semibold tabular-nums text-foreground">{number(report.forms.stored)}</div></div>
                    <div className="rounded-xl bg-muted/40 px-3 py-2"><div className="text-xs text-muted-foreground">{t("hub.events.failed")}</div><div className={report.forms.failed > 0 ? "text-xl font-semibold tabular-nums text-red-400" : "text-xl font-semibold tabular-nums text-foreground"}>{number(report.forms.failed)}</div></div>
                </div>
            </section>
            <section aria-labelledby="hub-events-errors" className="space-y-2 min-w-0">
                <h4 id="hub-events-errors" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("hub.events.errors")}</h4>
                {report.errors.length === 0 ? <p className="text-sm text-emerald-400">{t("hub.events.noErrors")}</p> : (
                    <ul className="space-y-1.5 list-none p-0 m-0">
                        {report.errors.slice(0, 5).map((error) => (
                            <li key={`${error.message}|${error.file}|${error.line}`} className="rounded-lg border border-red-500/30 bg-red-500/5 px-2.5 py-1.5" title={error.message}>
                                <span className="flex justify-between gap-2 text-sm"><span className="truncate text-foreground">{error.message}</span><span className="tabular-nums text-red-400 shrink-0">×{number(error.count)}</span></span>
                                <span className="block text-xs text-muted-foreground truncate">{error.file ? `${error.file}${error.line ? `:${error.line}` : ""} · ` : ""}{t("hub.events.lastSeen", { day: new Date(`${error.lastDay}T12:00:00Z`).toLocaleDateString(i18n.language || undefined, { day: "numeric", month: "short" }) })}</span>
                            </li>
                        ))}
                    </ul>
                )}
            </section>
        </div>
    );
}
