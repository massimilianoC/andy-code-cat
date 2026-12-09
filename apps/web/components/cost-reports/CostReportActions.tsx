"use client";

/**
 * The actions of one monthly cost report, the same everywhere it is listed (Consumi, admin, the
 * report page): open ↗ in a new tab, CSV, Excel. Exports download through the authenticated helper.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ExternalLink, FileSpreadsheet, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { costReportHref, downloadCostStatement, type CostStatementFormat } from "@/lib/api/costStatements";
import { monthLabel } from "./format";

export function CostReportActions({ period, userId, showOpen = true }: { period: string; userId?: string; showOpen?: boolean }) {
    const { t, i18n } = useTranslation();
    const [busy, setBusy] = useState<CostStatementFormat | null>(null);
    const [failed, setFailed] = useState(false);
    const month = monthLabel(period, i18n.language);

    const download = async (format: CostStatementFormat) => {
        setBusy(format);
        setFailed(false);
        try {
            await downloadCostStatement(period, format, userId);
        } catch {
            setFailed(true);
        } finally {
            setBusy(null);
        }
    };

    return (
        <div className="flex flex-wrap items-center justify-end gap-1.5 print:hidden">
            {showOpen ? (
                <Button asChild size="xs" variant="outline">
                    <a href={costReportHref(period, userId)} target="_blank" rel="noopener noreferrer" aria-label={t("costReports.openAria", { month })} title={t("costReports.openAria", { month })}>
                        {t("costReports.open")}
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                </Button>
            ) : null}
            <Button type="button" size="xs" variant="ghost" className="bg-transparent" disabled={busy !== null} aria-label={t("costReports.csvAria", { month })} title={t("costReports.csvAria", { month })} onClick={() => void download("csv")}>
                <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                {t("costReports.csv")}
            </Button>
            <Button type="button" size="xs" variant="ghost" className="bg-transparent" disabled={busy !== null} aria-label={t("costReports.excelAria", { month })} title={t("costReports.excelAria", { month })} onClick={() => void download("xlsx")}>
                <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
                {t("costReports.excel")}
            </Button>
            {failed ? <span role="alert" className="text-caption text-destructive">{t("costReports.downloadFailed")}</span> : null}
        </div>
    );
}
