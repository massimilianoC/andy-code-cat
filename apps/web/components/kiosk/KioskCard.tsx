"use client";

import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Gamepad2, Hourglass, LayoutGrid, Lock, MonitorPlay, Play, Plus, Users } from "lucide-react";
import type { KioskDto } from "@andy-code-cat/contracts";
import type { Project } from "@/lib/api/projects";
import { Button } from "@/components/ui/button";
import { QrCodeMenu } from "@/components/shell/QrCodeMenu";
import { relativeTime } from "@/components/dashboard-v2/format";
import { kioskLaunchHref, kioskReach, kioskShareLinks, kioskShelfIds } from "@/lib/kiosk/kioskHub";
import { cn } from "@/lib/utils";
import { KioskProjectThumb } from "./KioskProjectThumb";

/**
 * The kiosk's links for the QR code and to copy: the third-level address when there is one, else
 * `/k/{slug}` absolute on this origin; `app` is `/k/{slug}` when it is the second link.
 */
export function kioskPublicLinks(kiosk: Pick<KioskDto, "path" | "publicUrl">): { primary: string; app: string | null } | null {
    return kioskShareLinks(kiosk, typeof window === "undefined" ? "" : window.location.origin);
}

const CARD = "group relative aspect-[4/3] overflow-hidden rounded-xl border border-solid border-border-strong bg-card transition-colors hover:border-primary/60";

/**
 * A kiosk on the dashboard's Kiosk tab (KIOSK_MODE.md §12.1.3, §12.1.5): the project card's
 * language and height — a cover collage of the shelf, status and view on top, title and meta on one
 * line each, the signals in a fixed slot. A click opens its Kiosk Hub, the only place to edit; on
 * hover, QR ▾ (with an address) and "Apri come ospite".
 */
