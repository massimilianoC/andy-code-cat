"use client";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ExternalLink, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AnchoredPanel } from "./AnchoredPanel";

/**
 * The icon next to Pubblica: opens the published site in a new tab. When the online version is
 * older than the active one it first says so, with the same "Aggiorna" action as the classic banner.
 */
export function OpenSiteButton({
    href,
    stale,
    onUpdate,
    updating,
}: {
    href: string;
    stale: { published: number | null; current: number | null } | null;
    onUpdate: () => void;
    updating: boolean;
}) {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    const go = () => {
        window.open(href, "_blank", "noopener,noreferrer");
        setOpen(false);
    };
    const title = t("workspaceV2.bar.openLive");
    return (
        <AnchoredPanel
            open={open}
            onClose={() => setOpen(false)}
            className="w-72"
            trigger={
                <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    className="relative bg-transparent text-muted-strong hover:text-foreground"
                    title={stale ? t("workspaceV2.bar.staleTitle") : title}
                    aria-label={title}
                    onClick={() => (stale ? setOpen((v) => !v) : go())}
                >
                    <ExternalLink className="h-4 w-4" />
                    {stale ? <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-warning" /> : null}
                </Button>
            }
        >
            <p className="m-0 font-semibold text-warning">
                {t("workspace.ui.staleVersion", { published: stale?.published ?? "?", current: stale?.current ?? "?" })}
            </p>
            <p className="m-0 mt-1 text-caption text-muted-strong">{t("workspaceV2.bar.staleOpenHint", { v: stale?.published ?? "?" })}</p>
            <div className="mt-3 flex flex-wrap gap-2">
                <Button type="button" size="sm" disabled={updating} onClick={() => { onUpdate(); setOpen(false); }}>
                    <RefreshCw className="h-3.5 w-3.5" />
                    {t("workspaceV2.bar.updateTo", { v: stale?.current ?? "?" })}
                </Button>
                <Button type="button" size="sm" variant="ghost" className="bg-transparent" onClick={go}>
                    <ExternalLink className="h-3.5 w-3.5" />
                    {t("workspaceV2.bar.openOnline", { v: stale?.published ?? "?" })}
                </Button>
            </div>
        </AnchoredPanel>
    );
}
