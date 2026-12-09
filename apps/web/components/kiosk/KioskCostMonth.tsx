"use client";

import { useTranslation } from "react-i18next";
import { ExternalLink } from "lucide-react";
import type { KioskCostMonthDto } from "@andy-code-cat/contracts";
import { kioskCostView, type KioskCapState } from "@/lib/kiosk/kioskHubSections";
import { cn } from "@/lib/utils";

function eur(n: number): string {
    return `€${n.toFixed(2)}`;
}

/**
 * Costi's kiosk block (KIOSK_MODE.md §11): the month to date in the kiosk, the guests' part apart
 * from the owner's own, against the guests' caps (the same reading the caps enforce), and the
 * month's report. Shown by HubCostsTab when the summary carries a kiosk.
 */
export function KioskCostMonth({ month }: { month: KioskCostMonthDto }) {
    const { t } = useTranslation();
    const view = kioskCostView(month);
    return (
        <section aria-labelledby="kiosk-cost-month" className="rounded-xl border border-solid border-border bg-card px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 id="kiosk-cost-month" className="m-0 text-body font-semibold">{t("kioskSections.costs.title", { month: month.month })}</h3>
                <a href={view.reportHref} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-label text-primary">
                    {t("kioskSections.costs.report")}<ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
            </div>
            <dl className="mt-2 grid grid-cols-3 gap-3 text-label">
                <Figure label={t("kioskSections.costs.total")} value={eur(month.totalEur)} />
                <Figure label={t("kioskSections.costs.guests")} value={eur(month.guestEur)} />
                <Figure label={t("kioskSections.costs.owner")} value={eur(month.ownerEur)} />
            </dl>
            <div className="mt-3 space-y-2">
                <Meter label={t("kioskSections.costs.spendCap")} text={t("kioskSections.costs.of", { used: eur(month.guestEur), cap: eur(month.guestMonthlySpendCapEur) })} {...view.spend} />
                <Meter label={t("kioskSections.costs.creationsCap")} text={t("kioskSections.costs.of", { used: month.guestCreationsUsed, cap: month.guestMonthlyCreations })} {...view.creations} />
            </div>
            {view.spend.state !== "ok" || view.creations.state !== "ok" ? (
                <p className="mb-0 mt-2 text-caption text-warning">
                    {view.spend.state === "reached" || view.creations.state === "reached" ? t("kioskSections.costs.reached") : t("kioskSections.costs.near")}
                </p>
            ) : null}
        </section>
    );
}

function Figure({ label, value }: { label: string; value: string }) {
    return (
        <div className="min-w-0">
            <dt className="truncate text-caption text-faint">{label}</dt>
            <dd className="m-0 text-title font-semibold tabular-nums">{value}</dd>
        </div>
    );
}

function Meter({ label, text, share, state }: { label: string; text: string; share: number; state: KioskCapState }) {
    return (
        <div>
            <div className="flex justify-between gap-2 text-caption">
                <span className="text-faint">{label}</span>
                <span className="tabular-nums">{text}</span>
            </div>
            <progress
                value={Math.round(share * 100)}
                max={100}
                aria-label={label}
                className={cn(
                    "mt-1 h-1.5 w-full overflow-hidden rounded-full [&::-webkit-progress-bar]:bg-surface-2",
                    state === "reached" ? "[&::-moz-progress-bar]:bg-destructive [&::-webkit-progress-value]:bg-destructive"
                        : state === "near" ? "[&::-moz-progress-bar]:bg-warning [&::-webkit-progress-value]:bg-warning"
                            : "[&::-moz-progress-bar]:bg-primary [&::-webkit-progress-value]:bg-primary",
                )}
            />
        </div>
    );
}
