"use client";

/**
 * Refresh + opt-in live mode (owner, 2026-12-01), shared by the home usage dashboard and the
 * Project Hub (DATI, ANALYTICS). Live is off by default, polls every 5 s and pauses while the
 * browser tab is hidden. FlashValue highlights a number when a refresh changes it.
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";

export const LIVE_REFRESH_MS = 5_000;

export function useLiveRefresh(enabled = true) {
    const [refreshKey, setRefreshKey] = useState(0);
    const [live, setLive] = useState(false);
    const [updatedAt, setUpdatedAt] = useState(() => new Date());
    const refresh = useCallback(() => { setRefreshKey((n) => n + 1); setUpdatedAt(new Date()); }, []);
    useEffect(() => {
        if (!live || !enabled) return;
        const timer = setInterval(() => {
            if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
            refresh();
        }, LIVE_REFRESH_MS);
        return () => clearInterval(timer);
    }, [live, enabled, refresh]);
    return { refreshKey, live, setLive, refresh, updatedAt };
}

export function LiveRefreshControl({ live, onLiveChange, onRefresh, updatedAt, className }: {
    live: boolean;
    onLiveChange: (live: boolean) => void;
    onRefresh: () => void;
    updatedAt: Date;
    className?: string;
}) {
    const { t, i18n } = useTranslation();
    const [spin, setSpin] = useState(0);
    return (
        <div className={cn("flex items-center gap-2.5 text-xs", className)}>
            <span className="hidden md:inline text-muted-foreground tabular-nums">{t("hub.analytics.updatedAt", { time: updatedAt.toLocaleTimeString(i18n.language || undefined) })}</span>
            <label className={cn("inline-flex items-center gap-1.5 cursor-pointer rounded-full border px-2.5 py-1 transition-colors", live ? "border-emerald-400/60 bg-emerald-400/10 text-emerald-300" : "border-border text-muted-foreground hover:text-foreground")}>
                <input type="checkbox" className="sr-only" checked={live} onChange={(event) => onLiveChange(event.target.checked)} />
                <span className={cn("inline-block w-2 h-2 rounded-full", live ? "bg-emerald-400 animate-pulse" : "bg-muted-foreground/50")} aria-hidden="true" />
                {t("hub.analytics.live")}
            </label>
            <button
                type="button"
                onClick={() => { setSpin((n) => n + 1); onRefresh(); }}
                title={t("hub.analytics.refresh")}
                aria-label={t("hub.analytics.refresh")}
                className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-border bg-transparent p-0 text-muted-foreground hover:bg-primary/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
                <RefreshCw key={spin} className={cn("w-3.5 h-3.5", spin > 0 && "andy-spin-once")} aria-hidden="true" />
            </button>
        </div>
    );
}

/** Its children flash briefly when `value` changes after the first render. */
export function FlashValue({ value, children, className }: { value: unknown; children: React.ReactNode; className?: string }) {
    const previous = useRef(value);
    const [flash, setFlash] = useState(0);
    useEffect(() => {
        if (Object.is(previous.current, value)) return;
        previous.current = value;
        setFlash((n) => n + 1);
    }, [value]);
    return <span key={flash} className={cn("inline-block", flash > 0 && "andy-flash", className)}>{children}</span>;
}
