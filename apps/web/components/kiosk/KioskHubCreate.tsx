"use client";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, RotateCcw } from "lucide-react";
import { KIOSK_CREATE_LABEL_MAX_CHARS, KIOSK_MAX_REELS_ON, type GeneratorConfig } from "@andy-code-cat/contracts";
import { GENERATOR_LIBRARY, librarySourceOf, type GeneratorCategory } from "@/lib/generators/library";
import { isLibraryCopy, libraryCopy, reelSelectionOf, setOptionOn, setReelOn, type ReelEdit, type ReelRefusal } from "@/lib/generators/reelEditor";
import { Button } from "@/components/ui/button";
import { HubChoiceCards, HubSettingRow, HubSettingsGroup, HubSettingsRows, HubSwitch, HubTextSetting } from "@/components/hub-v2/HubControls";
import { kioskGeneratorChoices } from "@/lib/kiosk/kioskHub";
import { cn } from "@/lib/utils";
import { KioskFunctionRow } from "./KioskHubExperience";
import type { KioskSectionProps } from "./KioskHubDialog";

/**
 * Crea (KIOSK_MODE.md §12.7): the button's text and switch, the generator picked from the library
 * (the kiosk keeps a copy of its own), the reel editor (reels and options on or off, at most six
 * reels on, "torna all'originale"), and Sorprendimi. The copy is validated again by the API.
 */
