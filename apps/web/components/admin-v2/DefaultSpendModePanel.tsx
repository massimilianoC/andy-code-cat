"use client";

/**
 * Superadmin → Configurazione → Crediti di servizio (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9.4): the
 * spend mode of every account without one of its own. Order: the account's own mode > this choice >
 * DEFAULT_SPEND_MODE of the environment > unlimited. Built from the Hub's settings rows, like the
 * e-mail quota panel; it saves on its own.
 */
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { INSTALLATION_SPEND_MODES, type InstallationSpendModeDto, type PlatformBillingSettingsDto } from "@andy-code-cat/contracts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { HubSegmented, HubSettingRow, HubSettingsGroup, HubSettingsRows } from "@/components/hub-v2/HubControls";
import { getAdminConfig, updateAdminConfig } from "@/lib/api/admin";
import { getToken } from "@/lib/token-store";

export function DefaultSpendModePanel() {
    const { t } = useTranslation();
    const [settings, setSettings] = useState<PlatformBillingSettingsDto | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    const load = useCallback(async () => {
        const token = getToken();
        if (!token) return;
        try {
            setSettings((await getAdminConfig(token)).billing ?? null);
            setError(null);
        } catch {
            setError(t("adminPages.config.billing.loadFailed"));
        }
    }, [t]);

    useEffect(() => { void load(); }, [load]);

    const modeLabel = (mode: InstallationSpendModeDto) => t(`adminPages.users.credits.modes.${mode}`);

    const save = async (defaultSpendMode: InstallationSpendModeDto | null) => {
        const token = getToken();
        if (!token || busy) return;
        const question = defaultSpendMode
            ? t("adminPages.config.billing.confirm", { mode: modeLabel(defaultSpendMode) })
            : t("adminPages.config.billing.confirmEnvironment");
        if (!window.confirm(question)) return;
        setBusy(true);
        try {
            const saved = await updateAdminConfig(token, { billing: { defaultSpendMode } });
            setSettings(saved.billing ?? null);
            setError(null);
        } catch {
            setError(t("adminPages.config.billing.saveFailed"));
        } finally {
            setBusy(false);
        }
    };

    return (
        <HubSettingsGroup title={t("adminPages.config.billing.title")} hint={t("adminPages.config.billing.hint")}>
            {error ? <p role="alert" className="m-0 text-label text-destructive">{error}</p> : null}
            {settings ? (
                <HubSettingsRows>
                    <HubSettingRow
                        label={t("adminPages.config.billing.defaultLabel")}
                        hint={t(`adminPages.config.billing.source.${settings.source}`)}
                    >
                        <Badge variant={settings.effectiveDefaultSpendMode === "prepaid" ? "success" : "secondary"}>
                            {modeLabel(settings.effectiveDefaultSpendMode)}
                        </Badge>
                        <HubSegmented<InstallationSpendModeDto>
                            value={settings.effectiveDefaultSpendMode}
                            options={INSTALLATION_SPEND_MODES.map((mode) => ({ value: mode, label: modeLabel(mode) }))}
                            onChange={(mode) => { if (mode !== settings.defaultSpendMode) void save(mode); }}
                            label={t("adminPages.config.billing.defaultLabel")}
                            disabled={busy}
                        />
                    </HubSettingRow>
                    {settings.defaultSpendMode !== null ? (
                        <HubSettingRow label={t("adminPages.config.billing.environmentLabel")} hint={t("adminPages.config.billing.environmentHint")}>
                            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void save(null)}>
                                {t("adminPages.config.billing.useEnvironment")}
                            </Button>
                        </HubSettingRow>
                    ) : null}
                </HubSettingsRows>
            ) : null}
            {!settings && !error ? <p className="m-0 text-label text-muted-foreground" aria-busy="true">{t("adminPages.common.loading")}</p> : null}
        </HubSettingsGroup>
    );
}
