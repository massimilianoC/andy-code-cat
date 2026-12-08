"use client";

/**
 * The project's links as style references, in the Project Hub's media library
 * (docs/specs/WEB_REFERENCE_MODULE.md §7): the same card as the Vibe composer, with "Rileggi" (a new
 * reading now; it counts toward the daily limit, which the server enforces). A link never read yet
 * (added by hand) offers "Leggi".
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { WebReferenceSummaryDto } from "@andy-code-cat/contracts";
import { Button } from "@/components/ui/button";
import { ApiError, rereadWebReference, type ProjectAssetDto } from "@/lib/api";
import { WebReferenceCard } from "./WebReferenceCard";
import { rereadErrorKey } from "./webReferenceCardModel";

function hostOf(asset: ProjectAssetDto): string {
    try {
        return asset.externalUrl ? new URL(asset.externalUrl).hostname : asset.originalName;
    } catch {
        return asset.originalName;
    }
}

export function HubWebReferences({
    assets,
    token,
    projectId,
    onRead,
}: {
    assets: ProjectAssetDto[];
    token: string;
    projectId: string;
    /** A new reading arrived for this asset. */
    onRead: (assetId: string, summary: WebReferenceSummaryDto) => void;
}) {
    const { t } = useTranslation();
    const links = assets.filter((asset) => asset.source === "url_reference" && asset.externalUrl);
    if (links.length === 0) return null;

    const read = async (asset: ProjectAssetDto) => {
        const { reference } = await rereadWebReference(token, projectId, asset.id);
        if (reference.summary) onRead(asset.id, reference.summary);
    };

    return (
        <section className="flex flex-col gap-2" aria-labelledby="hub-web-references-title">
            <div>
                <h3 id="hub-web-references-title" className="text-title-sm text-foreground">{t("webReference.hub.title")}</h3>
                <p className="text-caption text-muted-foreground">{t("webReference.hub.hint")}</p>
            </div>
            <ul className="grid gap-2 md:grid-cols-2">
                {links.map((asset) => (
                    <li key={asset.id}>
                        {asset.webReference ? (
                            <WebReferenceCard
                                host={hostOf(asset)}
                                summary={asset.webReference}
                                access={{ token, projectId, assetId: asset.id }}
                                onReread={() => read(asset)}
                            />
                        ) : (
                            <NotReadYet host={hostOf(asset)} onRead={() => read(asset)} />
                        )}
                    </li>
                ))}
            </ul>
        </section>
    );
}

function NotReadYet({ host, onRead }: { host: string; onRead: () => Promise<void> }) {
    const { t } = useTranslation();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const run = async () => {
        setBusy(true);
        setError(null);
        try {
            await onRead();
        } catch (failure) {
            setError(t(rereadErrorKey(failure instanceof ApiError ? failure.status : undefined)));
        } finally {
            setBusy(false);
        }
    };
    return (
        <article className="flex flex-col gap-1 rounded-md border border-border-strong bg-surface-2 p-3 text-label">
            <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-medium text-foreground">{host}</span>
                <Button type="button" size="xs" variant="outline" onClick={run} disabled={busy} aria-label={t("webReference.card.readAria", { host })}>
                    {busy ? t("webReference.card.rereading") : t("webReference.card.read")}
                </Button>
            </div>
            <p className="text-caption text-muted-foreground">{t("webReference.card.notRead")}</p>
            {error ? <p role="alert" className="text-caption text-destructive">{error}</p> : null}
        </article>
    );
}
