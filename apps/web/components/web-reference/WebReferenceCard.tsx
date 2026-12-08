"use client";

/**
 * What a link read as a style reference gave, at a glance (docs/specs/WEB_REFERENCE_MODULE.md §7):
 * palette swatches with their hex values, heading and body fonts, theme, corners and density, a few
 * CSS variables, where the tokens come from, and the desktop screenshot when there is one. An
 * unreadable link shows the reason and the next step. One card, used by the Vibe composer, the
 * background-run notification and the Project Hub.
 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { WebReferenceSummaryDto } from "@andy-code-cat/contracts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ApiError, downloadWebReferenceScreenshotDataUrl } from "@/lib/api";
import { cn } from "@/lib/utils";
import { fontsOf, isReadable, rereadErrorKey, sourceKey, swatchesOf, variablesOf } from "./webReferenceCardModel";

export interface WebReferenceCardProps {
    host: string;
    summary: WebReferenceSummaryDto;
    /** For the screenshot thumbnail (authenticated) and "Rileggi". */
    access?: { token: string; projectId: string; assetId: string };
    /** Shows "Rileggi"; resolves with the new summary, or throws an ApiError. */
    onReread?: () => Promise<void>;
    className?: string;
}

export function WebReferenceCard({ host, summary, access, onReread, className }: WebReferenceCardProps) {
    const { t } = useTranslation();
    const [shot, setShot] = useState<string | null>(null);
    const [rereading, setRereading] = useState(false);
    const [rereadError, setRereadError] = useState<string | null>(null);
    const readable = isReadable(summary);

    useEffect(() => {
        if (!summary.hasScreenshot || !access) {
            setShot(null);
            return;
        }
        let live = true;
        downloadWebReferenceScreenshotDataUrl(access.token, access.projectId, access.assetId)
            .then((url) => { if (live) setShot(url); })
            .catch(() => { if (live) setShot(null); });
        return () => { live = false; };
    }, [summary.hasScreenshot, summary.readAt, access?.token, access?.projectId, access?.assetId]);

    const reread = async () => {
        if (!onReread) return;
        setRereading(true);
        setRereadError(null);
        try {
            await onReread();
        } catch (error) {
            setRereadError(t(rereadErrorKey(error instanceof ApiError ? error.status : undefined)));
        } finally {
            setRereading(false);
        }
    };

    const swatches = swatchesOf(summary);
    const fonts = fontsOf(summary);
    const variables = variablesOf(summary);
    const source = sourceKey(summary);

    return (
        <article
            className={cn("flex flex-col gap-2 rounded-md border border-border-strong bg-surface-2 p-3 text-left text-label", className)}
            aria-label={t("webReference.card.aria", { host })}
            data-testid="web-reference-card"
        >
            <header className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-medium text-foreground">{host}</span>
                <Badge variant={readable ? "success" : "outline"}>
                    {readable ? t("vibecore.links.ready") : t("vibecore.links.unreadable")}
                </Badge>
                {onReread ? (
                    <Button type="button" size="xs" variant="outline" onClick={reread} disabled={rereading} aria-label={t("webReference.card.rereadAria", { host })}>
                        {rereading ? t("webReference.card.rereading") : t("webReference.card.reread")}
                    </Button>
                ) : null}
            </header>

            {readable ? (
                <div className="flex gap-3">
                    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                        {swatches.length > 0 ? (
                            <ul className="flex flex-wrap gap-x-3 gap-y-1" aria-label={t("webReference.card.palette")}>
                                {swatches.map((swatch) => (
                                    <li key={`${swatch.role}-${swatch.hex}`} className="flex items-center gap-1.5" title={t(`webReference.card.role.${swatch.role}`)}>
                                        <svg viewBox="0 0 16 16" className="h-4 w-4 shrink-0 rounded-sm border border-border-strong" aria-hidden="true">
                                            <rect width="16" height="16" fill={swatch.hex} />
                                        </svg>
                                        <span className="font-mono text-caption text-muted-foreground">{swatch.hex}</span>
                                    </li>
                                ))}
                            </ul>
                        ) : null}
                        {fonts ? (
                            <p className="truncate text-muted-foreground">
                                {fonts.same || !fonts.body
                                    ? t("webReference.card.fontSingle", { family: fonts.heading ?? fonts.body })
                                    : fonts.heading
                                        ? t("webReference.card.fonts", { heading: fonts.heading, body: fonts.body })
                                        : t("webReference.card.fontBody", { family: fonts.body })}
                            </p>
                        ) : null}
                        <p className="text-muted-foreground">
                            {[
                                summary.theme ? t(`webReference.card.theme.${summary.theme}`) : null,
                                summary.corners ? t(`webReference.card.corners.${summary.corners}`) : null,
                                summary.density ? t(`webReference.card.density.${summary.density}`) : null,
                            ].filter(Boolean).join(" · ")}
                        </p>
                        {variables.length > 0 ? (
                            <p className="truncate font-mono text-caption text-faint" title={variables.map((v) => `${v.name}: ${v.value}`).join("; ")}>
                                {variables.map((v) => `${v.name}: ${v.value}`).join(" · ")}
                            </p>
                        ) : null}
                        {source ? <p className="text-caption text-faint">{t(source)}</p> : null}
                    </div>
                    {shot ? (
                        // eslint-disable-next-line @next/next/no-img-element -- a data URL of the stored screenshot
                        <img src={shot} alt={t("webReference.card.screenshotAlt", { host })} className="h-20 w-32 shrink-0 rounded-sm border border-border-strong object-cover object-top" />
                    ) : null}
                </div>
            ) : (
                <p className="text-muted-foreground">
                    {t("webReference.card.unreadableHint")}
                    {summary.reason ? <span className="mt-1 block text-caption text-faint">{summary.reason}</span> : null}
                </p>
            )}

            {rereadError ? <p role="alert" className="text-caption text-destructive">{rereadError}</p> : null}
        </article>
    );
}
