"use client";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, ChevronDown, Copy, FlaskConical, Globe, QrCode } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { kioskQrDataUrl } from "@/lib/kiosk/kioskUi";

/** Saves a QR code of `link` as `{fileName}.svg`, drawn in the browser: no request leaves the page. */
function downloadQr(link: string, fileName: string) {
    const anchor = document.createElement("a");
    anchor.href = kioskQrDataUrl(link);
    anchor.download = `${fileName}.svg`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
}

/**
 * QR ▾ (docs/specs/KIOSK_MODE.md §12.1.5, UI_DESIGN_SYSTEM.md §5): one menu for every published
 * thing — a project card, a kiosk card, the Kiosk Hub. A QR code of the public address, or of the
 * beta address when the installation has one (PUBLISHED_SITE_ADDRESSES.md), as an SVG to print;
 * and the public link to copy. Links are absolute: the caller resolves them.
 */
export function QrCodeMenu({
    publicUrl,
    betaUrl,
    betaLabel,
    fileName,
    variant = "card",
    align = "end",
}: {
    publicUrl: string;
    betaUrl?: string | null;
    /** The second link's name ("Indirizzo beta" when absent; a kiosk's is its /k/ address). */
    betaLabel?: string;
    fileName: string;
    /** "card": the dark hover button of a card; "bar": a ghost button in a panel. */
    variant?: "card" | "bar";
    align?: "start" | "end";
}) {
    const { t } = useTranslation();
    const [copied, setCopied] = useState(false);
    useEffect(() => {
        if (!copied) return;
        const timer = window.setTimeout(() => setCopied(false), 1500);
        return () => window.clearTimeout(timer);
    }, [copied]);

    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button
                    type="button"
                    size={variant === "card" ? "icon-sm" : "bar"}
                    variant={variant === "card" ? "secondary" : "outline"}
                    className={cn(variant === "card" ? "w-auto gap-0.5 bg-black/70 px-1.5 text-white hover:bg-black/90" : "gap-1.5")}
                    title={t("kioskHub.qr.title")}
                    aria-label={t("kioskHub.qr.title")}
                >
                    {copied ? <Check className="h-4 w-4" /> : <QrCode className="h-4 w-4" />}
                    {variant === "bar" ? <span>{t("kioskHub.qr.short")}</span> : null}
                    <ChevronDown className="h-3 w-3" />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align={align} className="w-60 p-1.5 text-label">
                <DropdownMenuLabel className="text-caption font-medium uppercase tracking-wide text-faint">{t("kioskHub.qr.title")}</DropdownMenuLabel>
                <DropdownMenuItem className="gap-2" onSelect={() => downloadQr(publicUrl, fileName)}>
                    <Globe className="h-4 w-4 text-faint" />
                    <span className="flex-1">{t("kioskHub.qr.public")}</span>
                    <span className="text-caption text-faint">SVG</span>
                </DropdownMenuItem>
                {betaUrl ? (
                    <DropdownMenuItem className="gap-2" onSelect={() => downloadQr(betaUrl, `${fileName}-beta`)}>
                        <FlaskConical className="h-4 w-4 text-faint" />
                        <span className="flex-1">{betaLabel ?? t("kioskHub.qr.beta")}</span>
                        <span className="text-caption text-faint">SVG</span>
                    </DropdownMenuItem>
                ) : null}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                    className="gap-2"
                    onSelect={() => { void navigator.clipboard?.writeText(publicUrl).then(() => setCopied(true)).catch(() => undefined); }}
                >
                    <Copy className="h-4 w-4 text-faint" />
                    {t("kioskHub.qr.copy")}
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
