"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { SiteVisitsReportDto } from "@andy-code-cat/contracts";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getSiteVisits } from "@/lib/api/projectData";

interface HubVisitsPanelProps {
    projectId: string;
    token: string;
    active: boolean;
}

function isoDay(date: Date): string {
    return date.toISOString().slice(0, 10);
}

/**
 * ANALYTICS → Visite (A1): anonymous daily views of the published site. Stat tiles, one bar per
 * day (single series: the title names it, no legend), a hover tooltip, and the same numbers as a
 * table for screen readers and copying.
 */
export function HubVisitsPanel({ projectId, token, active }: HubVisitsPanelProps) {
    const { t, i18n } = useTranslation();
    const [to, setTo] = useState(() => isoDay(new Date()));
    const [from, setFrom] = useState(() => isoDay(new Date(Date.now() - 29 * 86_400_000)));
    const [report, setReport] = useState<SiteVisitsReportDto | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [hover, setHover] = useState<number | null>(null);

    useEffect(() => {
        if (!active || !token || !from || !to || from > to) return;
        let live = true;
        setError(null);
        getSiteVisits(token, projectId, { from, to })
            .then((next) => { if (live) setReport(next); })
            .catch(() => { if (live) setError(t("hub.loadError")); });
        return () => { live = false; };
    }, [active, token, projectId, from, to, t]);

    const number = (n: number) => n.toLocaleString(i18n.language || undefined);
    const dayLabel = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString(i18n.language || undefined, { day: "numeric", month: "short" });
    const max = useMemo(() => Math.max(1, ...(report?.days ?? []).map((d) => d.views)), [report]);
    // Everything but "views" and "internal" is about external visitors: the owner's own views
    // (from the network they use the app from) are counted apart and kept out of the rest.
    const externalViews = report ? Math.max(0, report.totals.views - report.totals.internalViews) : 0;
    const mobileShare = externalViews > 0 ? Math.round(((report?.totals.mobile ?? 0) / externalViews) * 100) : 0;
    const repeatViews = report ? Math.max(0, externalViews - report.totals.uniques) : 0;
    const sourceLabel = (domain: string) =>
        domain === "direct" ? t("hub.visits.direct")
            : domain === "site" ? t("hub.visits.sourceSite")
                : domain === "app" ? t("hub.visits.sourceApp")
                    : domain === "other" ? t("hub.visits.other")
                        : domain;

    // Chart geometry (viewBox units; the SVG scales to its container).
    const days = report?.days ?? [];
    const width = 720;
    const height = 180;
    const top = 12;
    const bottom = 22;
    const plot = height - top - bottom;
    const slot = days.length > 0 ? width / days.length : width;
    const bar = Math.max(2, slot - 2); // 2px surface gap between bars
    const hovered = hover !== null ? days[hover] : undefined;

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-end gap-3">
                <div className="flex flex-col gap-1">
                    <Label htmlFor="hub-visits-from" className="text-xs text-muted-foreground">{t("projectData.from")}</Label>
                    <Input id="hub-visits-from" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="h-9 w-[10.5rem]" />
                </div>
                <div className="flex flex-col gap-1">
                    <Label htmlFor="hub-visits-to" className="text-xs text-muted-foreground">{t("projectData.to")}</Label>
                    <Input id="hub-visits-to" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className="h-9 w-[10.5rem]" />
                </div>
                <p className="text-xs text-muted-foreground max-w-xl">{t("hub.visits.hint")}</p>
            </div>

            {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}

            {report ? (
                <>
                    <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        {[
                            { label: t("hub.visits.externalViews"), value: number(externalViews), hint: t("hub.visits.externalViewsHint") },
                            { label: t("hub.visits.uniques"), value: number(report.totals.uniques), hint: t("hub.visits.uniquesHint") },
                            { label: t("hub.visits.ips"), value: number(report.totals.ips), hint: t("hub.visits.ipsHint") },
                            { label: t("hub.visits.repeatViews"), value: number(repeatViews), hint: t("hub.visits.repeatViewsHint") },
                            { label: t("hub.visits.returning"), value: number(report.totals.returning), hint: t("hub.visits.returningHint") },
                            { label: t("hub.visits.internal"), value: number(report.totals.internalViews), hint: t("hub.visits.internalHint") },
                            { label: t("hub.visits.mobile"), value: `${mobileShare}%`, hint: t("hub.visits.mobileHint") },
                            { label: t("hub.visits.days"), value: number(report.days.length), hint: undefined },
                        ].map((tile) => (
                            <div key={tile.label} className="rounded-md border border-border bg-card px-3 py-2" title={tile.hint}>
                                <dt className="text-xs text-muted-foreground">{tile.label}</dt>
                                <dd className="text-xl font-semibold tabular-nums text-foreground">{tile.value}</dd>
                            </div>
                        ))}
                    </dl>

                    <figure className="space-y-2">
                        <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-1">
                            <span className="text-sm font-semibold text-foreground">{t("hub.visits.chartTitle")}</span>
                            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"><span className="inline-block w-2.5 h-2.5 rounded-sm bg-primary" aria-hidden="true" />{t("hub.visits.legendExternal")}</span>
                            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"><span className="inline-block w-2.5 h-2.5 rounded-sm bg-muted-foreground/50" aria-hidden="true" />{t("hub.visits.legendInternal")}</span>
                        </figcaption>
                        <div className="relative rounded-md border border-border bg-card p-3">
                            <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-48" role="img" aria-label={t("hub.visits.chartAria", { from: dayLabel(report.from), to: dayLabel(report.to), views: number(report.totals.views) })} onMouseLeave={() => setHover(null)}>
                                {/* Recessive baseline and mid grid line */}
                                <line x1={0} x2={width} y1={top + plot} y2={top + plot} className="stroke-border" strokeWidth={1} />
                                <line x1={0} x2={width} y1={top + plot / 2} y2={top + plot / 2} className="stroke-border" strokeWidth={1} strokeDasharray="2 4" />
                                <text x={2} y={top + plot / 2 - 3} fontSize={10} className="fill-muted-foreground">{number(Math.round(max / 2))}</text>
                                <text x={2} y={top + 8} fontSize={10} className="fill-muted-foreground">{number(max)}</text>
                                {days.map((day, index) => {
                                    // Stacked: external views (primary) at the base, internal ones (muted) on top.
                                    const external = Math.max(0, day.views - day.internalViews);
                                    const h = (day.views / max) * plot;
                                    const hExternal = (external / max) * plot;
                                    const x = index * slot + (slot - bar) / 2;
                                    const y = top + plot - h;
                                    const r = Math.min(4, bar / 2, h);
                                    const faded = hover === null || hover === index ? 1 : 0.45;
                                    return (
                                        <g key={day.day}>
                                            {h > 0 ? (
                                                // 4px rounded data-end, square at the baseline; the whole column, internal colour
                                                <path
                                                    d={`M${x},${top + plot} V${y + r} Q${x},${y} ${x + r},${y} H${x + bar - r} Q${x + bar},${y} ${x + bar},${y + r} V${top + plot} Z`}
                                                    className="fill-muted-foreground/50"
                                                    opacity={faded}
                                                />
                                            ) : null}
                                            {hExternal > 0 ? (
                                                <path
                                                    d={hExternal >= h - 0.5
                                                        ? `M${x},${top + plot} V${y + r} Q${x},${y} ${x + r},${y} H${x + bar - r} Q${x + bar},${y} ${x + bar},${y + r} V${top + plot} Z`
                                                        : `M${x},${top + plot} V${top + plot - hExternal + 1} H${x + bar} V${top + plot} Z`}
                                                    className="fill-primary"
                                                    opacity={faded}
                                                />
                                            ) : null}
                                            {/* Hit target: the whole column, larger than the mark */}
                                            <rect x={index * slot} y={0} width={slot} height={height} fill="transparent" onMouseEnter={() => setHover(index)} />
                                        </g>
                                    );
                                })}
                                {days.length > 0 ? (
                                    <>
                                        <text x={0} y={height - 4} fontSize={10} className="fill-muted-foreground">{dayLabel(days[0]!.day)}</text>
                                        <text x={width} y={height - 4} fontSize={10} textAnchor="end" className="fill-muted-foreground">{dayLabel(days[days.length - 1]!.day)}</text>
                                    </>
                                ) : null}
                            </svg>
                            {hovered ? (
                                <div
                                    className="pointer-events-none absolute top-2 rounded-md border border-border bg-popover px-2 py-1 text-xs text-popover-foreground shadow"
                                    style={{ left: `clamp(0.5rem, ${((hover! + 0.5) / days.length) * 100}%, calc(100% - 9rem))` }}
                                >
                                    <div className="font-medium">{dayLabel(hovered.day)}</div>
                                    <div className="tabular-nums">{t("hub.visits.tooltipExternal", { views: number(Math.max(0, hovered.views - hovered.internalViews)), uniques: number(hovered.uniques) })}</div>
                                    {hovered.internalViews > 0 ? <div className="tabular-nums text-muted-foreground">{t("hub.visits.tooltipInternal", { views: number(hovered.internalViews) })}</div> : null}
                                </div>
                            ) : null}
                        </div>
                    </figure>

                    <div className="grid gap-4 md:grid-cols-2">
                        <section aria-labelledby="hub-visits-referrers" className="space-y-1">
                            <h4 id="hub-visits-referrers" className="text-sm font-semibold text-foreground">{t("hub.visits.referrers")}</h4>
                            {report.referrers.length === 0 ? (
                                <p className="text-sm text-muted-foreground">—</p>
                            ) : (
                                <ul className="list-none p-0 m-0 divide-y divide-border rounded-md border border-border">
                                    {report.referrers.map((entry) => (
                                        <li key={entry.domain} className="flex justify-between gap-2 px-3 py-1.5 text-sm">
                                            <span className="truncate text-foreground">{sourceLabel(entry.domain)}</span>
                                            <span className="tabular-nums text-muted-foreground">{number(entry.views)}</span>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </section>
                        <details className="space-y-1">
                            <summary className="cursor-pointer text-sm font-semibold text-foreground">{t("hub.visits.table")}</summary>
                            <div className="max-h-64 overflow-auto rounded-md border border-border">
                                <table className="w-full text-sm">
                                    <caption className="sr-only">{t("hub.visits.chartTitle")}</caption>
                                    <thead className="bg-muted text-muted-foreground text-xs sticky top-0">
                                        <tr>
                                            <th scope="col" className="text-left font-medium px-3 py-1.5">{t("hub.visits.day")}</th>
                                            <th scope="col" className="text-right font-medium px-3 py-1.5">{t("hub.visits.views")}</th>
                                            <th scope="col" className="text-right font-medium px-3 py-1.5">{t("hub.visits.uniques")}</th>
                                            <th scope="col" className="text-right font-medium px-3 py-1.5">{t("hub.visits.internal")}</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {report.days.map((day) => (
                                            <tr key={day.day} className="border-t border-border">
                                                <td className="px-3 py-1 text-foreground">{dayLabel(day.day)}</td>
                                                <td className="px-3 py-1 text-right tabular-nums">{number(Math.max(0, day.views - day.internalViews))}</td>
                                                <td className="px-3 py-1 text-right tabular-nums">{number(day.uniques)}</td>
                                                <td className="px-3 py-1 text-right tabular-nums text-muted-foreground">{number(day.internalViews)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </details>
                    </div>
                </>
            ) : null}
        </div>
    );
}
