"use client";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AccountNotice } from "./AccountPageCard";

/**
 * One address and a button: the forgot-password request and the verification resend. The API
 * answers the same for every address, so after sending the form only says what will happen if the
 * address has an account.
 */
export function AccountEmailRequestForm({ id, request, submitLabel, submittingLabel, sentMessage, initialEmail = "" }: {
    id: string;
    request: (email: string) => Promise<unknown>;
    submitLabel: string;
    submittingLabel: string;
    sentMessage: string;
    initialEmail?: string;
}) {
    const { t } = useTranslation();
    const [email, setEmail] = useState(initialEmail);
    const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
    const [error, setError] = useState<string | null>(null);

    async function handleSubmit(event: React.FormEvent) {
        event.preventDefault();
        setState("sending");
        setError(null);
        try {
            await request(email.trim());
            setState("sent");
        } catch (err) {
            setState("idle");
            setError(err instanceof ApiError && err.status === 429 ? t("accountPages.tooMany") : err instanceof Error ? err.message : t("accountPages.failed"));
        }
    }

    if (state === "sent") return <AccountNotice>{sentMessage}</AccountNotice>;

    return (
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            {error && <AccountNotice tone="error">{error}</AccountNotice>}
            <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${id}-email`}>{t("login.email")}</Label>
                <Input
                    id={`${id}-email`}
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="mario@example.com"
                />
            </div>
            <Button type="submit" disabled={state === "sending"} className="w-full">
                {state === "sending" ? submittingLabel : submitLabel}
            </Button>
        </form>
    );
}
