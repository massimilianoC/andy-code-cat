"use client";

/**
 * Superadmin → Utenti → Crediti (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9.7): one account's spend
 * mode, its service-credit balance, a grant form and the movements. Built from the Hub's settings
 * rows. Every grant carries its own idempotency key, kept while the same request is retried. A grant
 * can be cancelled ("Annulla", only the unspent part unless "tutto" is chosen) and restored, again
 * and again: each step is a linked adjustment, never an edit (§9.5).
 */
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ADMIN_GRANT_KINDS, CREDIT_CANCEL_SCOPES, type AdminAccountCreditsDto, type AdminGrantKindDto, type CreditCancelScopeDto, type CreditMovementDto, type SpendModeDto } from "@andy-code-cat/contracts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { HubSegmented, HubSettingRow, HubSettingsGroup, HubSettingsRows } from "@/components/hub-v2/HubControls";
import { adminCancelCredit, adminGrantCredits, adminRestoreCredit, adminSetSpendMode, getAdminAccountCredits } from "@/lib/api/credits";
import { ApiError } from "@/lib/api/call";
import { formatCredits, formatCreditsAsEur, isExhausted, newMovementKey } from "@/lib/credits";
import { getToken } from "@/lib/token-store";

const MODES: SpendModeDto[] = ["unlimited", "prepaid", "blocked"];
const MODE_VARIANT: Record<SpendModeDto, "secondary" | "success" | "destructive"> = { unlimited: "secondary", prepaid: "success", blocked: "destructive" };
type Unit = "eur" | "credits";

function messageOf(error: unknown, fallback: string): string {
    if (error instanceof ApiError) return error.userMessage ?? error.message ?? fallback;
    return error instanceof Error ? error.message : fallback;
}