export function KioskCard({ kiosk, projects, onOpen }: { kiosk: KioskDto; projects: Project[]; onOpen: (kiosk: KioskDto) => void }) {
    const { t } = useTranslation();
    const shelf = useMemo(() => {
        const byId = new Map(projects.map((project) => [project.id, project]));
        return kioskShelfIds(kiosk, projects).map((id) => byId.get(id)).filter((project): project is Project => Boolean(project));
    }, [kiosk, projects]);
    const launch = kioskLaunchHref(kiosk);
    const links = kioskPublicLinks(kiosk);
    // "Online" only when guests can open it: Arcade without an address is the owner's own.
    const reach = kioskReach(kiosk);
    const meta = [
        kiosk.isDefault ? t("kioskHub.card.default") : kiosk.path ?? t("kioskHub.card.noAddress"),
        t("kioskHub.card.items", { count: shelf.length }),
        kiosk.status === "paused" ? t("kioskHub.status.paused") : relativeTime(kiosk.updatedAt, t),
    ].join(" · ");

    return (
        <div data-kiosk-id={kiosk.id} className={CARD}>
            <Button
                type="button"
                variant="ghost"
                className="absolute inset-0 block h-full w-full rounded-none bg-transparent p-0 hover:bg-transparent"
                aria-label={t("kioskHub.card.open", { title: kiosk.title })}
                onClick={() => onOpen(kiosk)}
            >
                {shelf.length > 0 ? (
                    <span className="pointer-events-none grid h-full w-full grid-cols-2 grid-rows-2 gap-0.5">
                        {[0, 1, 2, 3].map((slot) => {
                            const project = shelf[slot % shelf.length]!;
                            return <KioskProjectThumb key={slot} project={project} className={cn("h-full w-full", kiosk.status === "paused" && "opacity-50")} />;
                        })}
                    </span>
                ) : (
                    <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-gradient-to-br from-section-info/40 to-section-record/40">
                        <MonitorPlay className="h-16 w-16 text-white/40" aria-hidden />
                    </span>
                )}
                <span className="pointer-events-none absolute inset-x-0 bottom-0 h-3/5 bg-gradient-to-t from-black/90 via-black/50 to-transparent" />
            </Button>

            {/* Status and view */}
            <span className="pointer-events-none absolute left-3 top-3 flex gap-1.5">
                {reach === "online" ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-black/70 px-2.5 py-0.5 text-caption font-medium text-success">
                        <span className="h-1.5 w-1.5 rounded-full bg-success" />
                        {t("kioskHub.status.active")}
                    </span>
                ) : (
                    <span className="inline-flex rounded-full bg-black/70 px-2.5 py-0.5 text-caption font-medium text-muted-strong">{t(`kioskHub.status.${reach}`)}</span>
                )}
                <span className="inline-flex items-center gap-1 rounded-full bg-black/70 px-2.5 py-0.5 text-caption font-medium text-white">
                    {kiosk.settings.view === "arcade" ? <Gamepad2 className="h-3 w-3" aria-hidden /> : <LayoutGrid className="h-3 w-3" aria-hidden />}
                    {t(`kioskHub.view.${kiosk.settings.view}.title`)}
                </span>
            </span>

            {/* Quick actions on hover */}
            <div className="absolute right-2 top-2 flex gap-1 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
                {links ? <QrCodeMenu publicUrl={links.primary} betaUrl={links.app} betaLabel={t("kioskHub.qr.app")} fileName={`kiosk-${kiosk.slug}`} /> : null}
                <Button
                    type="button"
                    size="icon-sm"
                    variant="secondary"
                    className="bg-black/70 text-white hover:bg-black/90"
                    disabled={!launch}
                    title={launch ? t("kioskHub.card.openAsGuest") : t("kioskHub.card.cannotOpen")}
                    aria-label={t("kioskHub.card.openAsGuest")}
                    onClick={() => { if (launch) window.open(launch, "_blank", "noopener,noreferrer"); }}
                >
                    <Play className="h-4 w-4" />
                </Button>
            </div>

            {/* Footer: title and meta on one line each, signals in a fixed slot */}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end gap-2 px-3.5 pb-3">
                <div className="min-w-0 flex-1">
                    <div className="truncate text-title-sm font-semibold text-white">{kiosk.title}</div>
                    <div className="truncate text-caption text-white/70">{meta}</div>
                </div>
                <div className="flex h-7 shrink-0 items-center gap-1">
                    {kiosk.pendingItemIds.length > 0 ? (
                        <span className="inline-flex h-7 items-center gap-1 rounded-md bg-black/60 px-1.5 text-caption text-warning" title={t("kioskHub.card.pending", { count: kiosk.pendingItemIds.length })}>
                            <Hourglass className="h-3.5 w-3.5" aria-hidden />
                            <span className="tabular-nums">{kiosk.pendingItemIds.length}</span>
                        </span>
                    ) : null}
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-black/60 text-white" title={t(`kioskHub.access.${kiosk.settings.access}.title`)}>
                        {kiosk.settings.access === "guests" ? <Users className="h-3.5 w-3.5" aria-hidden /> : <Lock className="h-3.5 w-3.5" aria-hidden />}
                    </span>
                </div>
            </div>
        </div>
    );
}

/** The "Nuovo kiosk" placeholder, last in the grid, same height as the cards. */
export function NewKioskCard({ onCreate, disabled }: { onCreate: () => void; disabled?: boolean }) {
    const { t } = useTranslation();
    return (
        <Button
            type="button"
            variant="ghost"
            disabled={disabled}
            className="flex aspect-[4/3] h-auto w-full flex-col items-center justify-center gap-1.5 whitespace-normal rounded-xl border border-dashed border-border-strong bg-transparent px-5 text-center font-normal hover:border-primary/60 hover:bg-surface-2"
            onClick={onCreate}
        >
            <Plus className="h-6 w-6 text-muted-strong" aria-hidden />
            <span className="text-body font-semibold text-foreground">{t("kioskHub.new.title")}</span>
            <span className="text-caption text-faint">{t("kioskHub.new.hint")}</span>
        </Button>
    );
}
