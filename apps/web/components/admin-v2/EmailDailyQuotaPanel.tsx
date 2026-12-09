"use client";

/**
 * Superadmin → E-mail in uscita, above the log: today's sending against the daily cap, the queue by
 * priority, critical mail held by a full day, and the cap itself (PROJECT_HUB_SPEC.md §6.1). Built
 * from the Hub's settings rows, like the statement settings of Report costi.
 */
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { DEFAULT_EMAIL_DAILY_CAP, EMAIL_PRIORITIES, type EmailDailyQuotaDto, type EmailPriority } from "@andy-code-cat/contracts";
import { Badge } from "@/components/ui/badge";
import { HubSettingRow, HubSettingsGroup, HubSettingsRows, HubTextSetting } from "@/components/hub-v2/HubControls";
import { updateAdminConfig } from "@/lib/api/admin";
import { getEmailQuota } from "@/lib/api/adminRecords";
import { getToken } from "@/lib/token-store";
import { emailQuotaState, parseDailyCap, type EmailQuotaState } from "./emailQuota";

const STATE_VARIANT: Record<EmailQuotaState, "success" | "secondary" | "outline" | "destructive"> = {
    open: "success",
    bulkPaused: "secondary",
    criticalOnly: "outline",
    full: "destructive",
};

const PRIORITY_VARIANT: Record<EmailPriority, "destructive" | "secondary" | "outline"> = {
    critical: "destructive",
    transactional: "secondary",
    bulk: "outline",
};

export function EmailDailyQuotaPanel() {
    const { t } = useTranslation();
    const [quota, setQuota] = useState<EmailDailyQuotaDto | null>(null);
    const [error, setError] = useState<string | null>(null);

    const load = useCallback(async () => {
        const token = getToken();
        if (!token) return;
        try {
            setQuota(await getEmailQuota(token));
            setError(null);
        } catch {
            setError(t("adminPages.records.emails.quota.loadFailed"));
        }
    }, [t]);

    useEffect(() => { void load(); }, [load]);

    const saveCap = async (text: string): Promise<boolean> => {
        const token = getToken();
        const dailyCap = parseDailyCap(text);
        if (!token) return false;
        if (dailyCap === null) {
            setError(t("adminPages.records.emails.quota.capInvalid"));
            return false;
        }
        try {
            await updateAdminConfig(token, { email: { dailyCap } });
            await load();
            return true;
        } catch {
            setError(t("adminPages.records.emails.quota.saveFailed"));
            return false;
        }
    };

    const state = quota ? emailQuotaState(quota) : null;
    return (
        <HubSettingsGroup
            title={t("adminPages.records.emails.quota.title")}
            hint={quota ? t("adminPages.records.emails.quota.hint", {
                day: quota.day,
                time: new Date(quota.resetsAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            }) : undefined}
        >
            {error ? <p role="alert" className="m-0 text-label text-destructive">{error}</p> : null}
            {quota && quota.criticalHeld > 0 ? (
                <p role="alert" className="m-0 text-label text-destructive">
                    {t("adminPages.records.emails.quota.criticalHeld", { count: quota.criticalHeld })}
                    {quota.criticalHeldAt ? ` (${new Date(quota.criticalHeldAt).toLocaleTimeString()})` : null}
                </p>
            ) : null}
            {quota && state ? (
                <HubSettingsRows>
                    <HubSettingRow
                        label={t("adminPages.records.emails.quota.today")}
                        hint={t("adminPages.records.emails.quota.todayHint", quota.sent)}
                    >
                        <span className="text-body font-semibold tabular-nums">
                            {t("adminPages.records.emails.quota.of", { sent: quota.sent.total, cap: quota.cap })}
                        </span>
                        <Badge variant={STATE_VARIANT[state]}>{t(`adminPages.records.emails.quota.state.${state}`)}</Badge>
                    </HubSettingRow>
                    <HubSettingRow label={t("adminPages.records.emails.quota.queued")} hint={t("adminPages.records.emails.quota.queuedHint")}>
                        {EMAIL_PRIORITIES.map((priority) => (
                            <Badge key={priority} variant={quota.queued[priority] > 0 ? PRIORITY_VARIANT[priority] : "outline"}>
                                {`${t(`adminPages.records.emails.quota.priority.${priority}`)} ${quota.queued[priority]}`}
                            </Badge>
                        ))}
                    </HubSettingRow>
                    <HubSettingRow
                        label={t("adminPages.records.emails.quota.cap")}
                        htmlFor="email-daily-cap"
                        hint={t("adminPages.records.emails.quota.capHint", {
                            bulk: quota.limits.bulk,
                            transactional: quota.limits.transactional,
                            fallback: DEFAULT_EMAIL_DAILY_CAP,
                        })}
                    >
                        {quota.capSource === "default" ? <Badge variant="outline">{t("adminPages.records.emails.quota.capDefault")}</Badge> : null}
                        <HubTextSetting id="email-daily-cap" type="number" min={0} max={100000} step={1} value={String(quota.cap)} onSave={saveCap} />
                    </HubSettingRow>
                </HubSettingsRows>
            ) : null}
            {!quota && !error ? <p className="m-0 text-label text-muted-foreground" aria-busy="true">{t("adminPages.common.loading")}</p> : null}
        </HubSettingsGroup>
    );
}
