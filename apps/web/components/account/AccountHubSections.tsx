"use client";

/**
 * The Account Hub's own sections (docs/specs/ACCOUNT_HUB_AND_PROJECT_TREE.md §4, AH1): Info,
 * Profilo, Sicurezza, Preferenze. Built from the Hub's settings controls (HubControls, the Kiosk
 * Hub's), the voluntary PasswordChangeDialog and the saved language (lib/language.ts). The other
 * sections are existing components given props (AccountHubDialog).
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { AccountHubDto } from "@andy-code-cat/contracts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { HubSegmented, HubSettingRow, HubSettingsGroup, HubSettingsRows, HubTextSetting } from "@/components/hub-v2/HubControls";
import { PasswordChangeDialog } from "@/components/PasswordChangeDialog";
import { UI_LANGUAGES, chooseLanguage, currentUiLanguage, type UiLanguage } from "@/lib/language";

/** What a section receives: the account, whose view it is, and the owner's one way to save. */
export interface AccountSectionProps {
    account: AccountHubDto;
    /** True in the superadmin's view of another account: read, and act only through admin routes. */
    asSuperadmin: boolean;
    /** PATCH /v1/users/me/account (owner only); resolves true when saved. */
    save: (patch: { name?: string; firstName?: string; lastName?: string }) => Promise<boolean>;
}

function formatDate(iso: string, locale: string): string {
    return new Date(iso).toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric" });
}

/** Info: the space (the account project), its future address, the account's state. */
export function AccountHubInfo({ account, asSuperadmin, save }: AccountSectionProps) {
    const { t, i18n } = useTranslation();
    return (
        <>
            <HubSettingsGroup title={t("accountHub.info.space")} hint={t("accountHub.info.spaceHint")}>
                <HubSettingsRows>
                    <HubSettingRow label={t("accountHub.info.name")} hint={t("accountHub.info.nameHint")} htmlFor="account-hub-name">
                        {asSuperadmin ? (
                            <span className="text-body">{account.project.name}</span>
                        ) : (
                            <HubTextSetting id="account-hub-name" value={account.project.name} maxLength={80}
                                onSave={(value) => (value.trim() ? save({ name: value.trim() }) : Promise.resolve(false))} />
                        )}
                    </HubSettingRow>
                    <HubSettingRow label={t("accountHub.info.address")} hint={t("accountHub.info.addressHint")}>
                        <span className="text-label text-faint">{t("accountHub.info.addressLater")}</span>
                    </HubSettingRow>
                    <HubSettingRow label={t("accountHub.info.since")}>
                        <span className="text-label text-muted-strong">{formatDate(account.user.createdAt, i18n.language || "it")}</span>
                    </HubSettingRow>
                </HubSettingsRows>
            </HubSettingsGroup>
            {asSuperadmin ? (
                <HubSettingsGroup title={t("accountHub.info.superadmin")} hint={t("accountHub.info.superadminHint")}>
                    <HubSettingsRows>
                        <HubSettingRow label={t("accountHub.info.state")}>
                            <span className="flex flex-wrap gap-1.5">
                                <Badge variant={account.user.isBlocked ? "destructive" : "outline"}>{t(account.user.isBlocked ? "accountHub.info.blocked" : "accountHub.info.active")}</Badge>
                                {account.user.roles.map((role) => <Badge key={role} variant="secondary">{role}</Badge>)}
                            </span>
                        </HubSettingRow>
                        <HubSettingRow label={t("accountHub.info.manage")} hint={t("accountHub.info.manageHint")}>
                            <Button asChild variant="outline" size="xs"><a href="/admin/users">{t("accountHub.info.openUsers")}</a></Button>
                        </HubSettingRow>
                    </HubSettingsRows>
                </HubSettingsGroup>
            ) : null}
        </>
    );
}

