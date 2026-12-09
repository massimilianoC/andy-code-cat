"use client";

import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { CostTransactionDto, ProjectCostSummaryDto } from "@/lib/api/cost";
import { Button } from "@/components/ui/button";
import { getProjectCostSummary, getProjectCostTransactions } from "@/lib/api/cost";
import { cn } from "@/lib/utils";
import { KioskCostMonth } from "@/components/kiosk/KioskCostMonth";

/**
 * Costi of the Project Hub (UI_DESIGN_SYSTEM.md §7.1): the one home of a project's AI costs and
 * request log. Totals, the split by kind, and every charged request with its model, tokens and
 * cost; a row opens its full detail. Replaces the cost popover and per-answer detail dialogs.
 * On a kiosk (KIOSK_MODE.md §11) the same, over the rows carrying its id, with its month first.
 */

const PAGE = 50;

function eur(n: number): string {
    if (n === 0) return "€0";
    if (n < 0.001) return `€${n.toFixed(4)}`;
    if (n < 0.01) return `€${n.toFixed(3)}`;
    return `€${n.toFixed(2)}`;
}

function modelOf(tx: CostTransactionDto): string {
    const meta = tx.meta ?? {};
    const value = meta.model ?? meta.modelId ?? meta.modelName;
    const provider = typeof meta.provider === "string" ? `${meta.provider} · ` : "";
    return typeof value === "string" ? `${provider}${value}` : "—";
}

