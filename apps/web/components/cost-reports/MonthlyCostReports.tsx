"use client";

/**
 * "Report mensili" in the dashboard's Consumi tab (MONTHLY_BILLING_SPEC.md B1): one line per month
 * since the first statement month — month, total, bozza/chiuso — with the report ↗ and the CSV and
 * Excel exports. Built on the Consumi tab's own card.
 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { CalendarRange } from "lucide-react";
import type { CostStatementSummaryDto } from "@andy-code-cat/contracts";
import { UsageCard } from "@/components/dashboard/UsageDashboard";
import { listMyCostStatements } from "@/lib/api/costStatements";
import { CostReportActions } from "./CostReportActions";
import { CostStatementStatusBadge } from "./CostStatementStatusBadge";
import { formatCents, formatDate, monthLabel } from "./format";

export function MonthlyCostReports({ token }: { token: string }) {
    const { t, i18n } = useTranslation();
    const [statements, setStatements] = useState<CostStatementSummaryDto[] | null>(null);
    const [failed, setFailed] = useState(false);
    const lang = i18n.language;

    useEffect(() => {
        let live = true;
        listMyCostStatements(token)
            .then((data) => { if (live) setStatements(data.statements); })
            .catch(() => { if (live) setFailed(true); });
        return () => { live = false; };
    }, [token]);

    return (
        <section aria-labelledby="monthly-cost-reports" className="mt-4">
            <UsageCard title={t("costReports.title")} icon={<CalendarRange className="h-3.5 w-3.5" />}>
                <p id="monthly-cost-reports" className="m-0 mb-2 text-label text-muted-foreground">{t("costReports.hint")}</p>
                {failed ? <p role="alert" className="m-0 text-label text-destructive">{t("costReports.loadFailed")}</p> : null}
                {!failed && !statements ? <p className="m-0 text-label text-muted-foreground" aria-busy="true">{t("costReports.loading")}</p> : null}
                {statements && statements.length === 0 ? <p className="m-0 text-label text-muted-foreground">{t("costReports.empty")}</p> : null}
                {statements && statements.length > 0 ? (
                    <ul className="m-0 flex list-none flex-col divide-y divide-solid divide-border p-0">
                        {statements.map((statement) => (
                            <li key={statement.period} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
                                <div className="min-w-[10rem] flex-1">
                                    <div className="text-body font-medium capitalize text-foreground">{monthLabel(statement.period, lang)}</div>
                                    <div className="text-caption text-muted-foreground">
                                        {t("costReports.rows", { count: statement.txCount })}
                                        {statement.status === "draft" ? ` · ${t("costReports.closesOn", { date: formatDate(statement.closesAt, lang) })}` : null}
                                    </div>
                                </div>
                                <CostStatementStatusBadge status={statement.status} version={statement.version} />
                                <div className="min-w-[6rem] text-right text-body font-semibold tabular-nums text-foreground">{formatCents(statement.chargeCents, lang)}</div>
                                <CostReportActions period={statement.period} />
                            </li>
                        ))}
                    </ul>
                ) : null}
            </UsageCard>
        </section>
    );
}
