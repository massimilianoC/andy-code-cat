"use client";

/**
 * Superadmin "Report costi" (MONTHLY_BILLING_SPEC.md B1): a month, every account's figure for it
 * (bozza or chiuso), each with its report ↗ and exports; and the one setting of statements, the
 * e-mail on close (off by default). Settings rows are the Hub's (components/hub-v2/HubControls).
 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { COST_STATEMENT_FIRST_PERIOD, type AdminCostStatementsDto } from "@andy-code-cat/contracts";
import { Button } from "@/components/ui/button";
import { HubSettingRow, HubSettingsGroup, HubSettingsRows, HubSwitch } from "@/components/hub-v2/HubControls";
import { getAdminConfig, updateAdminConfig } from "@/lib/api/admin";
import { listAdminCostStatements } from "@/lib/api/costStatements";
import { getToken } from "@/lib/token-store";
import { CostReportActions } from "./CostReportActions";
import { CostStatementStatusBadge } from "./CostStatementStatusBadge";
import { currentPeriod, formatCents, formatDate, monthLabel, shiftPeriod } from "./format";

export function AdminCostReports() {
    const { t, i18n } = useTranslation();
    const lang = i18n.language;
    const latest = currentPeriod();
    const [period, setPeriod] = useState(latest);
    const [data, setData] = useState<AdminCostStatementsDto | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [emailOnClose, setEmailOnClose] = useState<boolean | null>(null);
    const [saving, setSaving] = useState(false);
    const [saveError, setSaveError] = useState<string | null>(null);

    useEffect(() => {
        const token = getToken();
        if (!token) return;
        getAdminConfig(token)
            .then((config) => setEmailOnClose(config.costStatements?.emailOnClose ?? false))
            .catch(() => setEmailOnClose(null));
    }, []);

    useEffect(() => {
        const token = getToken();
        if (!token) return;
        let live = true;
        setData(null);
        setError(null);
        listAdminCostStatements(token, period)
            .then((result) => { if (live) setData(result); })
            .catch((e: unknown) => { if (live) setError(e instanceof Error ? e.message : t("costReports.loadFailed")); });
        return () => { live = false; };
    }, [period, t]);

    const toggleEmail = async (next: boolean) => {
        const token = getToken();
        if (!token) return;
        setSaving(true);
        setSaveError(null);
        try {
            const saved = await updateAdminConfig(token, { costStatements: { emailOnClose: next } });
            setEmailOnClose(saved.costStatements?.emailOnClose ?? next);
        } catch {
            setSaveError(t("costReports.admin.saveFailed"));
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="flex max-w-[1200px] flex-col gap-6">
            <HubSettingsGroup
                title={monthLabel(period, lang)}
                hint={data ? (data.periodState === "due" ? t("costReports.admin.periodDue", { date: formatDate(data.closesAt, lang) }) : t("costReports.admin.periodOpen", { date: formatDate(data.closesAt, lang) })) : undefined}
                actions={(
                    <div className="flex items-center gap-1" role="group" aria-label={t("costReports.admin.month")}>
                        <Button type="button" size="icon-sm" variant="ghost" className="bg-transparent" disabled={period <= COST_STATEMENT_FIRST_PERIOD} aria-label={monthLabel(shiftPeriod(period, -1), lang)} title={monthLabel(shiftPeriod(period, -1), lang)} onClick={() => setPeriod(shiftPeriod(period, -1))}>
                            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                        </Button>
                        <Button type="button" size="icon-sm" variant="ghost" className="bg-transparent" disabled={period >= latest} aria-label={monthLabel(shiftPeriod(period, 1), lang)} title={monthLabel(shiftPeriod(period, 1), lang)} onClick={() => setPeriod(shiftPeriod(period, 1))}>
                            <ChevronRight className="h-4 w-4" aria-hidden="true" />
                        </Button>
                    </div>
                )}
            >
                {error ? <p role="alert" className="m-0 text-label text-destructive">{error}</p> : null}
                {!error && !data ? <p className="m-0 text-label text-muted-foreground" aria-busy="true">{t("costReports.loading")}</p> : null}
                {data && data.accounts.length === 0 ? <p className="m-0 text-label text-muted-foreground">{t("costReports.admin.noAccounts")}</p> : null}
                {data && data.accounts.length > 0 ? (
                    <HubSettingsRows>
                        {data.accounts.map((account) => (
                            <HubSettingRow
                                key={account.accountId}
                                label={account.email ?? t("costReports.admin.deletedAccount")}
                                hint={[account.name, t("costReports.rows", { count: account.txCount })].filter(Boolean).join(" · ")}
                            >
                                <CostStatementStatusBadge status={account.status} version={account.version} />
                                <span className="min-w-[6rem] text-right text-body font-semibold tabular-nums">{formatCents(account.chargeCents, lang)}</span>
                                <CostReportActions period={data.period} userId={account.accountId} />
                            </HubSettingRow>
                        ))}
                        <HubSettingRow label={t("costReports.admin.totalAll")} hint={t("costReports.admin.accounts", { count: data.accounts.length })}>
                            <span className="min-w-[6rem] text-right text-body font-semibold tabular-nums">{formatCents(data.totals.chargeCents, lang)}</span>
                        </HubSettingRow>
                    </HubSettingsRows>
                ) : null}
            </HubSettingsGroup>

            <HubSettingsGroup title={t("costReports.admin.emailTitle")}>
                <HubSettingsRows>
                    <HubSettingRow label={t("costReports.admin.emailLabel")} hint={t("costReports.admin.emailHint")}>
                        {saveError ? <span role="alert" className="text-caption text-destructive">{saveError}</span> : null}
                        <HubSwitch
                            checked={emailOnClose === true}
                            disabled={emailOnClose === null || saving}
                            label={t("costReports.admin.emailLabel")}
                            onChange={(next) => void toggleEmail(next)}
                        />
                    </HubSettingRow>
                </HubSettingsRows>
            </HubSettingsGroup>
        </div>
    );
}
