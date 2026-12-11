"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslation } from "react-i18next";
import { PASSWORD_MIN_LENGTH } from "@andy-code-cat/contracts";
import { register, ApiError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AccountNotice, AccountPageCard } from "@/components/account/AccountPageCard";
import { rememberLoginEmail } from "@/lib/accountLinks";
import { AndyWelcome } from "@/components/account/AndyWelcome";

export default function RegisterPage() {
    const router = useRouter();
    const { t } = useTranslation();
    const [fields, setFields] = useState({ email: "", password: "", firstName: "", lastName: "", hp: "" });
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    function set(key: keyof typeof fields, val: string) {
        setFields((f) => ({ ...f, [key]: val }));
    }

    async function handleSubmit(e: React.FormEvent) {
        e.preventDefault();
        setLoading(true);
        setError(null);
        try {
            const { hp, firstName, lastName, ...rest } = fields;
            await register({
                ...rest,
                ...(firstName.trim() ? { firstName: firstName.trim() } : {}),
                ...(lastName.trim() ? { lastName: lastName.trim() } : {}),
                ...(hp ? { hp } : {}),
            });
            // The same next step for a new and a known address: the e-mail says which it was. The
            // address goes to the sign-in page through session storage, never in the URL.
            rememberLoginEmail(fields.email);
            router.push("/login?registered=1");
        } catch (err) {
            setError(err instanceof ApiError && err.status === 429
                ? t("accountPages.tooMany")
                : err instanceof Error ? err.message : t("accountPages.failed"));
        } finally {
            setLoading(false);
        }
    }

    return (
        <div className="py-8">
        <AndyWelcome />
        <AccountPageCard
            title={t("register.title")}
            description={t("register.description")}
            footer={(
                <>
                    {t("register.haveAccount")}{" "}
                    <a href="/login" className="text-primary hover:underline font-medium">
                        {t("register.login")}
                    </a>
                </>
            )}
        >
            <form onSubmit={handleSubmit} className="flex flex-col gap-4">
                <div className="grid grid-cols-2 gap-3">
                    <div className="flex flex-col gap-1.5">
                        <Label htmlFor="reg-firstName">{t("register.firstName")}</Label>
                        <Input
                            id="reg-firstName"
                            type="text"
                            autoComplete="given-name"
                            value={fields.firstName}
                            onChange={(e) => set("firstName", e.target.value)}
                            placeholder="Mario"
                        />
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <Label htmlFor="reg-lastName">{t("register.lastName")}</Label>
                        <Input
                            id="reg-lastName"
                            type="text"
                            autoComplete="family-name"
                            value={fields.lastName}
                            onChange={(e) => set("lastName", e.target.value)}
                            placeholder="Rossi"
                        />
                    </div>
                </div>

                <div className="flex flex-col gap-1.5">
                    <Label htmlFor="reg-email">{t("register.email")}</Label>
                    <Input
                        id="reg-email"
                        type="email"
                        required
                        autoComplete="email"
                        value={fields.email}
                        onChange={(e) => set("email", e.target.value)}
                        placeholder="mario@example.com"
                    />
                </div>

                <div className="flex flex-col gap-1.5">
                    <Label htmlFor="reg-password">
                        {t("register.password")}{" "}
                        <span className="text-muted-foreground font-normal">{t("register.passwordHint")}</span>
                    </Label>
                    <Input
                        id="reg-password"
                        type="password"
                        required
                        autoComplete="new-password"
                        minLength={PASSWORD_MIN_LENGTH}
                        value={fields.password}
                        onChange={(e) => set("password", e.target.value)}
                        placeholder="••••••••"
                    />
                </div>

                {/* Honeypot: off-screen and out of the tab order; people leave it empty, bots fill it. */}
                <div aria-hidden="true" className="absolute -left-[10000px] h-px w-px overflow-hidden">
                    <Label htmlFor="reg-website">{t("register.website")}</Label>
                    <Input
                        id="reg-website"
                        type="text"
                        tabIndex={-1}
                        autoComplete="off"
                        value={fields.hp}
                        onChange={(e) => set("hp", e.target.value)}
                    />
                </div>

                {error && <AccountNotice tone="error">{error}</AccountNotice>}

                <Button type="submit" disabled={loading} className="w-full mt-1">
                    {loading ? t("register.submitting") : t("register.submit")}
                </Button>
            </form>
        </AccountPageCard>
        </div>
    );
}