export function UserCreditsPanel({ userId }: { userId: string }) {
    const { t, i18n } = useTranslation();
    const locale = i18n.language || undefined;
    const [data, setData] = useState<AdminAccountCreditsDto | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [unit, setUnit] = useState<Unit>("eur");
    const [amount, setAmount] = useState("");
    const [kind, setKind] = useState<AdminGrantKindDto>("gift");
    const [note, setNote] = useState("");
    const [validityDays, setValidityDays] = useState("");
    // One key per grant request: a retry after a network error keeps it, so it records once.
    const [movementKey, setMovementKey] = useState(() => newMovementKey());
    const [notice, setNotice] = useState<string | null>(null);
    const [cancelScope, setCancelScope] = useState<CreditCancelScopeDto>("unspent");

    const load = useCallback(async () => {
        const token = getToken();
        if (!token) return;
        try {
            setData(await getAdminAccountCredits(token, userId));
            setError(null);
        } catch (caught) {
            setError(messageOf(caught, t("adminPages.users.credits.loadFailed")));
        }
    }, [userId, t]);

    useEffect(() => {
        setData(null);
        setNotice(null);
        setMovementKey(newMovementKey());
        void load();
    }, [load]);

    const setMode = async (mode: SpendModeDto) => {
        const token = getToken();
        if (!token || busy || mode === data?.storedMode) return;
        if (!window.confirm(t("adminPages.users.credits.confirmMode", { mode: t(`adminPages.users.credits.modes.${mode}`) }))) return;
        setBusy(true);
        try {
            setData(await adminSetSpendMode(token, userId, mode));
            setError(null);
        } catch (caught) {
            setError(messageOf(caught, t("adminPages.users.credits.saveFailed")));
        } finally {
            setBusy(false);
        }
    };

    const grant = async () => {
        const token = getToken();
        if (!token || busy || !amount.trim()) return;
        const days = validityDays.trim() ? Number(validityDays.trim()) : undefined;
        if (days !== undefined && (!Number.isInteger(days) || days < 1)) {
            setError(t("adminPages.users.credits.validityInvalid"));
            return;
        }
        setBusy(true);
        setNotice(null);
        try {
            const result = await adminGrantCredits(token, userId, {
                movementId: movementKey,
                amount: { unit, value: amount.trim() },
                kind,
                ...(note.trim() ? { note: note.trim() } : {}),
                ...(days !== undefined ? { validityDays: days } : {}),
            });
            setNotice(result.created ? t("adminPages.users.credits.granted") : t("adminPages.users.credits.alreadyGranted"));
            setAmount("");
            setNote("");
            setValidityDays("");
            setMovementKey(newMovementKey());
            await load();
        } catch (caught) {
            // A refused request (400/409) will not succeed with the same key and other values: new key.
            if (caught instanceof ApiError && caught.status >= 400 && caught.status < 500) setMovementKey(newMovementKey());
            setError(messageOf(caught, t("adminPages.users.credits.saveFailed")));
        } finally {
            setBusy(false);
        }
    };

    /** Cancel or restore one grant; the cycle comes from the view, so a double click records once. */
    const changeGrant = async (movement: CreditMovementDto, action: "cancel" | "restore") => {
        const token = getToken();
        const grant = movement.grant;
        if (!token || busy || !grant) return;
        const question = action === "cancel"
            ? t(`adminPages.users.credits.confirmCancel.${cancelScope}`)
            : t("adminPages.users.credits.confirmRestore", { amount: formatCredits(grant.cancelledMicroCredits ?? "0", i18n.language || undefined) });
        if (!window.confirm(question)) return;
        setBusy(true);
        setNotice(null);
        try {
            const result = action === "cancel"
                ? await adminCancelCredit(token, userId, movement.movementId, { cycle: grant.cancels + 1, scope: cancelScope })
                : await adminRestoreCredit(token, userId, movement.movementId, { cycle: grant.cancels });
            setNotice(t(result.created ? `adminPages.users.credits.${action}Done` : "adminPages.users.credits.alreadyDone"));
            await load();
        } catch (caught) {
            setError(messageOf(caught, t("adminPages.users.credits.saveFailed")));
            await load();
        } finally {
            setBusy(false);
        }
    };

    if (!data) {
        return error ? <p className="text-sm text-destructive">{error}</p> : <p className="text-sm text-muted-foreground">{t("adminPages.users.credits.loading")}</p>;
    }

    const modeLabel = (mode: SpendModeDto) => t(`adminPages.users.credits.modes.${mode}`);
    const date = (value: string) => new Date(value).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" });

    return (
        <div className="flex flex-col gap-2">
            {error ? <p className="text-sm text-destructive">{error}</p> : null}
            {data.forcePrepaid ? <p className="text-sm text-warning">{t("adminPages.users.credits.forcePrepaid")}</p> : null}

            <HubSettingsGroup title={t("adminPages.users.credits.modeTitle")} hint={t("adminPages.users.credits.modeHint")}>
                <HubSettingsRows>
                    <HubSettingRow
                        label={t("adminPages.users.credits.modeLabel")}
                        hint={data.modeSource === "installation"
                            ? t("adminPages.users.credits.noRecord", {
                                mode: modeLabel(data.installationDefaultMode),
                                source: t(`adminPages.config.billing.source.${data.installationDefaultSource}`),
                            })
                            : undefined}
                    >
                        <Badge variant={MODE_VARIANT[data.effectiveMode]}>{modeLabel(data.effectiveMode)}</Badge>
                        <Badge variant="outline">{t(`adminPages.users.credits.modeSource.${data.modeSource}`)}</Badge>
                        <HubSegmented<SpendModeDto>
                            value={data.storedMode ?? data.installationDefaultMode}
                            options={MODES.map((mode) => ({ value: mode, label: modeLabel(mode) }))}
                            onChange={(mode) => void setMode(mode)}
                            label={t("adminPages.users.credits.modeLabel")}
                            disabled={busy}
                        />
                    </HubSettingRow>
                </HubSettingsRows>
            </HubSettingsGroup>

            <HubSettingsGroup title={t("adminPages.users.credits.balanceTitle")} hint={t("adminPages.users.credits.balanceHint")}>
                <HubSettingsRows>
                    <HubSettingRow label={t("adminPages.users.credits.balance")} hint={formatCreditsAsEur(data.balanceMicroCredits, locale)}>
                        <span className={isExhausted(data.balanceMicroCredits) ? "font-mono text-destructive" : "font-mono text-foreground"}>
                            {t("adminPages.users.credits.amount", { amount: formatCredits(data.balanceMicroCredits, locale) })}
                        </span>
                    </HubSettingRow>
                    <HubSettingRow label={t("adminPages.users.credits.credited")}>
                        <span className="font-mono">{t("adminPages.users.credits.amount", { amount: formatCredits(data.creditedMicroCredits, locale) })}</span>
                    </HubSettingRow>
                    <HubSettingRow label={t("adminPages.users.credits.charged")} hint={t("adminPages.users.credits.chargedHint")}>
                        <span className="font-mono">{t("adminPages.users.credits.amount", { amount: formatCredits(data.chargedMicroCredits, locale) })}</span>
                    </HubSettingRow>
                </HubSettingsRows>
            </HubSettingsGroup>

            <HubSettingsGroup title={t("adminPages.users.credits.grantTitle")} hint={t("adminPages.users.credits.grantHint")}>
                <HubSettingsRows>
                    <HubSettingRow label={t("adminPages.users.credits.grantAmount")} htmlFor="credits-amount">
                        <Input
                            id="credits-amount"
                            inputMode="decimal"
                            className="w-32"
                            value={amount}
                            placeholder={unit === "eur" ? "5,00" : "500"}
                            onChange={(event) => setAmount(event.target.value)}
                        />
                        <HubSegmented<Unit>
                            value={unit}
                            options={[{ value: "eur", label: "€" }, { value: "credits", label: t("adminPages.users.credits.unitCredits") }]}
                            onChange={setUnit}
                            label={t("adminPages.users.credits.unit")}
                        />
                    </HubSettingRow>
                    <HubSettingRow label={t("adminPages.users.credits.kind")} hint={t(`adminPages.users.credits.kindHints.${kind}`)}>
                        <HubSegmented<AdminGrantKindDto>
                            value={kind}
                            options={ADMIN_GRANT_KINDS.map((value) => ({ value, label: t(`adminPages.users.credits.kinds.${value}`) }))}
                            onChange={setKind}
                            label={t("adminPages.users.credits.kind")}
                        />
                    </HubSettingRow>
                    <HubSettingRow label={t("adminPages.users.credits.validity")} hint={t("adminPages.users.credits.validityHint")} htmlFor="credits-validity">
                        <Input id="credits-validity" inputMode="numeric" className="w-24" value={validityDays} onChange={(event) => setValidityDays(event.target.value)} />
                    </HubSettingRow>
                    <HubSettingRow label={t("adminPages.users.credits.note")} htmlFor="credits-note">
                        <Input id="credits-note" className="w-72" maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} />
                    </HubSettingRow>
                    <HubSettingRow label={notice ?? ""}>
                        <Button type="button" size="sm" disabled={busy || !amount.trim()} onClick={() => void grant()}>
                            {t("adminPages.users.credits.grant")}
                        </Button>
                    </HubSettingRow>
                </HubSettingsRows>
            </HubSettingsGroup>

            <HubSettingsGroup
                title={t("adminPages.users.credits.movementsTitle")}
                hint={t("adminPages.users.credits.cancelHint")}
                actions={(
                    <HubSegmented<CreditCancelScopeDto>
                        value={cancelScope}
                        options={CREDIT_CANCEL_SCOPES.map((value) => ({ value, label: t(`adminPages.users.credits.cancelScopes.${value}`) }))}
                        onChange={setCancelScope}
                        label={t("adminPages.users.credits.cancelScope")}
                    />
                )}
            >
                {data.movements.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t("adminPages.users.credits.noMovements")}</p>
                ) : (
                    <HubSettingsRows>
                        {data.movements.map((movement) => (
                            <HubSettingRow
                                key={movement.movementId}
                                label={`${t(movement.link ? `adminPages.users.credits.links.${movement.link}` : `adminPages.users.credits.kinds.${movement.kind}`)} · ${date(movement.createdAt)}`}
                                hint={[
                                    movement.note,
                                    movement.cancelScope ? t(`adminPages.users.credits.cancelScopes.${movement.cancelScope}`) : null,
                                    movement.link ? null : t("adminPages.users.credits.expires", { date: date(movement.expiresAt) }),
                                ].filter(Boolean).join(" · ")}
                            >
                                {movement.grant ? (
                                    <Badge variant={movement.grant.state === "cancelled" ? "destructive" : "outline"}>
                                        {t(`adminPages.users.credits.grantStates.${movement.grant.state}`)}
                                    </Badge>
                                ) : null}
                                <span className={movement.grant?.state === "cancelled" ? "font-mono text-muted-foreground line-through" : "font-mono"}>
                                    {t("adminPages.users.credits.amount", { amount: formatCredits(movement.amountMicroCredits, locale) })}
                                </span>
                                {movement.grant ? (
                                    <Button
                                        type="button"
                                        size="sm"
                                        variant="outline"
                                        disabled={busy}
                                        onClick={() => void changeGrant(movement, movement.grant!.state === "live" ? "cancel" : "restore")}
                                    >
                                        {t(movement.grant.state === "live" ? "adminPages.users.credits.cancel" : "adminPages.users.credits.restore")}
                                    </Button>
                                ) : null}
                            </HubSettingRow>
                        ))}
                    </HubSettingsRows>
                )}
            </HubSettingsGroup>
        </div>
    );
}
