"use client";

import { useTranslation } from "react-i18next";
import type { CostStatementStatus } from "@andy-code-cat/contracts";
import { Badge } from "@/components/ui/badge";

/** Bozza (the month is open or not yet closed) or Chiuso · vN — a status pill (UI_DESIGN_SYSTEM.md §4.1). */
export function CostStatementStatusBadge({ status, version }: { status: CostStatementStatus; version: number }) {
    const { t } = useTranslation();
    if (status === "closed") {
        return <Badge variant="success" className="print:border-solid print:border-current">{t("costReports.closedVersion", { version })}</Badge>;
    }
    return <Badge variant="outline" className="border-transparent bg-warning/15 text-warning print:border-solid print:border-current">{t("costReports.draft")}</Badge>;
}
