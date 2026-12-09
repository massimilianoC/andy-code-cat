"use client";

import Link from "next/link";
import { useState, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, ExternalLink, Gamepad2, LayoutGrid, List, Plus } from "lucide-react";
import type { KioskDto } from "@andy-code-cat/contracts";
import { listMyKiosks } from "@/lib/api/kiosks";
import { getToken } from "@/lib/token-store";
import { arcadeMenuEntries, kioskLaunchHref, type KioskHubTarget } from "@/lib/kiosk/kioskHub";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/**
 * The app bar's Arcade split button (KIOSK_MODE.md §12.1.3): "Arcade" starts Arcade as before; the
 * arrow opens Arcade, the five most recently updated kiosks, "Nuovo kiosk" and "Tutti i kiosk".
 * One rule for every row: a click opens that kiosk's Kiosk Hub; ↗ starts it in a new tab
 * (disabled for a paused kiosk or one without an address). One control of the bar, as before.
 */
export function ArcadeMenu({ onArcadeClick, onOpenKiosk }: { onArcadeClick?: (event: MouseEvent) => void; onOpenKiosk: (target: KioskHubTarget | null) => void }) {
    const { t } = useTranslation();
    const [kiosks, setKiosks] = useState<KioskDto[] | null>(null);
    const [failed, setFailed] = useState(false);
    const load = () => {
        const token = getToken();
        if (!token) return;
        setFailed(false);
        listMyKiosks(token).then((res) => setKiosks(res.kiosks)).catch(() => setFailed(true));
    };
    const { arcade, recent } = arcadeMenuEntries(kiosks ?? []);

    const row = (kiosk: KioskDto) => {
        const launch = kioskLaunchHref(kiosk);
        const meta = kiosk.isDefault
            ? t("kioskHub.menu.default")
            : `${kiosk.path ?? t("kioskHub.card.noAddress")} · ${t(`kioskHub.status.${kiosk.status}`)}`;
        return (
            <div key={kiosk.id} className="flex items-center gap-0.5">
                <DropdownMenuItem className="min-w-0 flex-1 gap-2.5" onSelect={() => onOpenKiosk({ kioskId: kiosk.id })}>
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-section-arcade/15 text-section-arcade">
                        {kiosk.isDefault ? <Gamepad2 className="h-3.5 w-3.5" /> : <LayoutGrid className="h-3.5 w-3.5" />}
                    </span>
                    <span className="min-w-0 flex-1">
                        <span className="block truncate text-label text-foreground">{kiosk.title}</span>
                        <span className="block truncate text-caption text-faint">{meta}</span>
                    </span>
                </DropdownMenuItem>
                <DropdownMenuItem
                    disabled={!launch}
                    className="h-8 w-8 shrink-0 justify-center p-0"
                    aria-label={t("kioskHub.menu.launch", { title: kiosk.title })}
                    title={launch ? t("kioskHub.menu.launchShort") : t("kioskHub.card.cannotOpen")}
                    onSelect={() => { if (launch) window.open(launch, "_blank", "noopener,noreferrer"); }}
                >
                    <ExternalLink className="h-4 w-4 text-faint" />
                </DropdownMenuItem>
            </div>
        );
    };

    return (
        <DropdownMenu onOpenChange={(open) => { if (open) load(); }}>
            <div className="flex items-center">
                <Button asChild variant="ghost" size="bar" className="rounded-r-none pr-1.5">
                    <Link href="/arcade" onClick={onArcadeClick} className="text-foreground no-underline">
                        <Gamepad2 className="h-4 w-4" />
                        <span className="hidden md:inline">{t("dashboard.arcade")}</span>
                    </Link>
                </Button>
                <DropdownMenuTrigger asChild>
                    <Button type="button" variant="ghost" size="bar" className="w-6 rounded-l-none px-0 text-muted-strong" aria-label={t("kioskHub.menu.open")} title={t("kioskHub.menu.open")}>
                        <ChevronDown className="h-3.5 w-3.5" />
                    </Button>
                </DropdownMenuTrigger>
            </div>
            <DropdownMenuContent align="end" className="w-80 p-1.5 text-label">
                {kiosks === null ? (
                    <p className="m-0 px-2 py-1.5 text-caption text-faint">{failed ? t("kioskHub.menu.loadError") : t("kioskHub.loading")}</p>
                ) : (
                    <>
                        {arcade ? row(arcade) : null}
                        {recent.length > 0 ? (
                            <>
                                <DropdownMenuLabel className="text-caption font-medium uppercase tracking-wide text-faint">{t("kioskHub.menu.recent")}</DropdownMenuLabel>
                                {recent.map(row)}
                            </>
                        ) : null}
                    </>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem className="gap-2" onSelect={() => onOpenKiosk({ create: true })}>
                    <Plus className="h-4 w-4 text-faint" />
                    {t("kioskHub.new.title")}
                </DropdownMenuItem>
                <DropdownMenuItem className="gap-2" onSelect={() => onOpenKiosk(null)}>
                    <List className="h-4 w-4 text-faint" />
                    <span className="flex-1">{t("kioskHub.menu.all")}</span>
                    <span className="text-caption text-faint">{t("kioskHub.menu.allWhere")}</span>
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
