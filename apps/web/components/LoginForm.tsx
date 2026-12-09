"use client";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ACCOUNT_ERROR_CODES, ACCOUNT_LINK_PATHS } from "@andy-code-cat/contracts";
import { ApiError, login, resendVerificationEmail, type LoginResult } from "../lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AccountNotice } from "@/components/account/AccountPageCard";

interface LoginFormProps {
    /**
     * Called after a successful login.
     * The parent is responsible for persisting the tokens and closing any modal.
     */
    onSuccess: (result: LoginResult) => void;
    /**
     * When true, the form uses compact modal-friendly styling instead of the
     * full-page card layout.
     */
    embedded?: boolean;
    /** Pre-fill the email field (e.g. passed from the registration flow). */
    prefillEmail?: string;
}

type Refusal = { kind: "error"; message: string } | { kind: "unverified" } | null;

export function LoginForm({ onSuccess, embedded = false, prefillEmail }: LoginFormProps) {
    const { t } = useTranslation();
    const [fields, setFields] = useState({ email: prefillEmail ?? "", password: "" });
    const [loading, setLoading] = useState(false);
    const [refusal, setRefusal] = useState<Refusal>(null);
    const [resend, setResend] = useState<"idle" | "sending" | "sent">("idle");

    function set(key: "email" | "password", val: string) {
        setFields((f) => ({ ...f, [key]: val }));
    }

    async function handleSubmit(e: React.FormEvent) {
        e.preventDefault();
        setLoading(true);
        setRefusal(null);
        setResend("idle");
        try {
            const data = await login(fields);
            onSuccess(data);
        } catch (err) {
            if (err instanceof ApiError && err.code === ACCOUNT_ERROR_CODES.emailNotVerified) {
                setRefusal({ kind: "unverified" });
            } else if (err instanceof ApiError && err.code === ACCOUNT_ERROR_CODES.accountSuspended) {
                setRefusal({ kind: "error", message: t("login.suspended") });
            } else {
                setRefusal({ kind: "error", message: err instanceof Error ? err.message : t("login.failed") });
            }
        } finally {
            setLoading(false);
        }
    }

    async function handleResend() {
        setResend("sending");
        try {
            await resendVerificationEmail(fields.email.trim());
            setResend("sent");
        } catch (err) {
            setResend("idle");
            setRefusal({ kind: "error", message: err instanceof ApiError && err.status === 429 ? t("accountPages.tooMany") : t("accountPages.failed") });
        }
    }

    return (
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            {refusal?.kind === "error" && <AccountNotice tone="error">{refusal.message}</AccountNotice>}
            {refusal?.kind === "unverified" && (
                <AccountNotice>
                    <p className="font-medium">{t("login.unverified.title")}</p>
                    <p className="mt-1">{resend === "sent" ? t("login.unverified.resent") : t("login.unverified.body")}</p>
                    {resend !== "sent" && (
                        <Button type="button" variant="outline" size="sm" className="mt-2" disabled={resend === "sending"} onClick={() => void handleResend()}>
                            {resend === "sending" ? t("login.unverified.resending") : t("login.unverified.resend")}
                        </Button>
                    )}
                </AccountNotice>
            )}

            <div className="flex flex-col gap-1.5">
                <Label htmlFor="login-email">{t("login.email")}</Label>
                <Input
                    id="login-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={fields.email}
                    onChange={(e) => set("email", e.target.value)}
                    placeholder="mario@example.com"
                />
            </div>

            <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                    <Label htmlFor="login-password">{t("login.password")}</Label>
                    {!embedded && (
                        <a href={ACCOUNT_LINK_PATHS.forgotPassword} className="text-xs text-primary hover:underline">
                            {t("login.forgot")}
                        </a>
                    )}
                </div>
                <Input
                    id="login-password"
                    type="password"
                    required
                    autoComplete="current-password"
                    value={fields.password}
                    onChange={(e) => set("password", e.target.value)}
                    placeholder="••••••••"
                />
            </div>

            <Button type="submit" disabled={loading} className={embedded ? "self-end min-w-28" : "w-full mt-1"}>
                {loading ? t("login.submitting") : t("login.submit")}
            </Button>
        </form>
    );
}
