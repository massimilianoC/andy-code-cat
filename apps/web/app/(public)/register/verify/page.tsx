"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ACCOUNT_LINK_PATHS } from "@andy-code-cat/contracts";
import { verifyEmail, resendVerificationEmail } from "@/lib/api";
import { takeLinkTokenFromLocation } from "@/lib/accountLinks";
import { Button } from "@/components/ui/button";
import { AccountNotice, AccountPageCard } from "@/components/account/AccountPageCard";
import { AccountEmailRequestForm } from "@/components/account/AccountEmailRequestForm";

type State = "reading" | "ready" | "verifying" | "done" | "invalid" | "missing";

/**
 * Landing page of the sign-up verification link (`/register/verify#t=…`). The token is read from
 * the fragment and removed from the address bar, then posted only when the person presses "Conferma":
 * a mail scanner or a link preview that opens the page does not spend the link. A bad, used or
 * expired link offers a new one.
 */
export default function VerifyEmailPage() {
    const { t } = useTranslation();
    const [state, setState] = useState<State>("reading");
    const token = useRef<string | null>(null);

    useEffect(() => {
        if (state !== "reading") return;
        token.current = takeLinkTokenFromLocation();
        setState(token.current ? "ready" : "missing");
    }, [state]);

    function confirm() {
        if (!token.current || state !== "ready") return;
        setState("verifying");
        verifyEmail(token.current)
            .then(() => setState("done"))
            .catch(() => setState("invalid"));
    }

    return (
        <AccountPageCard
            title={t("register.verifyPage.title")}
            footer={<a href={ACCOUNT_LINK_PATHS.login} className="text-primary hover:underline font-medium">{t("register.verifyPage.login")}</a>}
        >
            {(state === "ready" || state === "verifying") && (
                <div className="flex flex-col gap-4">
                    <p className="text-sm text-muted-foreground">{t("register.verifyPage.prompt")}</p>
                    <Button type="button" className="w-full" onClick={confirm} disabled={state === "verifying"}>
                        {state === "verifying" ? t("register.verifyPage.verifying") : t("register.verifyPage.confirm")}
                    </Button>
                </div>
            )}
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
