"use client";

/**
 * A QR code of a kiosk's link (docs/specs/KIOSK_MODE.md §5.6), drawn in the browser (uqr, MIT, no
 * dependencies): no request leaves the page. Black on white whatever the theme, so every phone
 * camera reads it; the SVG is shown as an image and can be saved from it.
 */

import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { kioskQrDataUrl } from "@/lib/kiosk/kioskUi";

export function KioskQrCode({ link, fileName }: { link: string; fileName: string }) {
    const { t } = useTranslation();
    const src = useMemo(() => kioskQrDataUrl(link), [link]);
    return (
        <div className="flex flex-col items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element -- a generated data: SVG */}
            <img src={src} alt={t("kiosk.owner.qrAlt", { link })} className="h-40 w-40 rounded-md bg-foreground p-1" />
            <Button asChild type="button" variant="outline" size="xs" className="gap-1">
                <a href={src} download={`${fileName}.svg`}>
                    <Download className="h-3.5 w-3.5" />
                    {t("kiosk.owner.qrDownload")}
                </a>
            </Button>
        </div>
    );
}
