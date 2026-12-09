"use client";

/**
 * The totem pieces of a kiosk page (docs/specs/KIOSK_MODE.md §6 step B): the attract screen, the
 * countdown before an idle reset, the fullscreen button and the hint to install the kiosk as an app.
 * The timing rules live in lib/kiosk/kioskTotem.ts; the page decides when each one shows.
 */

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Download, Maximize, Minimize, X } from "lucide-react";
import type { KioskPublicItemDto } from "@andy-code-cat/contracts";
import { Button } from "@/components/ui/button";
import { runsAsInstalledApp } from "@/lib/kiosk/kioskTotem";
import { cn } from "@/lib/utils";
import { KioskItemCover } from "./KioskItemCover";

/** One cover of the shelf at a time on the attract screen. */
export const KIOSK_ATTRACT_SLIDE_MS = 6_000;

/**
 * Full screen, over the shelf: the shelf's covers and titles in turn and the kiosk's name. Its own
 * click ends it (any key, mouse movement or gamepad input ends it through the page). Motion only
 * with `motion-safe` (prefers-reduced-motion: the covers change without movement).
 */
export function KioskAttract({ title, items, onWake }: { title: string; items: KioskPublicItemDto[]; onWake: () => void }) {
    const { t } = useTranslation();
    const [index, setIndex] = useState(0);
    useEffect(() => {
        if (items.length < 2) return;
        const timer = window.setInterval(() => setIndex((current) => (current + 1) % items.length), KIOSK_ATTRACT_SLIDE_MS);
        return () => window.clearInterval(timer);
    }, [items.length]);
    const item = items.length ? items[index % items.length] : null;

    return (
        <Button type="button" variant="ghost" onClick={onWake} aria-label={t("kioskTotem.attractHint")}
            className="fixed inset-0 z-[60] block h-[100dvh] w-full overflow-hidden whitespace-normal rounded-none border-0 bg-black p-0 text-left hover:bg-black">
            {item ? (
                <span key={item.projectId} className="absolute inset-0 motion-safe:animate-[pulse_6s_ease-in-out_1]">
                    <KioskItemCover item={item} initialClassName="text-[12rem]" />
                </span>
            ) : null}
            <span className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black via-black/40 to-black/60" />
            <span className="pointer-events-none absolute inset-x-0 top-0 flex flex-col items-center gap-2 px-6 pt-[8vh] text-center">
                <span className="text-hero font-black text-[color:var(--kiosk-accent)] drop-shadow-lg">{title}</span>
            </span>
            <span className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center gap-4 px-6 pb-[10vh] text-center">
                {item ? <span className="max-w-[90vw] truncate text-hero font-bold text-white drop-shadow-lg">{item.title}</span> : null}
                {item?.synopsis ? <span className="line-clamp-2 max-w-2xl text-title text-white/80">{item.synopsis}</span> : null}
                <span className="mt-4 rounded-full border-2 border-solid border-white/60 bg-black/60 px-6 py-3 text-title font-bold text-white motion-safe:animate-pulse">
                    {t("kioskTotem.attractHint")}
                </span>
            </span>
        </Button>
    );
}

/** In a game, a dialog or a sheet nobody touches: the seconds left before everything closes. */
export function KioskIdleCountdown({ secondsLeft, onContinue }: { secondsLeft: number; onContinue: () => void }) {
    const { t } = useTranslation();
    return (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 p-6" role="alertdialog" aria-modal="true" aria-labelledby="kiosk-idle-title">
            <div className="flex w-full max-w-md flex-col items-center gap-4 rounded-xl border-2 border-solid border-border-strong bg-surface p-6 text-center">
                <p id="kiosk-idle-title" className="m-0 text-title font-bold text-foreground">{t("kioskTotem.idleTitle")}</p>
                <p className="m-0 text-body text-muted-strong" aria-live="polite">{t("kioskTotem.idleBody", { seconds: secondsLeft })}</p>
                <span className="text-hero font-black tabular-nums text-warning" aria-hidden>{secondsLeft}</span>
                <Button type="button" size="lg" className="w-full" onClick={onContinue} autoFocus>{t("kioskTotem.idleContinue")}</Button>
            </div>
        </div>
    );
}

/** Fullscreen (Fullscreen API) on and off, following the document's state. */
export function useDocumentFullscreen(): { supported: boolean; active: boolean; toggle: () => void } {
    const [active, setActive] = useState(false);
    const [supported, setSupported] = useState(false);
    useEffect(() => {
        setSupported(Boolean(document.fullscreenEnabled));
        const update = () => setActive(Boolean(document.fullscreenElement));
        update();
        document.addEventListener("fullscreenchange", update);
        return () => document.removeEventListener("fullscreenchange", update);
    }, []);
    const toggle = () => {
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
        else void document.documentElement.requestFullscreen?.({ navigationUI: "hide" }).catch(() => undefined);
    };
    return { supported, active, toggle };
}

export function KioskFullscreenButton({ className }: { className?: string }) {
    const { t } = useTranslation();
    const fullscreen = useDocumentFullscreen();
    if (!fullscreen.supported) return null;
    const label = fullscreen.active ? t("kioskTotem.exitFullscreen") : t("kioskTotem.fullscreen");
    return (
        <Button type="button" variant="outline" className={cn("gap-1.5", className)} onClick={fullscreen.toggle} title={label}>
            {fullscreen.active ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
            {label}
        </Button>
    );
}

type InstallPromptEvent = Event & { prompt: () => Promise<void> };

/**
 * When the kiosk does not run as an installed app: how to install it (the browser's own prompt when
 * it offers one, else the menu entry), so the totem opens full screen without the browser's bars.
 * Hidden once dismissed, for this page's life.
 */
export function KioskInstallHint() {
    const { t } = useTranslation();
    const [show, setShow] = useState(false);
    const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null);
    useEffect(() => {
        setShow(!runsAsInstalledApp(window));
        const onPrompt = (event: Event) => {
            event.preventDefault();
            setPrompt(event as InstallPromptEvent);
        };
        const onInstalled = () => setShow(false);
        window.addEventListener("beforeinstallprompt", onPrompt);
        window.addEventListener("appinstalled", onInstalled);
        return () => {
            window.removeEventListener("beforeinstallprompt", onPrompt);
            window.removeEventListener("appinstalled", onInstalled);
        };
    }, []);
    if (!show) return null;
    return (
        <div className="fixed bottom-3 left-3 z-30 flex max-w-[min(30rem,calc(100vw-1.5rem))] items-center gap-2 rounded-lg border border-solid border-border-strong bg-surface px-3 py-2 text-label text-foreground shadow-lg" role="note">
            <Download className="h-4 w-4 shrink-0 text-faint" aria-hidden />
            <span className="min-w-0 flex-1">{prompt ? t("kioskTotem.installPrompt") : t("kioskTotem.installHint")}</span>
            {prompt ? (
                <Button type="button" size="xs" onClick={() => { void prompt.prompt().catch(() => undefined); setPrompt(null); }}>{t("kioskTotem.install")}</Button>
            ) : null}
            <Button type="button" size="icon-sm" variant="ghost" aria-label={t("kioskGuest.dismiss")} onClick={() => setShow(false)}>
                <X className="h-4 w-4" />
            </Button>
        </div>
    );
}
