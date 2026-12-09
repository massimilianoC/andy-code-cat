"use client";

import { useTranslation } from "react-i18next";
import { ACCOUNT_LINK_PATHS } from "@andy-code-cat/contracts";
import { requestPasswordReset } from "@/lib/api";
import { AccountPageCard } from "@/components/account/AccountPageCard";
import { AccountEmailRequestForm } from "@/components/account/AccountEmailRequestForm";

/** "Password dimenticata": asks for a reset link. The answer is the same for any address. */
export default function ForgotPasswordPage() {
    const { t } = useTranslation();
    return (
        <AccountPageCard
            title={t("login.forgotPage.title")}
            description={t("login.forgotPage.description")}
            footer={<a href={ACCOUNT_LINK_PATHS.login} className="text-primary hover:underline font-medium">{t("login.forgotPage.back")}</a>}
        >
            <AccountEmailRequestForm
                id="forgot"
                request={requestPasswordReset}
                submitLabel={t("login.forgotPage.submit")}
                submittingLabel={t("login.forgotPage.submitting")}
                sentMessage={t("login.forgotPage.sent")}
            />
        </AccountPageCard>
    );
}
