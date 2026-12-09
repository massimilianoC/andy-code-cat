"use client";

/**
 * The links of a Vibe prompt as the reading step left them (docs/specs/STYLE_FROM_URL.md §8, U2): per
 * link, the card of what was extracted (WebReferenceCard), or, for an outcome without a stored
 * reading, "letto" / "non leggibile: allega uno screenshot" with the server's reason on hover.
 * Shown by the Vibe composer while the brief is written and by a background run's notification.
 */
import { useTranslation } from "react-i18next";
import type { WebReferenceOutcomeDto } from "@andy-code-cat/contracts";
import { Badge } from "@/components/ui/badge";
import { WebReferenceCard } from "@/components/web-reference/WebReferenceCard";
import { cn } from "@/lib/utils";

export function WebReferenceStatusList({
    references,
    className,
    access,
}: {
    references: WebReferenceOutcomeDto[];
    className?: string;
    /** For the screenshot thumbnails. */
    access?: { token: string; projectId: string };
}) {
    const { t } = useTranslation();
    if (references.length === 0) return null;
    return (
        <ul className={cn("flex w-full max-w-xl flex-col gap-2 text-xs", className)} aria-label={t("vibecore.links.title")} data-testid="web-reference-status">
            {references.map((reference) => {
                const host = reference.host ?? reference.url;
                if (reference.summary) {
                    return (
                        <li key={reference.assetId}>
                            <WebReferenceCard
                                host={host}
                                summary={reference.summary}
                                access={access ? { ...access, assetId: reference.assetId } : undefined}
                            />
                        </li>
                    );
                }
                const ready = reference.status === "ready";
                return (
                    <li key={reference.assetId} className="flex flex-wrap items-center gap-2" title={reference.reason ?? undefined}>
                        <span className="max-w-[16rem] truncate text-muted-foreground">{host}</span>
                        <Badge variant={ready ? "success" : "outline"}>
                            {ready ? t("vibecore.links.ready") : t("vibecore.links.unreadable")}
                        </Badge>
                    </li>
                );
            })}
        </ul>
    );
}
