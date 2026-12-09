"use client";

/**
 * The printable report of one monthly cost statement (MONTHLY_BILLING_SPEC.md B1). Renders the
 * statement JSON as it is — its own order, its own figures — so the same statement always prints
 * the same page. Opened in a new tab from Consumi and from the superadmin's Report costi.
 */
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Printer } from "lucide-react";
import type { CostStatementAmounts, CostStatementDto } from "@andy-code-cat/contracts";
import { Button } from "@/components/ui/button";
import { DisclosurePanel } from "@/components/ui/disclosure-panel";
import { cn } from "@/lib/utils";
import { CostReportActions } from "./CostReportActions";
import { CostStatementStatusBadge } from "./CostStatementStatusBadge";
import { formatCents, formatDate, formatDateTime, formatDay, formatEur, kindKey, monthLabel } from "./format";

interface Column<T> {
    header: string;
    cell: (row: T) => ReactNode;
    numeric?: boolean;
}

function ReportTable<T>({ title, hint, rows, columns, rowKey, empty }: { title?: string; hint?: string; rows: T[]; columns: Array<Column<T>>; rowKey: (row: T) => string; empty?: string }) {
    return (
        <section className="flex flex-col gap-2 break-inside-avoid">
            {title ? (
                <header className="flex flex-wrap items-baseline gap-x-3">
                    <h2 className="m-0 text-title-sm font-semibold">{title}</h2>
                    {hint ? <span className="text-caption text-muted-foreground">{hint}</span> : null}
                </header>
            ) : null}
            {rows.length === 0 ? (
                <p className="m-0 text-label text-muted-foreground">{empty}</p>
            ) : (
                <div className="overflow-x-auto rounded-lg border border-solid border-border-strong">
                    <table className="w-full border-collapse text-label">
                        <thead>
                            <tr className="bg-surface-2">
                                {columns.map((column) => (
                                    <th key={column.header} scope="col" className={cn("px-3 py-2 text-caption font-semibold uppercase tracking-wide text-muted-strong", column.numeric ? "text-right" : "text-left")}>
                                        {column.header}
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((row) => (
                                <tr key={rowKey(row)} className="border-0 border-t border-solid border-border">
                                    {columns.map((column) => (
                                        <td key={column.header} className={cn("px-3 py-1.5 align-top", column.numeric ? "text-right tabular-nums" : "text-left")}>
                                            {column.cell(row)}
                                        </td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </section>
    );
}

export function CostStatementReport({ statement, userId }: { statement: CostStatementDto; userId?: string }) {
    const { t, i18n } = useTranslation();
    const lang = i18n.language;
    const totals = statement.totals;
    const eur2 = (micro: number) => formatEur(micro, lang, 2);
    const eur6 = (micro: number) => formatEur(micro, lang, 6);
    const count = (n: number) => n.toLocaleString(lang || undefined);
    const nameOf = (line: { name: string | null; deleted: boolean }) => {
        if (!line.deleted) return line.name ?? "—";
        return line.name ? t("costReports.report.deleted", { name: line.name }) : t("costReports.report.deletedUnnamed");
    };
    const kind = (resourceType: string) => t(kindKey(resourceType), { defaultValue: resourceType });
    const projectNames = new Map(statement.byProject.map((line) => [line.projectId, nameOf(line)]));
    const kioskNames = new Map(statement.byKiosk.map((line) => [line.kioskId, nameOf(line)]));
    const amountColumns = <T extends CostStatementAmounts>(): Array<Column<T>> => [
        { header: t("costReports.report.calls"), cell: (row) => count(row.txCount), numeric: true },
        { header: t("costReports.report.tokens"), cell: (row) => count(row.totalTokens), numeric: true },
        { header: t("costReports.report.amount"), cell: (row) => eur2(row.totalMicroEur), numeric: true },
    ];

    const figures = [
        { label: t("costReports.report.exact"), value: eur6(totals.totalMicroEur) },
        { label: t("costReports.report.provider"), value: eur6(totals.providerMicroEur) },
        { label: t("costReports.report.infra"), value: eur6(totals.infraMicroEur) },
        { label: t("costReports.report.markup"), value: eur6(totals.markupMicroEur) },
        { label: t("costReports.report.estimated"), value: eur6(totals.estimatedMicroEur) },
        { label: t("costReports.report.calls"), value: count(totals.txCount) },
        { label: t("costReports.report.tokens"), value: count(totals.totalTokens) },
        { label: t("costReports.report.images"), value: count(totals.imageCount) },
        { label: t("costReports.report.voided"), value: count(totals.voidedRowsExcluded) },
    ];

    return (
        <article className="cost-report mx-auto flex max-w-[1040px] flex-col gap-6 px-6 py-8 text-foreground print:max-w-none print:p-0">
            <header className="flex flex-wrap items-start justify-between gap-4 border-0 border-b border-solid border-border pb-4">
                <div className="flex min-w-0 flex-col gap-1">
                    <div className="text-caption font-semibold uppercase tracking-wide text-muted-strong">Andy · {t("costReports.report.title")}</div>
                    <h1 className="m-0 text-title font-semibold capitalize">{monthLabel(statement.period, lang)}</h1>
                    <div className="text-body text-muted-strong">
                        {t("costReports.report.account")}: {statement.account.name ? `${statement.account.name} · ` : ""}{statement.account.email ?? statement.accountId}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-label text-muted-foreground">
                        <CostStatementStatusBadge status={statement.status} version={statement.version} />
                        <span>
                            {statement.status === "closed" && statement.closedAt
                                ? t("costReports.report.closedNote", { date: formatDate(statement.closedAt, lang), version: statement.version })
                                : t("costReports.report.draftNote", { date: formatDate(statement.closesAt, lang) })}
                        </span>
                    </div>
                </div>
                <div className="flex flex-col items-end gap-2">
                    <div className="text-right">
                        <div className="text-caption font-medium uppercase tracking-wide text-muted-strong">{t("costReports.report.charge")}</div>
                        <div className="text-hero font-semibold tabular-nums">{formatCents(totals.chargeCents, lang)}</div>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-1.5 print:hidden">
                        <Button type="button" size="xs" variant="outline" onClick={() => window.print()}>
                            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                            {t("costReports.report.print")}
                        </Button>
                        <CostReportActions period={statement.period} userId={userId} showOpen={false} />
                    </div>
                </div>
            </header>

            <dl className="m-0 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                {figures.map((figure) => (
                    <div key={figure.label} className="rounded-lg border border-solid border-border-strong bg-card px-3 py-2 break-inside-avoid">
                        <dt className="text-caption text-muted-foreground">{figure.label}</dt>
                        <dd className="m-0 text-body font-semibold tabular-nums">{figure.value}</dd>
                    </div>
                ))}
            </dl>

            <ReportTable
                title={t("costReports.report.byProject")}
                rows={statement.byProject}
                rowKey={(line) => line.projectId}
                empty={t("costReports.report.none")}
                columns={[{ header: t("costReports.report.project"), cell: (line) => nameOf(line) }, ...amountColumns<(typeof statement.byProject)[number]>()]}
            />
            {statement.byKiosk.length > 0 ? (
                <ReportTable
                    title={t("costReports.report.byKiosk")}
                    hint={t("costReports.report.byKioskHint")}
                    rows={statement.byKiosk}
                    rowKey={(line) => line.kioskId}
                    columns={[{ header: t("costReports.report.kiosk"), cell: (line) => nameOf(line) }, ...amountColumns<(typeof statement.byKiosk)[number]>()]}
                />
            ) : null}
            <div className="grid gap-6 lg:grid-cols-2">
                <ReportTable
                    title={t("costReports.report.byKind")}
                    rows={statement.byKind}
                    rowKey={(line) => line.resourceType}
                    empty={t("costReports.report.none")}
                    columns={[{ header: t("costReports.report.kind"), cell: (line) => kind(line.resourceType) }, ...amountColumns<(typeof statement.byKind)[number]>()]}
                />
                <ReportTable
                    title={t("costReports.report.byModel")}
                    rows={statement.byModel}
                    rowKey={(line) => line.model ?? "-"}
                    empty={t("costReports.report.none")}
                    columns={[{ header: t("costReports.report.model"), cell: (line) => <span className="break-all">{line.model ?? t("costReports.report.noModel")}</span> }, ...amountColumns<(typeof statement.byModel)[number]>()]}
                />
            </div>
            <ReportTable
                title={t("costReports.report.byDay")}
                hint={t("costReports.report.daysHint")}
                rows={statement.byDay.filter((line) => line.txCount > 0)}
                rowKey={(line) => line.day}
                empty={t("costReports.report.none")}
                columns={[{ header: t("costReports.report.day"), cell: (line) => formatDay(line.day, lang) }, ...amountColumns<(typeof statement.byDay)[number]>()]}
            />

            {statement.rates.length > 0 ? (
                <section className="flex flex-col gap-1 break-inside-avoid">
                    <h2 className="m-0 text-title-sm font-semibold">{t("costReports.report.rates")}</h2>
                    <ul className="m-0 pl-5 text-label text-muted-strong">
                        {statement.rates.map((rate) => (
                            <li key={`${rate.usdToEurRate}|${rate.platformMarkupPct}|${rate.infraCostPct}`}>
                                {t("costReports.report.ratesLine", {
                                    rate: rate.usdToEurRate,
                                    markup: Math.round(rate.platformMarkupPct * 10_000) / 100,
                                    infra: Math.round(rate.infraCostPct * 10_000) / 100,
                                    count: rate.txCount,
                                })}
                            </li>
                        ))}
                    </ul>
                </section>
            ) : null}

            {statement.rows.length > 0 ? (
                <DisclosurePanel title={`${t("costReports.report.rowsTitle")} (${count(statement.rows.length)})`} subtitle={t("costReports.report.rowsHint")} className="print:hidden">
                    <ReportTable
                        rows={statement.rows}
                        rowKey={(row) => row.txId}
                        columns={[
                            { header: t("costReports.report.when"), cell: (row) => formatDateTime(row.createdAt, lang) },
                            { header: t("costReports.report.project"), cell: (row) => (row.kioskGuest && row.kioskId ? `${t("costReports.report.kiosk")} · ${kioskNames.get(row.kioskId) ?? row.kioskId}` : projectNames.get(row.projectId) ?? row.projectId) },
                            { header: t("costReports.report.kind"), cell: (row) => kind(row.resourceType) },
                            { header: t("costReports.report.model"), cell: (row) => <span className="break-all">{row.model ?? t("costReports.report.noModel")}</span> },
                            { header: t("costReports.report.tokens"), cell: (row) => count(row.totalTokens), numeric: true },
                            { header: t("costReports.report.amount"), cell: (row) => eur6(row.totalMicroEur), numeric: true },
                        ]}
                    />
                </DisclosurePanel>
            ) : null}

            <footer className="flex flex-col gap-1 border-0 border-t border-solid border-border pt-3 text-caption text-muted-foreground">
                <p className="m-0">{t("costReports.report.rounding")}</p>
                <p className="m-0 break-all">{t("costReports.report.hash")}: <span className="font-mono">{statement.contentHash}</span></p>
            </footer>
        </article>
    );
}
