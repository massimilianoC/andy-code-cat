"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ACCOUNT_ERROR_CODES, ACCOUNT_LINK_PATHS, PASSWORD_MIN_LENGTH } from "@andy-code-cat/contracts";
import { ApiError, confirmPasswordReset } from "@/lib/api";
import { clearSession } from "@/lib/token-store";
import { takeLinkTokenFromLocation } from "@/lib/accountLinks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AccountNotice, AccountPageCard } from "@/components/account/AccountPageCard";

type State = "form" | "saving" | "done" | "invalid" | "missing";

/**
 * Landing page of the password-reset link (`/login/reset#t=…`): the token is taken from the fragment
 * (and removed from the address bar), then posted with the new password. Every session ends, this
 * browser's included.
 */
export default function ResetPasswordPage() {
    const { t } = useTranslation();
    const [state, setState] = useState<State>("form");
    const [fields, setFields] = useState({ password: "", confirm: "" });
    const [error, setError] = useState<string | null>(null);
    const token = useRef<string | null>(null);
    const read = useRef(false);

    useEffect(() => {
        if (read.current) return;
        read.current = true;
        token.current = takeLinkTokenFromLocation();
        if (!token.current) setState("missing");
    }, []);

    async function handleSubmit(event: React.FormEvent) {
        event.preventDefault();
        setError(null);
        if (fields.password !== fields.confirm) {
            setError(t("login.resetPage.mismatch"));
            return;
        }
        if (!token.current) {
            setState("missing");
            return;
        }
        setState("saving");
        try {
            await confirmPasswordReset(token.current, fields.password);
            clearSession();
            setState("done");
        } catch (err) {
            if (err instanceof ApiError && err.code === ACCOUNT_ERROR_CODES.tokenInvalid) {
                setState("invalid");
                return;
            }
            setState("form");
            setError(err instanceof Error ? err.message : t("accountPages.failed"));
        }
    }

    const footer = <a href={ACCOUNT_LINK_PATHS.login} className="text-primary hover:underline font-medium">{t("login.resetPage.login")}</a>;

    if (state === "done") {
        return (
            <AccountPageCard title={t("login.resetPage.title")} footer={footer}>
                <div className="flex flex-col gap-4">
                    <AccountNotice>{t("login.resetPage.done")}</AccountNotice>
                    <Button asChild className="w-full">
                        <a href={ACCOUNT_LINK_PATHS.login}>{t("login.resetPage.login")}</a>
                    </Button>
                </div>
            </AccountPageCard>
        );
    }

    if (state === "invalid" || state === "missing") {
        return (
            <AccountPageCard title={t("login.resetPage.title")} footer={footer}>
                <div className="flex flex-col gap-4">
                    <AccountNotice tone="error">{state === "invalid" ? t("login.resetPage.invalid") : t("login.resetPage.missing")}</AccountNotice>
                    <Button asChild variant="outline" className="w-full">
                        <a href={ACCOUNT_LINK_PATHS.forgotPassword}>{t("login.resetPage.requestNew")}</a>
                    </Button>
                </div>
            </AccountPageCard>
        );
    }

    return (
        <AccountPageCard title={t("login.resetPage.title")} description={t("login.resetPage.description")} footer={footer}>
            <form onSubmit={handleSubmit} className="flex flex-col gap-4">
                {error && <AccountNotice tone="error">{error}</AccountNotice>}
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor="reset-password">
                        {t("login.resetPage.newPassword")}{" "}
                        <span className="text-muted-foreground font-normal">{t("register.passwordHint")}</span>
                    </Label>
                    <Input
                        id="reset-password"
                        type="password"
                        required
                        autoComplete="new-password"
                        minLength={PASSWORD_MIN_LENGTH}
                        value={fields.password}
                        onChange={(event) => setFields((f) => ({ ...f, password: event.target.value }))}
                    />
                </div>
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor="reset-confirm">{t("login.resetPage.confirm")}</Label>
                    <Input
                        id="reset-confirm"
                        type="password"
                        required
                        autoComplete="new-password"
                        minLength={PASSWORD_MIN_LENGTH}
                        value={fields.confirm}
                        onChange={(event) => setFields((f) => ({ ...f, confirm: event.target.value }))}
                    />
                </div>
                <Button type="submit" disabled={state === "saving"} className="w-full mt-1">
                    {state === "saving" ? t("login.resetPage.submitting") : t("login.resetPage.submit")}
                </Button>
            </form>
        </AccountPageCard>
    );
}
