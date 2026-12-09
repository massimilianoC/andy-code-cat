"use client";

/**
 * The old kiosk page (KIOSK_MODE.md §5.1) is now the dashboard's Kiosk tab (§12.1.3): a saved link
 * lands there.
 */

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { kioskHubHref } from "@/lib/kiosk/kioskHub";

export default function KiosksPage() {
    const router = useRouter();
    useEffect(() => { router.replace(kioskHubHref(null)); }, [router]);
    return null;
}
