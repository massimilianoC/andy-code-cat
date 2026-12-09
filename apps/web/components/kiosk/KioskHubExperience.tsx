"use client";

import { useTranslation } from "react-i18next";
import { Check } from "lucide-react";
import { KIOSK_CARD_FIELDS, KIOSK_FUNCTIONS, KIOSK_VIEWS, type KioskFunction } from "@andy-code-cat/contracts";
import { toggleInOrder } from "@/lib/kiosk/kioskHub";
import { Button } from "@/components/ui/button";
import { HubChoiceCards, HubSettingRow, HubSettingsGroup, HubSettingsRows, HubSwitch } from "@/components/hub-v2/HubControls";
import type { KioskSectionProps } from "./KioskHubDialog";

/** One switch per Arcade function, shared by Esperienza and Crea (the same setting). */
export function KioskFunctionRow({ fn, kiosk, saveSettings }: Pick<KioskSectionProps, "kiosk" | "saveSettings"> & { fn: KioskFunction }) {
    const { t } = useTranslation();
    const on = kiosk.settings.functions.includes(fn);
    return (
        <HubSettingRow label={t(`kioskHub.functions.${fn}.title`)} hint={t(`kioskHub.functions.${fn}.hint`)}>
            <HubSwitch checked={on} label={t(`kioskHub.functions.${fn}.title`)}
                onChange={() => void saveSettings({ functions: toggleInOrder(kiosk.settings.functions, fn, KIOSK_FUNCTIONS) })} />
        </HubSettingRow>
    );
}

/**
 * Esperienza (KIOSK_MODE.md §12.1.6–7): the view the kiosk opens with, the guest's view switch, the
 * fields of each card (cover and title always) and Arcade's functions as switches.
 */
export function KioskHubExperience({ kiosk, saveSettings }: KioskSectionProps) {
    const { t } = useTranslation();
    const { settings } = kiosk;
    return (
        <>
            <HubSettingsGroup title={t("kioskHub.experience.view")} hint={t("kioskHub.experience.viewHint")}>
                <HubChoiceCards label={t("kioskHub.experience.view")} value={settings.view}
                    options={KIOSK_VIEWS.map((view) => ({ value: view, label: t(`kioskHub.view.${view}.title`), hint: t(`kioskHub.view.${view}.hint`) }))}
                    onChange={(view) => void saveSettings({ view })} />
                <HubSettingsRows>
                    <HubSettingRow label={t("kioskHub.experience.guestSwitch")} hint={t("kioskHub.experience.guestSwitchHint")}>
                        <HubSwitch checked={settings.guestCanSwitchView} label={t("kioskHub.experience.guestSwitch")}
                            onChange={(guestCanSwitchView) => void saveSettings({ guestCanSwitchView })} />
                    </HubSettingRow>
                </HubSettingsRows>
            </HubSettingsGroup>

            <HubSettingsGroup title={t("kioskHub.experience.fields")} hint={t("kioskHub.experience.fieldsHint")}>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("kioskHub.experience.fields")}>
                    {(["cover", "title"] as const).map((field) => (
                        <Button key={field} type="button" size="xs" variant="secondary" disabled aria-pressed className="gap-1">
                            <Check className="h-3.5 w-3.5" />
                            {t(`kioskHub.fields.${field}`)}
                        </Button>
                    ))}
                    {KIOSK_CARD_FIELDS.map((field) => {
                        const on = settings.cardFields.includes(field);
                        return (
                            <Button key={field} type="button" size="xs" variant={on ? "default" : "outline"} aria-pressed={on} className="gap-1"
                                onClick={() => void saveSettings({ cardFields: toggleInOrder(settings.cardFields, field, KIOSK_CARD_FIELDS) })}>
                                {on ? <Check className="h-3.5 w-3.5" /> : null}
                                {t(`kioskHub.fields.${field}`)}
                            </Button>
                        );
                    })}
                </div>
            </HubSettingsGroup>

            <HubSettingsGroup title={t("kioskHub.experience.functions")} hint={t("kioskHub.experience.functionsHint")}>
                <HubSettingsRows>
                    {KIOSK_FUNCTIONS.map((fn) => <KioskFunctionRow key={fn} fn={fn} kiosk={kiosk} saveSettings={saveSettings} />)}
                </HubSettingsRows>
            </HubSettingsGroup>
        </>
    );
}
