"use client";

/**
 * The links of a Vibe prompt as the reading step left them (docs/specs/STYLE_FROM_URL.md §8, U2):
 * per link, "letto" or "non leggibile: allega uno screenshot", with the server's reason on hover.
 * Shown by the Vibe composer while the brief is written and by a background run's notification.
 */
import { useTranslation } from "react-i18next";
import type { WebReferenceOutcomeDto } from "@andy-code-cat/contracts";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export function WebReferenceStatusList({ references, className }: { references: WebReferenceOutcomeDto[]; className?: string }) {
    const { t } = useTranslation();
    if (references.length === 0) return null;
    return (
        <ul className={cn("flex flex-col gap-1 text-xs", className)} aria-label={t("vibecore.links.title")} data-testid="web-reference-status">
            {references.map((reference) => {
                const ready = reference.status === "ready";
                return (
                    <li key={reference.assetId} className="flex flex-wrap items-center gap-2" title={reference.reason ?? undefined}>
                        <span className="max-w-[16rem] truncate text-muted-foreground">{reference.host ?? reference.url}</span>
                        <Badge variant={ready ? "success" : "outline"}>
                            {ready ? t("vibecore.links.ready") : t("vibecore.links.unreadable")}
                        </Badge>
                    </li>
                );
            })}
        </ul>
    );
}
