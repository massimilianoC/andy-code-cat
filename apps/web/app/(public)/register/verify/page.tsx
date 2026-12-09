"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ACCOUNT_LINK_PATHS } from "@andy-code-cat/contracts";
import { verifyEmail, resendVerificationEmail } from "@/lib/api";
import { takeLinkTokenFromLocation } from "@/lib/accountLinks";
import { Button } from "@/components/ui/button";
import { AccountNotice, AccountPageCard } from "@/components/account/AccountPageCard";
import { AccountEmailRequestForm } from "@/components/account/AccountEmailRequestForm";

type State = "verifying" | "done" | "invalid" | "missing";

/**
 * Landing page of the sign-up verification link (`/register/verify#t=…`). The token is read from
 * the fragment, removed from the address bar and posted once; a bad, used or expired link offers a
 * new one.
 */
export default function VerifyEmailPage() {
    const { t } = useTranslation();
    const [state, setState] = useState<State>("verifying");
    const started = useRef(false);

    useEffect(() => {
        if (started.current) return;
        started.current = true;
        const token = takeLinkTokenFromLocation();
        if (!token) {
            setState("missing");
            return;
        }
        verifyEmail(token)
            .then(() => setState("done"))
            .catch(() => setState("invalid"));
    }, []);

    return (
        <AccountPageCard
            title={t("register.verifyPage.title")}
            footer={<a href={ACCOUNT_LINK_PATHS.login} className="text-primary hover:underline font-medium">{t("register.verifyPage.login")}</a>}
        >
            {state === "verifying" && <p className="text-sm text-muted-foreground">{t("register.verifyPage.verifying")}</p>}
            {state === "done" && (
                <div className="flex flex-col gap-4">
                    <AccountNotice>{t("register.verifyPage.done")}</AccountNotice>
                    <Button asChild className="w-full">
                        <a href={ACCOUNT_LINK_PATHS.login}>{t("register.verifyPage.login")}</a>
                    </Button>
                </div>
            )}
            {(state === "invalid" || state === "missing") && (
                <div className="flex flex-col gap-4">
                    <AccountNotice tone="error">
                        {state === "invalid" ? t("register.verifyPage.invalid") : t("register.verifyPage.missing")}
                    </AccountNotice>
                    <p className="text-sm text-muted-foreground">{t("register.verifyPage.resendHint")}</p>
                    <AccountEmailRequestForm
                        id="verify-resend"
                        request={resendVerificationEmail}
                        submitLabel={t("login.unverified.resend")}
                        submittingLabel={t("login.unverified.resending")}
                        sentMessage={t("login.unverified.resent")}
                    />
                </div>
            )}
        </AccountPageCard>
    );
}