export function KioskHubCreate({ kiosk, saveSettings }: KioskSectionProps) {
    const { t, i18n } = useTranslation();
    const lang = i18n.language?.startsWith("en") ? "en" : "it";
    const [refusal, setRefusal] = useState<ReelRefusal | null>(null);
    const stored = kiosk.settings.generator;
    const source = librarySourceOf(stored);
    const original = source?.generator ?? null;
    // No copy yet: the library default (Arcade's), every reel on.
    const copy: GeneratorConfig | null = stored ?? (original ? libraryCopy(original) : null);
    const selection = copy && original ? reelSelectionOf(copy, original) : {};
    // Arcade (the default kiosk) makes games only: its own library lists nothing else.
    const choices = kioskGeneratorChoices(kiosk, GENERATOR_LIBRARY);

    const pick = (category: GeneratorCategory) => {
        if (source?.category === category && stored) return;
        const entry = choices.find((candidate) => candidate.category === category);
        if (!entry) return;
        setRefusal(null);
        void saveSettings({ generator: libraryCopy(entry.generator) });
    };
    const apply = (edit: ReelEdit) => {
        if ("refused" in edit) {
            setRefusal(edit.refused);
            return;
        }
        setRefusal(null);
        void saveSettings({ generator: edit.copy });
    };

    return (
        <>
            <HubSettingsGroup title={t("kioskHub.create.button")} hint={t("kioskHub.create.buttonHint")}>
                <HubSettingsRows>
                    <HubSettingRow label={t("kioskHub.create.label")} hint={t("kioskHub.create.labelHint")} htmlFor="kiosk-hub-create-label">
                        <HubTextSetting id="kiosk-hub-create-label" value={kiosk.settings.createLabel} maxLength={KIOSK_CREATE_LABEL_MAX_CHARS}
                            placeholder={t("kioskHub.create.labelDefault")} onSave={(value) => saveSettings({ createLabel: value.trim() })} />
                    </HubSettingRow>
                    <KioskFunctionRow fn="create" kiosk={kiosk} saveSettings={saveSettings} />
                </HubSettingsRows>
            </HubSettingsGroup>

            <HubSettingsGroup title={t("kioskHub.create.generator")} hint={t("kioskHub.create.generatorHint")}>
                <HubChoiceCards<GeneratorCategory> label={t("kioskHub.create.generator")} value={source?.category ?? null}
                    options={choices.map((entry) => ({
                        value: entry.category,
                        label: t(`kioskHub.create.library.${entry.category}.title`),
                        hint: t(`kioskHub.create.library.${entry.category}.hint`, { count: entry.generator.wheels.length }),
                    }))}
                    onChange={pick} />
                {source && copy && original ? (
                    <p className="m-0 flex flex-wrap items-center gap-2 text-label text-faint">
                        {isLibraryCopy(copy, original)
                            ? t("kioskHub.create.copyOf", { name: t(`kioskHub.create.library.${source.category}.title`) })
                            : t("kioskHub.create.copyOfEdited", { name: t(`kioskHub.create.library.${source.category}.title`) })}
                        {stored && !isLibraryCopy(copy, original) ? (
                            <Button type="button" size="xs" variant="ghost" className="gap-1 text-primary" onClick={() => { setRefusal(null); void saveSettings({ generator: libraryCopy(original) }); }}>
                                <RotateCcw className="h-3.5 w-3.5" />
                                {t("kioskHub.create.restore")}
                            </Button>
                        ) : null}
                    </p>
                ) : (
                    <p className="m-0 text-label text-faint">{t("kioskHub.create.custom")}</p>
                )}
            </HubSettingsGroup>

            {copy && original ? (
                <HubSettingsGroup
                    title={t("kioskHub.create.reels")}
                    hint={t("kioskHub.create.reelsHint", { on: Object.keys(selection).length, max: KIOSK_MAX_REELS_ON })}
                >
                    {refusal ? <p role="status" className="m-0 text-label text-warning">{t(`kioskHub.create.refused.${refusal}`, { max: KIOSK_MAX_REELS_ON })}</p> : null}
                    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                        {original.wheels.map((wheel) => {
                            const on = Boolean(selection[wheel.key]);
                            return (
                                <div key={wheel.key} className={cn("flex flex-col gap-2 rounded-lg border border-solid border-border-strong bg-card p-3", !on && "opacity-60")}>
                                    <div className="flex items-center gap-2">
                                        <div className="min-w-0 flex-1">
                                            <div className="truncate text-body font-semibold">{wheel.label[lang]}</div>
                                            <div className="text-caption text-faint">{t(`kioskHub.create.roles.${wheel.role}`)}</div>
                                        </div>
                                        <HubSwitch checked={on} label={wheel.label[lang]} disabled={wheel.role === "format"}
                                            onChange={(next) => apply(setReelOn(copy, original, wheel.key, next))} />
                                    </div>
                                    {wheel.locked ? <span className="text-caption text-faint">{t("kioskHub.create.locked")}</span> : null}
                                    <div className="flex flex-wrap gap-1">
                                        {wheel.options.map((option) => {
                                            const optionOn = on && (selection[wheel.key] ?? []).includes(option.id);
                                            return (
                                                <Button key={option.id} type="button" size="xs" variant={optionOn ? "secondary" : "outline"} aria-pressed={optionOn} disabled={!on}
                                                    className={cn("gap-1", !optionOn && "text-faint")}
                                                    onClick={() => apply(setOptionOn(copy, original, wheel.key, option.id, !optionOn))}>
                                                    {optionOn ? <Check className="h-3 w-3" /> : null}
                                                    {option.label[lang]}
                                                </Button>
                                            );
                                        })}
                                    </div>
                                    {!on ? <span className="text-caption text-faint">{t("kioskHub.create.reelOff")}</span> : null}
                                </div>
                            );
                        })}
                    </div>
                    <p className="m-0 text-label text-faint">{t("kioskHub.create.formatHint")}</p>
                </HubSettingsGroup>
            ) : null}

            <HubSettingsGroup title={t("kioskHub.create.surprise")} hint={t("kioskHub.create.surpriseHint")}>
                <HubSettingsRows>
                    <KioskFunctionRow fn="surprise" kiosk={kiosk} saveSettings={saveSettings} />
                </HubSettingsRows>
            </HubSettingsGroup>
        </>
    );
}
