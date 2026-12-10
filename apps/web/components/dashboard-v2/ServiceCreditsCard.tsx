"use client";

/**
 * Consumi → "Crediti di servizio" (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9.7): the balance of a
 * prepaid account and its latest credit movements, above the spend figures. An unlimited account
 * sees nothing here: its Consumi stay as they were.
 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Wallet } from "lucide-react";
import type { MyCreditsDto } from "@andy-code-cat/contracts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getMyCredits } from "@/lib/api/credits";
import { formatCredits, isExhausted } from "@/lib/credits";

const MOVEMENTS_SHOWN = 5;

export function ServiceCreditsCard({ token }: { token: string }) {
    const { t, i18n } = useTranslation();
    const locale = i18n.language || undefined;
    const [credits, setCredits] = useState<MyCreditsDto | null>(null);

    useEffect(() => {
        let live = true;
        getMyCredits(token).then((data) => { if (live) setCredits(data); }).catch(() => undefined);
        return () => { live = false; };
    }, [token]);

    if (credits?.mode !== "prepaid" || credits.balanceMicroCredits === undefined) return null;
    const exhausted = isExhausted(credits.balanceMicroCredits);
    const movements = (credits.movements ?? []).slice(0, MOVEMENTS_SHOWN);

    return (
        <Card className="mb-6">
            <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-title-sm">
                    <Wallet className="h-4 w-4 text-primary" />
                    {t("dashboard.credits.title")}
                </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className={exhausted ? "text-title font-semibold tabular-nums text-destructive" : "text-title font-semibold tabular-nums text-foreground"}>
                        {formatCredits(credits.balanceMicroCredits, locale)}
                    </span>
                    <span className="text-label text-muted-strong">{t("dashboard.credits.unit")}</span>
                </div>
                <p className="m-0 text-label text-muted-strong">{exhausted ? t("dashboard.credits.exhausted") : t("dashboard.credits.hint")}</p>
                {movements.length > 0 ? (
                    <ul className="m-0 flex list-none flex-col gap-1 p-0">
                        {movements.map((movement) => (
                            <li key={movement.movementId} className="flex items-baseline justify-between gap-3 text-label">
                                <span className="text-muted-strong">
                                    {t(movement.link ? `dashboard.credits.links.${movement.link}` : `dashboard.credits.kinds.${movement.kind}`)} · {new Date(movement.createdAt).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" })}
                                    {movement.grantState === "cancelled" ? ` · ${t("dashboard.credits.cancelled")}` : null}
                                </span>
                                <span className={movement.grantState === "cancelled" ? "font-mono tabular-nums text-muted-strong line-through" : "font-mono tabular-nums text-foreground"}>
                                    {formatCredits(movement.amountMicroCredits, locale)}
                                </span>
                            </li>
                        ))}
                    </ul>
                ) : null}
            </CardContent>
        </Card>
    );
}
