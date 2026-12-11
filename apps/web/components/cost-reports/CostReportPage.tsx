"use client";

/**
 * The page around a monthly cost report: loads the statement (the account's own, or — superadmin —
 * the account named in the URL; the API decides who may read what) and renders it. No app bar: the
 * page is meant to be read and printed on its own, in its own tab. The route wraps it in the shared
 * AuthGate (components/shell/AuthGate.tsx), so nothing paints before the session has been checked.
 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { CostStatementDto } from "@andy-code-cat/contracts";
import { ApiError } from "@/lib/api/call";
import { getCostStatement } from "@/lib/api/costStatements";
import { getToken } from "@/lib/token-store";
import { CostStatementReport } from "./CostStatementReport";

export function CostReportPage({ period, userId }: { period: string; userId?: string }) {
    const { t } = useTranslation();
    const [statement, setStatement] = useState<CostStatementDto | null>(null);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        const token = getToken();
        if (!token) return; // the AuthGate around the page has already sent a missing session to /login
        let live = true;
        getCostStatement(token, period, userId)
            .then((data) => { if (live) setStatement(data); })
            .catch((e: unknown) => {
                if (!live) return;
                if (e instanceof ApiError && e.status === 404) setError(t("costReports.report.notFound"));
                else setError(e instanceof Error ? e.message : t("costReports.loadFailed"));
            });
        return () => { live = false; };
    }, [period, userId, t]);

    if (error) return <p role="alert" className="mx-auto max-w-[1040px] px-6 py-8 text-body text-destructive">{error}</p>;
    if (!statement) return <p className="mx-auto max-w-[1040px] px-6 py-8 text-body text-muted-foreground" aria-busy="true">{t("costReports.loading")}</p>;
    return <CostStatementReport statement={statement} userId={userId} />;
}
