"use client";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Gamepad2, Sparkles, Trophy } from "lucide-react";
import type { KioskActivityDto } from "@andy-code-cat/contracts";
import { getKioskActivity } from "@/lib/api/projectData";
import { HubCard } from "@/components/projectHub/HubCard";

/**
 * The Kiosk Hub's Analytics, kiosk part (KIOSK_MODE.md §11): plays per game, guests' creations
 * and the owner's decisions, and the scores posted on the kiosk's boards. Counts only.
 */
export function KioskHubActivity({ kioskId, token, active, refreshKey = 0 }: { kioskId: string; token: string; active: boolean; refreshKey?: number }) {
    const { t, i18n } = useTranslation();
    const [activity, setActivity] = useState<KioskActivityDto | null>(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        if (!active || !token) return;
        let live = true;
        setFailed(false);
        getKioskActivity(token, kioskId)
            .then((next) => { if (live) setActivity(next); })
            .catch(() => { if (live) setFailed(true); });
        return () => { live = false; };
    }, [active, token, kioskId, refreshKey]);

    const number = (n: number) => n.toLocaleString(i18n.language || undefined);
    const title = (name: string) => name || t("kioskSections.analytics.untitled");
    if (failed) return <p className="py-6 text-center text-body text-muted-strong">{t("hub.loadError")}</p>;
    if (!activity) return <div className="h-24 animate-pulse rounded-xl bg-surface-2" aria-busy="true" />;
    const { creations, leaderboard, plays } = activity;

    return (
        <div className="space-y-5">
            <HubCard id="kiosk-analytics-plays" title={t("kioskSections.analytics.playsTitle")} description={t("kioskSections.analytics.playsHint")} icon={<Gamepad2 className="h-4 w-4" />}>
                {plays.length === 0 ? (
                    <p className="m-0 text-label text-muted-strong">{t("kioskSections.analytics.noPlays")}</p>
                ) : (
                    <Rows rows={plays.map((row) => ({ key: row.projectId, label: title(row.title), value: number(row.plays) }))} />
                )}
            </HubCard>

            <HubCard id="kiosk-analytics-creations" title={t("kioskSections.analytics.creationsTitle")} icon={<Sparkles className="h-4 w-4" />}>
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                    <Kpi label={t("kioskSections.analytics.proposalsThisMonth")} value={number(creations.proposalsThisMonth)} />
                    <Kpi label={t("kioskSections.analytics.runsThisMonth")} value={number(creations.runsThisMonth)} />
                    <Kpi label={t("kioskSections.analytics.pending")} value={number(creations.pending)} />
                    <Kpi label={t("kioskSections.analytics.approved")} value={number(creations.approved)} />
                    <Kpi label={t("kioskSections.analytics.rejected")} value={number(creations.rejected)} />
                    <Kpi label={t("kioskSections.analytics.done")} value={number(creations.guestRuns.done)} />
                    <Kpi label={t("kioskSections.analytics.failed")} value={number(creations.guestRuns.failed)} />
                    <Kpi label={t("kioskSections.analytics.working")} value={number(creations.guestRuns.working)} />
                </div>
                <p className="mb-0 mt-3 text-caption text-faint">
                    {t("kioskSections.analytics.ownerRuns", { done: number(creations.ownerRuns.done), failed: number(creations.ownerRuns.failed), working: number(creations.ownerRuns.working) })}
                </p>
            </HubCard>

            <HubCard id="kiosk-analytics-scores" title={t("kioskSections.analytics.scoresTitle")} description={t("kioskSections.analytics.scoresTotal", { count: leaderboard.entries })} icon={<Trophy className="h-4 w-4" />}>
                {leaderboard.byItem.length === 0 ? (
                    <p className="m-0 text-label text-muted-strong">{t("kioskSections.analytics.noScores")}</p>
                ) : (
                    <Rows rows={leaderboard.byItem.map((row) => ({ key: row.projectId, label: title(row.title), value: number(row.entries) }))} />
                )}
            </HubCard>
        </div>
    );
}

function Kpi({ label, value }: { label: string; value: string }) {
    return (
        <div className="rounded-xl border border-solid border-border bg-card px-4 py-3">
            <div className="truncate text-caption text-faint">{label}</div>
            <div className="text-title font-semibold tabular-nums">{value}</div>
        </div>
    );
}

function Rows({ rows }: { rows: Array<{ key: string; label: string; value: string }> }) {
    return (
        <ul className="m-0 list-none divide-y divide-border p-0">
            {rows.map((row) => (
                <li key={row.key} className="flex items-center justify-between gap-3 py-2 text-label">
                    <span className="min-w-0 truncate">{row.label}</span>
                    <span className="tabular-nums text-muted-strong">{row.value}</span>
                </li>
            ))}
        </ul>
    );
}
