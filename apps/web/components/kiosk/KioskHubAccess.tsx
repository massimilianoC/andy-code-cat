"use client";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, X } from "lucide-react";
import { KIOSK_ACCESS_MODES, KIOSK_GUEST_MONTHLY_MAX, KIOSK_PUBLISH_MODES, KIOSK_SPEND_CAP_MAX_EUR } from "@andy-code-cat/contracts";
import { pendingProjects } from "@/lib/kiosk/kioskHub";
import { Button } from "@/components/ui/button";
import { HubChoiceCards, HubSegmented, HubSettingRow, HubSettingsGroup, HubSettingsRows, HubTextSetting } from "@/components/hub-v2/HubControls";
import { KioskProjectRow } from "./KioskHubProjects";
import type { KioskSectionProps } from "./KioskHubDialog";

/** A whole number in [0, max], or null when the text is not one. */
function bounded(value: string, max: number, decimals = 0): number | null {
    const number = Number(value.replace(",", "."));
    if (!Number.isFinite(number) || number < 0 || number > max) return null;
    const factor = 10 ** decimals;
    return Math.round(number * factor) / factor;
}

/**
 * Accesso (KIOSK_MODE.md §12.1.9, §12.8): who may create ("Solo io" / "Anche gli ospiti"), what
 * happens to a guest's creation ("La approvo io" / "Subito"), the monthly count and spending cap,
 * and the approval queue: each waiting creation is approved onto the shelf or rejected (it stays
 * among the owner's projects).
 */
export function KioskHubAccess({ kiosk, projects, saveSettings, onDecide }: KioskSectionProps & { onDecide: (projectId: string, decision: "approve" | "reject") => Promise<boolean> }) {
    const { t } = useTranslation();
    const { settings } = kiosk;
    const [busy, setBusy] = useState<string | null>(null);
    const waiting = pendingProjects(kiosk, projects);
    const decide = (projectId: string, decision: "approve" | "reject") => {
        setBusy(projectId);
        void onDecide(projectId, decision).finally(() => setBusy(null));
    };

    return (
        <>
            {kiosk.slug ? null : <p className="m-0 rounded-lg border border-solid border-border-strong bg-card px-4 py-3 text-label text-muted-strong">{t("kioskHub.access.noAddress")}</p>}

            <HubSettingsGroup title={t("kioskHub.access.who")} hint={t("kioskHub.access.whoHint")}>
                <HubChoiceCards label={t("kioskHub.access.who")} value={settings.access}
                    options={KIOSK_ACCESS_MODES.map((mode) => ({ value: mode, label: t(`kioskHub.access.${mode}.title`), hint: t(`kioskHub.access.${mode}.hint`) }))}
                    onChange={(access) => void saveSettings({ access })} />
            </HubSettingsGroup>

            <HubSettingsGroup title={t("kioskHub.access.limits")} hint={t("kioskHub.access.limitsHint")}>
                <HubSettingsRows>
                    <HubSettingRow label={t("kioskHub.access.publish")} hint={t("kioskHub.access.publishHint")}>
                        <HubSegmented label={t("kioskHub.access.publish")} value={settings.publishMode}
                            options={KIOSK_PUBLISH_MODES.map((mode) => ({ value: mode, label: t(`kioskHub.access.publishModes.${mode}`) }))}
                            onChange={(publishMode) => void saveSettings({ publishMode })} />
                    </HubSettingRow>
                    <HubSettingRow label={t("kioskHub.access.monthly")} hint={t("kioskHub.access.monthlyHint")} htmlFor="kiosk-hub-monthly">
                        <HubTextSetting id="kiosk-hub-monthly" type="number" min={0} max={KIOSK_GUEST_MONTHLY_MAX} step={1}
                            value={String(settings.guestMonthlyCreations)}
                            onSave={(value) => {
                                const count = bounded(value, KIOSK_GUEST_MONTHLY_MAX);
                                return count === null ? Promise.resolve(false) : saveSettings({ guestMonthlyCreations: count });
                            }} />
                    </HubSettingRow>
                    <HubSettingRow label={t("kioskHub.access.spendCap")} hint={t("kioskHub.access.spendCapHint")} htmlFor="kiosk-hub-cap">
                        <HubTextSetting id="kiosk-hub-cap" type="number" min={0} max={KIOSK_SPEND_CAP_MAX_EUR} step={0.5} prefix="€"
                            value={String(settings.guestMonthlySpendCapEur)}
                            onSave={(value) => {
                                const eur = bounded(value, KIOSK_SPEND_CAP_MAX_EUR, 2);
                                return eur === null ? Promise.resolve(false) : saveSettings({ guestMonthlySpendCapEur: eur });
                            }} />
                    </HubSettingRow>
                </HubSettingsRows>
            </HubSettingsGroup>

            <HubSettingsGroup title={t("kioskHub.access.queue", { count: waiting.length })} hint={t("kioskHub.access.queueHint")}>
                {waiting.length === 0 ? (
                    <p className="m-0 rounded-lg border border-dashed border-border-strong px-4 py-6 text-center text-body text-muted-strong">{t("kioskHub.access.queueEmpty")}</p>
                ) : (
                    <ul className="m-0 flex list-none flex-col divide-y divide-solid divide-border overflow-hidden rounded-lg border border-solid border-border-strong bg-card p-0">
                        {waiting.map(({ id, project }) => (
                            <KioskProjectRow key={id} project={project} fallbackName={t("kioskHub.projects.missing")}
                                actions={
                                    <span className="flex shrink-0 gap-1">
                                        <Button type="button" size="xs" className="gap-1" disabled={busy === id || !project} onClick={() => decide(id, "approve")}>
                                            <Check className="h-3.5 w-3.5" />
                                            {t("kioskHub.access.approve")}
                                        </Button>
                                        <Button type="button" size="xs" variant="outline" className="gap-1" disabled={busy === id} onClick={() => decide(id, "reject")}>
                                            <X className="h-3.5 w-3.5" />
                                            {t("kioskHub.access.reject")}
                                        </Button>
                                    </span>
                                } />
                        ))}
                    </ul>
                )}
            </HubSettingsGroup>
        </>
    );
}
