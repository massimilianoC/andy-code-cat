"use client";

import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, ChevronDown, Copy, Link2Off, Trash2 } from "lucide-react";
import { KIOSK_TITLE_MAX_CHARS } from "@andy-code-cat/contracts";
import { guideCandidates } from "@/lib/projectGuide";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { HubSegmented, HubSettingRow, HubSettingsGroup, HubSettingsRows, HubTextSetting } from "@/components/hub-v2/HubControls";
import { QrCodeMenu } from "@/components/shell/QrCodeMenu";
import { kioskPublicLinks } from "./KioskCard";
import type { KioskSectionProps } from "./KioskHubDialog";

/**
 * Info (KIOSK_MODE.md §12.6 K2): name, address (set, change, remove — Arcade is published by
 * giving it one), status, guide project (the G2 rule), the link and its QR code, delete.
 */
export function KioskHubInfo({ kiosk, projects, save, onDelete }: KioskSectionProps & { onDelete: () => void }) {
    const { t } = useTranslation();
    const [copied, setCopied] = useState(false);
    const guides = useMemo(() => guideCandidates(projects), [projects]);
    const guide = kiosk.guideProjectId ? projects.find((project) => project.id === kiosk.guideProjectId) : undefined;
    const links = kioskPublicLinks(kiosk);

    return (
        <>
            <HubSettingsGroup title={t("kioskHub.info.identity")}>
                <HubSettingsRows>
                    <HubSettingRow label={t("kioskHub.info.name")} htmlFor="kiosk-hub-title">
                        <HubTextSetting id="kiosk-hub-title" value={kiosk.title} maxLength={KIOSK_TITLE_MAX_CHARS}
                            onSave={(value) => (value.trim() ? save({ title: value.trim() }) : Promise.resolve(false))} />
                    </HubSettingRow>
                    <HubSettingRow
                        label={t("kioskHub.info.address")}
                        hint={kiosk.isDefault && !kiosk.slug ? t("kioskHub.info.arcadePersonal") : t("kioskHub.info.addressHint")}
                        htmlFor="kiosk-hub-slug"
                    >
                        <HubTextSetting id="kiosk-hub-slug" value={kiosk.slug ?? ""} maxLength={63} prefix="/k/" placeholder={kiosk.isDefault ? "arcade-di-casa" : "fiera-2026"}
                            normalize={(value) => value.toLowerCase()}
                            onSave={(value) => (value.trim() ? save({ slug: value.trim() }) : save({ slug: null }))} />
                        {kiosk.slug ? (
                            <Button type="button" variant="ghost" size="xs" className="gap-1 text-muted-strong" onClick={() => {
                                if (window.confirm(t("kioskHub.info.removeAddressConfirm", { path: kiosk.path }))) void save({ slug: null });
                            }}>
                                <Link2Off className="h-3.5 w-3.5" />
                                {t("kioskHub.info.removeAddress")}
                            </Button>
                        ) : null}
                    </HubSettingRow>
                    <HubSettingRow label={t("kioskHub.info.status")} hint={t("kioskHub.info.statusHint")}>
                        <HubSegmented label={t("kioskHub.info.status")} value={kiosk.status}
                            options={[{ value: "active", label: t("kioskHub.status.active") }, { value: "paused", label: t("kioskHub.status.paused") }]}
                            onChange={(status) => void save({ status })} />
                    </HubSettingRow>
                    <HubSettingRow label={t("kioskHub.info.guide")} hint={t("kioskHub.info.guideHint")}>
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button type="button" size="bar" variant="outline" className="max-w-[16rem] gap-1.5">
                                    <span className="truncate">{guide?.name ?? t("kioskHub.info.noGuide")}</span>
                                    <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="max-h-72 w-64 overflow-y-auto">
                                <DropdownMenuItem onSelect={() => void save({ guideProjectId: null })}>{t("kioskHub.info.noGuide")}</DropdownMenuItem>
                                {guides.map((candidate) => (
                                    <DropdownMenuItem key={candidate.id} className="gap-2" onSelect={() => void save({ guideProjectId: candidate.id })}>
                                        <span className="flex-1 truncate">{candidate.name}</span>
                                        {candidate.id === kiosk.guideProjectId ? <Check className="h-4 w-4 text-primary" /> : null}
                                    </DropdownMenuItem>
                                ))}
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </HubSettingRow>
                </HubSettingsRows>
            </HubSettingsGroup>

            <HubSettingsGroup title={t("kioskHub.info.share")} hint={links ? undefined : t("kioskHub.info.shareNoAddress")}>
                {links ? (
                    <HubSettingsRows>
                        <HubSettingRow label={t("kioskHub.info.link")} hint={links.app ? t("kioskHub.info.thirdLevelHint") : undefined}>
                            <code className="max-w-[18rem] truncate text-label text-muted-strong">{links.primary}</code>
                            <Button type="button" variant="outline" size="xs" className="gap-1" onClick={() => {
                                void navigator.clipboard?.writeText(links.primary).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1500); }).catch(() => undefined);
                            }}>
                                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                                {t("kioskHub.info.copy")}
                            </Button>
                        </HubSettingRow>
                        {links.app ? (
                            <HubSettingRow label={t("kioskHub.info.appLink")} hint={t("kioskHub.info.appLinkHint")}>
                                <code className="max-w-[18rem] truncate text-label text-muted-strong">{links.app}</code>
                            </HubSettingRow>
                        ) : null}
                        <HubSettingRow label={t("kioskHub.qr.title")} hint={t("kioskHub.info.qrHint")}>
                            <QrCodeMenu publicUrl={links.primary} betaUrl={links.app} betaLabel={t("kioskHub.qr.app")} fileName={`kiosk-${kiosk.slug}`} variant="bar" />
                        </HubSettingRow>
                    </HubSettingsRows>
                ) : null}
            </HubSettingsGroup>

            {kiosk.isDefault ? null : (
                <HubSettingsGroup title={t("kioskHub.info.danger")}>
                    <HubSettingsRows>
                        <HubSettingRow label={t("kioskHub.info.delete")} hint={t("kioskHub.info.deleteHint")}>
                            <Button type="button" variant="outline" size="bar" className="gap-1.5 text-destructive" onClick={() => {
                                if (window.confirm(t("kioskHub.info.deleteConfirm", { title: kiosk.title }))) onDelete();
                            }}>
                                <Trash2 className="h-4 w-4" />
                                {t("kioskHub.info.delete")}
                            </Button>
                        </HubSettingRow>
                    </HubSettingsRows>
                </HubSettingsGroup>
            )}
        </>
    );
}