/** Profilo: the person's name; the e-mail is read-only until a verified change exists (SP1 has none). */
export function AccountHubProfile({ account, asSuperadmin, save }: AccountSectionProps) {
    const { t } = useTranslation();
    const nameField = (field: "firstName" | "lastName", id: string) => asSuperadmin
        ? <span className="text-body">{account.user[field] || "—"}</span>
        : <HubTextSetting id={id} value={account.user[field] ?? ""} maxLength={100} onSave={(value) => save({ [field]: value.trim() })} />;
    return (
        <HubSettingsGroup title={t("accountHub.profile.title")}>
            <HubSettingsRows>
                <HubSettingRow label={t("accountHub.profile.firstName")} htmlFor="account-hub-first">{nameField("firstName", "account-hub-first")}</HubSettingRow>
                <HubSettingRow label={t("accountHub.profile.lastName")} htmlFor="account-hub-last">{nameField("lastName", "account-hub-last")}</HubSettingRow>
                <HubSettingRow label={t("accountHub.profile.email")} hint={t(asSuperadmin ? "accountHub.profile.emailAdminHint" : "accountHub.profile.emailHint")}>
                    <span className="flex flex-wrap items-center gap-2">
                        <span className="text-body">{account.user.email}</span>
                        <Badge variant={account.user.emailVerified ? "outline" : "secondary"}>
                            {t(account.user.emailVerified ? "accountHub.profile.verified" : "accountHub.profile.unverified")}
                        </Badge>
                    </span>
                </HubSettingRow>
            </HubSettingsRows>
        </HubSettingsGroup>
    );
}

/**
 * Sicurezza: change the password (the voluntary dialog) and sign out of every device. Both end
 * every session; the owner signs in again. The superadmin can sign another account out.
 */
export function AccountHubSecurity({ account, asSuperadmin, token, onRevoke }: Omit<AccountSectionProps, "save"> & {
    token: string;
    /** Ends the sessions (the owner's own, or the account's for the superadmin); resolves true when done. */
    onRevoke: () => Promise<boolean>;
}) {
    const { t } = useTranslation();
    const [passwordOpen, setPasswordOpen] = useState(false);
    const [revoking, setRevoking] = useState(false);
    const [done, setDone] = useState(false);
    const revoke = async () => {
        if (!window.confirm(t(asSuperadmin ? "accountHub.security.revokeConfirmAdmin" : "accountHub.security.revokeConfirm", { email: account.user.email }))) return;
        setRevoking(true);
        try {
            setDone(await onRevoke());
        } finally {
            setRevoking(false);
        }
    };
    return (
        <>
            <HubSettingsGroup title={t("accountHub.security.title")}>
                <HubSettingsRows>
                    {asSuperadmin ? null : (
                        <HubSettingRow label={t("accountHub.security.password")} hint={t("accountHub.security.passwordHint")}>
                            <Button type="button" variant="outline" size="xs" onClick={() => setPasswordOpen(true)}>{t("accountHub.security.changePassword")}</Button>
                        </HubSettingRow>
                    )}
                    <HubSettingRow label={t("accountHub.security.sessions")} hint={t(asSuperadmin ? "accountHub.security.sessionsAdminHint" : "accountHub.security.sessionsHint")}>
                        {done ? (
                            <span role="status" className="text-label text-success">{t("accountHub.security.revoked")}</span>
                        ) : (
                            <Button type="button" variant="outline" size="xs" disabled={revoking} onClick={() => void revoke()}>{t("accountHub.security.revoke")}</Button>
                        )}
                    </HubSettingRow>
                </HubSettingsRows>
            </HubSettingsGroup>
            {asSuperadmin ? null : (
                <PasswordChangeDialog open={passwordOpen} token={token} onCompleted={() => setPasswordOpen(false)} voluntary={{ onCancel: () => setPasswordOpen(false) }} />
            )}
        </>
    );
}

/** Preferenze: the interface language, saved on the account (AH0). */
export function AccountHubPreferences({ token }: { token: string }) {
    const { t } = useTranslation();
    const [language, setLanguage] = useState<UiLanguage>(currentUiLanguage());
    const [failed, setFailed] = useState(false);
    return (
        <HubSettingsGroup title={t("accountHub.preferences.title")}>
            <HubSettingsRows>
                <HubSettingRow label={t("accountHub.preferences.language")} hint={failed ? t("accountHub.preferences.notSaved") : t("accountHub.preferences.languageHint")}>
                    <HubSegmented<UiLanguage>
                        label={t("accountHub.preferences.language")}
                        value={language}
                        options={UI_LANGUAGES.map((code) => ({ value: code, label: t(`lang.${code}`) }))}
                        onChange={(next) => {
                            setLanguage(next);
                            void chooseLanguage(next, token).then((saved) => setFailed(!saved));
                        }}
                    />
                </HubSettingRow>
            </HubSettingsRows>
        </HubSettingsGroup>
    );
}
