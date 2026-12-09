import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { isKioskSlugShape, KIOSK_PWA_BACKGROUND, kioskIconPath, kioskManifestHref } from "@/lib/kiosk/kioskPwa";

/**
 * A kiosk page is installable as an app (docs/specs/KIOSK_MODE.md §6 step B): its manifest, the
 * platform icon, and the home-screen settings of iOS (which reads no manifest display mode).
 */
export function generateMetadata({ params }: { params: { slug: string } }): Metadata {
    const slug = String(params.slug ?? "");
    if (!isKioskSlugShape(slug)) return {};
    return {
        manifest: kioskManifestHref(slug),
        icons: { icon: kioskIconPath(slug, "svg"), apple: kioskIconPath(slug, 192) },
        appleWebApp: { capable: true, statusBarStyle: "black-translucent" },
    };
}

export const viewport: Viewport = {
    width: "device-width",
    initialScale: 1,
    viewportFit: "cover",
    themeColor: KIOSK_PWA_BACKGROUND,
};

export default function KioskLayout({ children }: { children: ReactNode }) {
    return children;
}
