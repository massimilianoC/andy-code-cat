"use client";

/**
 * Home dashboard of the signed-in user's own consumption (GET /v1/users/me/usage): key figures,
 * the last 30 days of AI spend, the projects and models it went to. Sits on the scrolling
 * dashboard, before the templates; the full-screen Vibe entry above it is untouched.
 */
import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { Activity, Coins, Eye, Globe, ImageIcon, Inbox, Sparkles } from "lucide-react";
import { getMyUsage, type MyUsageDto } from "@/lib/api/admin";
import { FlashValue, LiveRefreshControl, useLiveRefresh } from "@/components/ui/live-refresh";

/** 12_400 → "12k", 1_250_000 → "1.3M". */
function compactTokens(value: number): string {
    if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
    if (value >= 1_000) return `${Math.round(value / 1_000)}k`;
    return String(Math.round(value));
}

function eur(value: number): string {
    if (value <= 0) return "€0";
    if (value < 0.01) return `€${value.toFixed(4)}`;
    if (value < 10) return `€${value.toFixed(2)}`;
    return `€${value.toFixed(0)}`;
}

/** A small bar chart: one rounded bar per day, hover shows the day's value. */
function MiniBars({ values, labels, format, ariaLabel }: { values: number[]; labels: string[]; format: (n: number) => string; ariaLabel: string }) {
    const [hover, setHover] = useState<number | null>(null);
    const max = Math.max(0.0001, ...values);
    const width = 300;
    const height = 64;
    const slot = values.length > 0 ? width / values.length : width;
    const bar = Math.max(2, slot - 2);
    return (
        <div className="relative">
            <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-12" role="img" aria-label={ariaLabel} onMouseLeave={() => setHover(null)}>
                <line x1={0} x2={width} y1={height - 0.5} y2={height - 0.5} className="stroke-border" strokeWidth={1} />
                {values.map((value, index) => {
                    const h = (value / max) * (height - 4);
                    const x = index * slot + (slot - bar) / 2;
                    const y = height - h;
                    const r = Math.min(3, bar / 2, h);
                    return (
                        <g key={index}>
                            {h > 0.5 ? (
                                <path
                                    d={`M${x},${height} V${y + r} Q${x},${y} ${x + r},${y} H${x + bar - r} Q${x + bar},${y} ${x + bar},${y + r} V${height} Z`}
                                    className="fill-primary"
                                    opacity={hover === null || hover === index ? 1 : 0.4}
                                />
                            ) : (
                                <rect x={x} y={height - 2} width={bar} height={2} rx={1} className="fill-muted" />
                            )}
                            <rect x={index * slot} y={0} width={slot} height={height} fill="transparent" onMouseEnter={() => setHover(index)} />
                        </g>
                    );
                })}
            </svg>
            {hover !== null ? (
                <div
                    className="pointer-events-none absolute -top-7 rounded-md border border-border bg-popover px-2 py-0.5 text-[11px] text-popover-foreground shadow whitespace-nowrap"
                    style={{ left: `clamp(0rem, ${((hover + 0.5) / values.length) * 100}%, calc(100% - 7rem))` }}
                >
                    {labels[hover]} · <span className="tabular-nums">{format(values[hover] ?? 0)}</span>
                </div>
            ) : null}
        </div>
    );
}

/** A ranked list: name, amount, and a rounded bar sized to the leader. */
/** At most this many ticks in a bar; beyond it one tick stands for several runs. */
const MAX_TICKS = 40;

