"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { LoginForm } from "@/components/LoginForm";
import { saveSession, setPasswordChangeRequired } from "@/lib/token-store";
import type { LoginResult } from "@/lib/api";
import { AccountNotice, AccountPageCard } from "@/components/account/AccountPageCard";
import { takeLoginEmail } from "@/lib/accountLinks";
import { applySavedLanguage } from "@/lib/language";

/**
 * The sign-in card, shared by the home (`/`) and `/login`: one form, one success path.
 * Must sit inside a Suspense boundary (it reads the search params).
 */
export function LoginPanel() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const { t } = useTranslation();
    const afterOnboarding = searchParams.get("registered") === "1";
    // The address typed at sign-up, handed over in session storage (never in the URL), read once.
    const [prefillEmail, setPrefillEmail] = useState<string | undefined>(undefined);
    useEffect(() => {
        setPrefillEmail(takeLoginEmail() ?? undefined);
    }, []);

    function handleSuccess(data: LoginResult) {
        saveSession(data.accessToken, data.refreshToken);
        setPasswordChangeRequired(data.requiresPasswordChange);
        // The language saved on the account, from any browser (AH0).
        void applySavedLanguage(data.accessToken);
        // Style onboarding is offered, not imposed: the dashboard asks once and "not now" is the default.
        router.push(afterOnboarding ? "/dashboard?welcome=1" : "/dashboard");
    }

    return (
        <AccountPageCard
            title={t("login.title")}
            description={t("login.description")}
            footer={(
                <>
                    {t("login.noAccount")}{" "}
                    <a href="/register" className="text-primary hover:underline font-medium">
                        {t("login.createAccount")}
                    </a>
                </>
            )}
        >
            <div className="flex flex-col gap-4">
                {/* After sign-up: the same words whether the address was new or known (§2.2). */}
                {afterOnboarding && <AccountNotice>{t("login.registeredNotice")}</AccountNotice>}
                <LoginForm key={prefillEmail ?? ""} onSuccess={handleSuccess} prefillEmail={prefillEmail} />
            </div>
        </AccountPageCard>
    );
}