export function HubCostsTab({ projectId, active, refreshKey = 0 }: { projectId: string; active: boolean; refreshKey?: number }) {
    const { t, i18n } = useTranslation();
    const [summary, setSummary] = useState<ProjectCostSummaryDto | null>(null);
    const [items, setItems] = useState<CostTransactionDto[]>([]);
    const [total, setTotal] = useState(0);
    const [page, setPage] = useState(1);
    const [failed, setFailed] = useState(false);
    const [filter, setFilter] = useState<string>("all");
    const [open, setOpen] = useState<string | null>(null);

    useEffect(() => {
        if (!active) return;
        let live = true;
        setFailed(false);
        Promise.all([getProjectCostSummary(projectId), getProjectCostTransactions(projectId, 1, PAGE)])
            .then(([s, tx]) => {
                if (!live) return;
                setSummary(s);
                setItems(tx.items);
                setTotal(tx.total);
                setPage(1);
            })
            .catch(() => { if (live) setFailed(true); });
        return () => { live = false; };
    }, [projectId, active, refreshKey]);

    async function loadMore() {
        const next = page + 1;
        const tx = await getProjectCostTransactions(projectId, next, PAGE);
        setItems((list) => [...list, ...tx.items]);
        setPage(next);
    }

    const kinds = useMemo(() => [...new Set(items.map((tx) => tx.resourceType))], [items]);
    const shown = filter === "all" ? items : items.filter((tx) => tx.resourceType === filter);
    const when = (iso: string) => new Date(iso).toLocaleString(i18n.language || undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    const kindLabel = (kind: string) => t(`hubV2.costs.kind.${kind.replace(/\./g, "_")}`, { defaultValue: kind });

    if (failed) return <p className="py-8 text-center text-body text-muted-strong">{t("hub.loadError")}</p>;
    if (!summary) return <div className="h-24 animate-pulse rounded-xl bg-surface-2" aria-busy="true" />;

    return (
        <div className="flex flex-col gap-5">
            {summary.kiosk ? <KioskCostMonth month={summary.kiosk} /> : null}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Kpi label={t("hubV2.costs.total")} value={eur(summary.summary.totalEur)} hint={t("hubV2.costs.requests", { count: summary.summary.txCount })} />
                {summary.breakdown.slice(0, 3).map((b) => (
                    <Kpi key={b.resourceType} label={kindLabel(b.resourceType)} value={eur(b.totalEur)} hint={t("hubV2.costs.requests", { count: b.txCount })} />
                ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
                {["all", ...kinds].map((kind) => (
                    <Button
                        key={kind}
                        type="button"
                        size="xs"
                        variant="outline"
                        className={cn("rounded-full px-3", filter === kind ? "border-primary bg-primary/15 text-foreground" : "bg-transparent text-muted-strong")}
                        onClick={() => setFilter(kind)}
                    >
                        {kind === "all" ? t("hubV2.costs.all") : kindLabel(kind)}
                    </Button>
                ))}
            </div>

            {shown.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border-strong py-10 text-center text-body text-muted-strong">{t("hubV2.costs.empty")}</p>
            ) : (
                <div className="overflow-x-auto rounded-xl border border-solid border-border bg-card">
                    <table className="w-full border-collapse text-label">
                        <thead>
                            <tr className="text-left text-caption text-faint">
                                <th className="px-3 py-2.5 font-medium">{t("hubV2.costs.col.when")}</th>
                                <th className="px-3 py-2.5 font-medium">{t("hubV2.costs.col.kind")}</th>
                                <th className="px-3 py-2.5 font-medium">{t("hubV2.costs.col.model")}</th>
                                <th className="px-3 py-2.5 text-right font-medium">{t("hubV2.costs.col.tokens")}</th>
                                <th className="px-3 py-2.5 text-right font-medium">{t("hubV2.costs.col.cost")}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {shown.map((tx) => (
                                <TxRow key={tx.id} tx={tx} open={open === tx.id} onToggle={() => setOpen(open === tx.id ? null : tx.id)} when={when(tx.createdAt)} kind={kindLabel(tx.resourceType)} />
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
            {items.length < total ? (
                <Button type="button" variant="outline" size="sm" className="self-center" onClick={() => void loadMore()}>
                    {t("hubV2.costs.more", { count: total - items.length })}
                </Button>
            ) : null}
        </div>
    );
}

function Kpi({ label, value, hint }: { label: string; value: string; hint: string }) {
    return (
        <div className="rounded-xl border border-solid border-border bg-card px-4 py-3">
            <div className="truncate text-caption text-faint">{label}</div>
            <div className="text-title font-semibold tabular-nums">{value}</div>
            <div className="text-caption text-faint">{hint}</div>
        </div>
    );
}

function TxRow({ tx, open, onToggle, when, kind }: { tx: CostTransactionDto; open: boolean; onToggle: () => void; when: string; kind: string }) {
    const { t, i18n } = useTranslation();
    const num = (n: number) => n.toLocaleString(i18n.language || undefined);
    const tokens = tx.units.totalTokens ?? ((tx.units.promptTokens ?? 0) + (tx.units.completionTokens ?? 0) || undefined);
    return (
        <>
            <tr className={cn("cursor-pointer border-0 border-t border-solid border-border hover:bg-surface-2", tx.status === "voided" && "opacity-50")} onClick={onToggle}>
                <td className="whitespace-nowrap px-3 py-2.5">{when}</td>
                <td className="px-3 py-2.5">
                    {kind}{tx.resourceSubtype ? <span className="text-faint"> · {tx.resourceSubtype}</span> : null}
                    {/* On a kiosk: a guest's row apart from the owner's own (KIOSK_MODE.md §11). */}
                    {tx.kioskGuest ? <span className="ml-1.5 rounded-full bg-surface-2 px-1.5 text-caption text-muted-strong">{t("kioskSections.costs.guestRow")}</span> : null}
                </td>
                <td className="px-3 py-2.5 text-muted-strong">{modelOf(tx)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{tokens ? num(tokens) : tx.units.imageCount ? t("hubV2.costs.images", { count: tx.units.imageCount }) : "—"}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{eur(tx.totalEur)}</td>
            </tr>
            {open ? (
                <tr className="bg-surface-2">
                    <td colSpan={5} className="px-4 py-3">
                        <dl className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-caption md:grid-cols-4">
                            <Detail label={t("hubV2.costs.detail.provider")} value={eur(tx.providerCostEur)} />
                            <Detail label={t("hubV2.costs.detail.infra")} value={eur(tx.infraCostEur)} />
                            <Detail label={t("hubV2.costs.detail.markup")} value={eur(tx.platformMarkupEur)} />
                            <Detail label={t("hubV2.costs.detail.status")} value={t(`hubV2.costs.status.${tx.status}`)} />
                            {tx.units.promptTokens != null ? <Detail label={t("hubV2.costs.detail.prompt")} value={num(tx.units.promptTokens)} /> : null}
                            {tx.units.completionTokens != null ? <Detail label={t("hubV2.costs.detail.completion")} value={num(tx.units.completionTokens)} /> : null}
                            {tx.units.computeMs != null ? <Detail label={t("hubV2.costs.detail.time")} value={`${(tx.units.computeMs / 1000).toFixed(1)} s`} /> : null}
                            {Object.entries(tx.sourceRef ?? {}).filter(([, v]) => v).map(([k, v]) => <Detail key={k} label={k} value={String(v)} mono />)}
                        </dl>
                    </td>
                </tr>
            ) : null}
        </>
    );
}

function Detail({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
    return (
        <div className="min-w-0">
            <dt className="text-faint">{label}</dt>
            <dd className={cn("truncate text-foreground", mono && "font-mono")} title={value}>{value}</dd>
        </div>
    );
}