function Leaderboard({ rows, empty }: { rows: Array<{ key: string; name: React.ReactNode; amount: string; share: number; href?: string; title?: string; detail?: string; ticks?: number }>; empty: string }) {
    if (rows.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>;
    return (
        <ol className="space-y-2 list-none p-0 m-0">
            {rows.map((row, index) => {
                const body = (
                    <>
                        <span className="flex items-baseline justify-between gap-2 text-sm">
                            <span className="truncate text-foreground" title={row.title}>
                                <span className="mr-1.5 tabular-nums text-muted-foreground">{index + 1}</span>{row.name}
                            </span>
                            <span className="tabular-nums font-medium text-foreground shrink-0"><FlashValue value={row.amount}>{row.amount}</FlashValue></span>
                        </span>
                        {row.detail ? <span className="block text-xs text-muted-foreground tabular-nums truncate">{row.detail}</span> : null}
                        <span className="mt-1 block h-2 rounded-full bg-muted/70 overflow-hidden" aria-hidden="true">
                            <span
                                className="block h-full rounded-full bg-primary"
                                style={{
                                    width: `${Math.max(4, row.share * 100)}%`,
                                    // Runs as ticks (2px surface gaps) over a light→dark gradient: how many
                                    // generations the cost took, read along the bar.
                                    ...(row.ticks && row.ticks > 1
                                        ? {
                                            backgroundImage: `repeating-linear-gradient(90deg, transparent 0 calc(${100 / Math.min(row.ticks, MAX_TICKS)}% - 2px), #1a1d27 calc(${100 / Math.min(row.ticks, MAX_TICKS)}% - 2px) ${100 / Math.min(row.ticks, MAX_TICKS)}%), linear-gradient(90deg, #a5b4fc, #4f46e5 60%, #3730a3)`,
                                        }
                                        : { backgroundImage: "linear-gradient(90deg, #a5b4fc, #4f46e5 60%, #3730a3)" }),
                                }}
                            />
                        </span>
                    </>
                );
                return (
                    <li key={row.key}>
                        {row.href ? (
                            <Link href={row.href} className="block rounded-md hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{body}</Link>
                        ) : body}
                    </li>
                );
            })}
        </ol>
    );
}

/** A 30-day trend laid out horizontally: the figure on the left, its daily bars on the right. */
function TrendRow({ title, icon, amount, sub, children }: { title: string; icon: React.ReactNode; amount: string; sub?: string; children: React.ReactNode }) {
    return (
        <div className="flex-1 rounded-2xl border border-border bg-card/80 p-3 shadow-sm min-w-0 grid grid-cols-[minmax(0,11rem)_minmax(0,1fr)] items-center gap-3">
            <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground truncate">
                    <span className="text-primary shrink-0" aria-hidden="true">{icon}</span>{title}
                </div>
                <div className="mt-1 text-2xl font-semibold tabular-nums text-foreground leading-none"><FlashValue value={amount}>{amount}</FlashValue></div>
                {sub ? <div className="mt-1 text-xs text-muted-foreground truncate" title={sub}>{sub}</div> : null}
            </div>
            <div className="min-w-0">{children}</div>
        </div>
    );
}

/** A block of the Consumi tab: titled, with an optional figure; also used by the monthly reports. */
export function UsageCard({ title, icon, amount, sub, children }: { title: string; icon: React.ReactNode; amount?: string; sub?: string; children: React.ReactNode }) {
    return (
        <div className="rounded-2xl border border-border bg-card/80 p-4 shadow-sm min-w-0 flex flex-col gap-2">
            <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                <span className="text-primary" aria-hidden="true">{icon}</span>{title}
            </div>
            {amount !== undefined ? (
                <div>
                    <div className="text-3xl font-semibold tabular-nums text-foreground leading-none"><FlashValue value={amount}>{amount}</FlashValue></div>
                    {sub ? <div className="mt-1 text-sm text-muted-foreground">{sub}</div> : null}
                </div>
            ) : null}
            {/* Charts sit at the bottom under their amount; ranked lists start at the top. */}
            <div className={amount !== undefined ? "mt-auto" : undefined}>{children}</div>
        </div>
    );
}

export function UsageDashboard({ token }: { token: string }) {
    const { t, i18n } = useTranslation();
    const [usage, setUsage] = useState<MyUsageDto | null>(null);
    const [failed, setFailed] = useState(false);
    const { refreshKey, live: following, setLive: setFollowing, refresh, updatedAt } = useLiveRefresh();

    useEffect(() => {
        let live = true;
        // A failed refresh keeps the numbers already shown; only a failed first load hides the block.
        getMyUsage(token).then((data) => { if (live) setUsage(data); }).catch(() => { if (live && refreshKey === 0) setFailed(true); });
        return () => { live = false; };
    }, [token, refreshKey]);

    const days = usage?.activity.byDay ?? [];
    const topProjects = useMemo(
        () => [...(usage?.activity.byProject ?? [])]
            // totalCost already includes imageCost (GetAdminUserAnalytics): adding it again counted images twice.
            .map((project) => ({ ...project, cost: project.totalCost }))
            .filter((project) => project.cost > 0)
            .sort((a, b) => b.cost - a.cost)
            .slice(0, 5),
        [usage],
    );
    const topCost = topProjects[0]?.cost ?? 0;
    const number = (n: number) => n.toLocaleString(i18n.language || undefined);
    const dayLabel = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString(i18n.language || undefined, { day: "numeric", month: "short" });

    if (failed) return null;

    return (
        <section aria-labelledby="usage-title" className="relative overflow-hidden rounded-3xl border border-primary/30 bg-gradient-to-br from-primary/10 via-card/60 to-background p-5 shadow-[0_0_60px_-24px_rgba(99,102,241,0.6)]">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 mb-4">
                <h2 id="usage-title" className="text-xl font-semibold text-foreground">
                    {t("dashboard.usage.title")}
                    <span className="ml-3 text-sm font-normal text-muted-foreground">{t("dashboard.usage.subtitle")}</span>
                </h2>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    {usage?.activity.lastAt ? (
                        <p className="text-sm text-muted-foreground">{t("dashboard.usage.lastActivity", { date: new Date(usage.activity.lastAt).toLocaleString(i18n.language || undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) })}</p>
                    ) : null}
                    <LiveRefreshControl live={following} onLiveChange={setFollowing} onRefresh={refresh} updatedAt={updatedAt} />
                </div>
            </div>

            {!usage ? (
                <div className="h-40 rounded-2xl bg-card/40 animate-pulse" aria-busy="true" aria-label={t("dashboard.usage.loading")} />
            ) : (
                <div>
                    {/* Desktop: four blocks — the two 30-day trends stacked, the key figures, two rankings. */}
                    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)]">
                        <div className="flex flex-col gap-3 min-w-0">
                            <TrendRow
                                title={t("dashboard.usage.last30Short")}
                                icon={<Coins className="w-3.5 h-3.5" />}
                                amount={eur(usage.activity.window.totalCost)}
                                sub={t("dashboard.usage.last30Hint")}
                            >
                                <MiniBars
                                    values={days.map((day) => day.totalCost)}
                                    labels={days.map((day) => dayLabel(day.day))}
                                    format={eur}
                                    ariaLabel={t("dashboard.usage.chartAria", { total: eur(usage.activity.window.totalCost) })}
                                />
                            </TrendRow>
                            <TrendRow
                                title={t("dashboard.usage.generations")}
                                icon={<Sparkles className="w-3.5 h-3.5" />}
                                amount={number(usage.activity.window.runs)}
                                sub={t("dashboard.usage.generationsShort", { tokens: compactTokens(usage.activity.window.totalTokens) })}
                            >
                                <MiniBars
                                    values={days.map((day) => day.runs)}
                                    labels={days.map((day) => dayLabel(day.day))}
                                    format={(n) => t("dashboard.usage.runs", { count: n })}
                                    ariaLabel={t("dashboard.usage.runsAria", { count: usage.activity.window.runs })}
                                />
                            </TrendRow>
                            {usage.siteVisits ? (
                                <TrendRow
                                    title={t("dashboard.usage.visits")}
                                    icon={<Eye className="w-3.5 h-3.5" />}
                                    amount={number(usage.siteVisits.total)}
                                    sub={usage.siteVisits.internalTotal
                                        ? t("dashboard.usage.visitsHintInternal", { count: usage.siteVisits.internalTotal })
                                        : t("dashboard.usage.visitsHint")}
                                >
                                    <MiniBars
                                        values={usage.siteVisits.byDay.map((day) => day.views)}
                                        labels={usage.siteVisits.byDay.map((day) => dayLabel(day.day))}
                                        format={(n) => t("dashboard.usage.visitsTooltip", { count: n })}
                                        ariaLabel={t("dashboard.usage.visitsAria", { count: usage.siteVisits.total })}
                                    />
                                </TrendRow>
                            ) : null}
                        </div>

                        <div className="rounded-2xl border border-primary/40 bg-primary/10 p-3 shadow-sm min-w-0">
                            <dl className="grid grid-cols-2 gap-2 h-full">
                                {[
                                    {
                                        icon: <Coins className="w-4 h-4" />,
                                        label: t("dashboard.usage.totalLabel"),
                                        value: eur(usage.totals.totalCost),
                                        // Calls no provider priced are charged at the flat rate: say how much of the total that is.
                                        hint: (usage.totals.estimatedCost ?? 0) > 0 ? t("dashboard.usage.estimatedHint", { amount: eur(usage.totals.estimatedCost ?? 0) }) : undefined,
                                    },
                                    { icon: <ImageIcon className="w-4 h-4" />, label: t("dashboard.usage.imagesLabel"), value: number(usage.totals.imageRuns), hint: eur(usage.totals.imageCost) },
                                    { icon: <Globe className="w-4 h-4" />, label: t("dashboard.usage.sitesLabel"), value: number(usage.counts.liveSites), hint: t("dashboard.usage.ofProjects", { count: usage.counts.projects }) },
                                    { icon: <Inbox className="w-4 h-4" />, label: t("dashboard.usage.submissionsLabel"), value: number(usage.counts.formSubmissions) },
                                ].map((item) => (
                                    <div key={item.label} className="rounded-xl bg-card/80 px-3 py-2 min-w-0 flex flex-col justify-center">
                                        <dt className="flex items-center gap-1.5 text-xs text-muted-foreground truncate">
                                            <span className="text-primary shrink-0" aria-hidden="true">{item.icon}</span>{item.label}
                                        </dt>
                                        <dd className="text-xl font-semibold tabular-nums text-foreground truncate"><FlashValue value={item.value}>{item.value}</FlashValue></dd>
                                        {item.hint ? <dd className="text-xs text-muted-foreground truncate">{item.hint}</dd> : null}
                                    </div>
                                ))}
                            </dl>
                        </div>

                        <UsageCard title={t("dashboard.usage.topProjects")} icon={<Activity className="w-3.5 h-3.5" />}>
                            <Leaderboard
                                empty={t("dashboard.usage.none")}
                                rows={topProjects.map((project) => {
                                    const perTick = Math.max(1, Math.ceil(project.runs / MAX_TICKS));
                                    return {
                                        key: project.projectId,
                                        name: project.deleted && project.projectName
                                            ? t("dashboard.usage.deletedNamed", { name: project.projectName })
                                            : project.projectName ?? t("dashboard.usage.deleted"),
                                        amount: eur(project.cost),
                                        share: project.cost / (topCost || 1),
                                        href: project.projectName && !project.deleted ? `/workspace/${project.projectId}` : undefined,
                                        ticks: project.runs,
                                        detail: project.runs > 0
                                            ? t("dashboard.usage.projectDetail", { count: project.runs, cost: eur(project.cost / project.runs) })
                                            : undefined,
                                        title: perTick > 1 ? t("dashboard.usage.tickHint", { count: perTick }) : t("dashboard.usage.tickHintOne"),
                                    };
                                })}
                            />
                        </UsageCard>

                        <UsageCard title={t("dashboard.usage.topModels")} icon={<Sparkles className="w-3.5 h-3.5" />}>
                            <Leaderboard
                                empty={t("dashboard.usage.none")}
                                rows={(() => {
                                    // Five, like the projects.
                                    const models = usage.topModels.slice(0, 5);
                                    const lead = Math.max(0.0001, ...models.map((model) => model.totalCost));
                                    return models.map((model) => ({
                                        key: `${model.kind}-${model.provider}-${model.model}`,
                                        name: `${model.kind === "image" ? "🖼 " : ""}${model.model.split("/").pop() ?? model.model}`,
                                        title: [
                                            `${model.provider} · ${model.model}`,
                                            t("dashboard.usage.modelRuns", { count: model.runs }),
                                            model.medianCost !== undefined ? t("dashboard.usage.typicalLong", { cost: eur(model.medianCost) }) : "",
                                            model.p90Cost !== undefined ? t("dashboard.usage.upToLong", { cost: eur(model.p90Cost) }) : "",
                                            model.runs > 0 ? t("dashboard.usage.perRunLong", { cost: eur(model.totalCost / model.runs) }) : "",
                                            model.medianTokens !== undefined ? t("dashboard.usage.tokensPerRunLong", { tokens: compactTokens(model.medianTokens) }) : "",
                                        ].filter(Boolean).join(" · "),
                                        amount: eur(model.totalCost),
                                        share: model.totalCost / lead,
                                        // Usage against cost: calls, average cost per call, and for text models the average size.
                                        // Typical call (median) and how far the large ones go (90%), not the
                                        // mean: one model serves both short calls and long generations.
                                        detail: [
                                            t("dashboard.usage.runsShort", { count: model.runs }),
                                            model.medianCost !== undefined
                                                ? t("dashboard.usage.typical", { cost: eur(model.medianCost) })
                                                : model.runs > 0 ? t("dashboard.usage.perRun", { cost: eur(model.totalCost / model.runs) }) : null,
                                            model.p90Cost !== undefined && model.p90Cost > (model.medianCost ?? 0) * 1.5
                                                ? t("dashboard.usage.upTo", { cost: eur(model.p90Cost) })
                                                : null,
                                        ].filter(Boolean).join(" · "),
                                    }));
                                })()}
                            />
                        </UsageCard>
                    </div>
                </div>
            )}
        </section>
    );
}
