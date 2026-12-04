"use client";

import { useTranslation } from "react-i18next";
import { AlertTriangle, Check, Code2, Eye, GripVertical, Hand, Lock, LockOpen, MousePointerClick, Save, ScrollText, Type, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import type { MediaItem } from "@/components/media";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
    clampDock,
    DOCK_DEFAULT,
    DOCK_STORAGE_KEY,
    freeDockPosition,
    parseDockPlacement,
    serializeDockPlacement,
    type DockPlacement,
} from "./dockPosition";
import { DockImagesPanel } from "./DockImagesPanel";

export type CanvasMode = "nav" | "select" | "edit";

type Point = { x: number; y: number };

/**
 * Lock / drag state of the dock. The position is applied through CSS custom properties set on the
 * element (no inline style in JSX), clamped to the preview panel and re-clamped when it resizes.
 */
function useDockPlacement(aboveCodeDrawer: boolean) {
    const dockRef = useRef<HTMLDivElement>(null);
    const [placement, setPlacement] = useState<DockPlacement>(DOCK_DEFAULT);
    const [livePos, setLivePos] = useState<Point | null>(null);
    const [layoutTick, setLayoutTick] = useState(0);
    const drag = useRef<{ dx: number; dy: number; last: Point | null } | null>(null);

    useEffect(() => {
        try {
            setPlacement(parseDockPlacement(window.localStorage.getItem(DOCK_STORAGE_KEY)));
        } catch {
            /* storage unavailable: keep the default */
        }
    }, []);

    const persist = useCallback((next: DockPlacement) => {
        setPlacement(next);
        try {
            window.localStorage.setItem(DOCK_STORAGE_KEY, serializeDockPlacement(next));
        } catch {
            /* storage unavailable: the position lasts for this page only */
        }
    }, []);

    const position = livePos ?? freeDockPosition(placement);

    const measure = useCallback((pos: Point): Point | null => {
        const dock = dockRef.current;
        const panel = dock?.offsetParent as HTMLElement | null;
        if (!dock || !panel) return null;
        return clampDock(pos, { width: dock.offsetWidth, height: dock.offsetHeight }, { width: panel.clientWidth, height: panel.clientHeight });
    }, []);

    useLayoutEffect(() => {
        const dock = dockRef.current;
        if (!dock || !position) return;
        const pos = measure(position);
        if (!pos) return;
        dock.style.setProperty("--dock-x", `${pos.x}px`);
        dock.style.setProperty("--dock-y", `${pos.y}px`);
    }, [position, measure, layoutTick]);

    useEffect(() => {
        const dock = dockRef.current;
        const panel = dock?.offsetParent;
        if (!dock || !panel || typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver(() => setLayoutTick((n) => n + 1));
        observer.observe(dock);
        observer.observe(panel);
        const drawer = aboveCodeDrawer ? panel.querySelector("[data-code-drawer]") : null;
        if (drawer) observer.observe(drawer);
        return () => observer.disconnect();
    }, [aboveCodeDrawer]);

    // With the code drawer below the preview, the docked position sits just above the drawer.
    useLayoutEffect(() => {
        const dock = dockRef.current;
        const panel = dock?.offsetParent as HTMLElement | null;
        if (!dock) return;
        const drawer = aboveCodeDrawer ? panel?.querySelector("[data-code-drawer]") : null;
        if (!panel || !drawer) {
            dock.style.removeProperty("--dock-bottom");
            return;
        }
        const inset = panel.getBoundingClientRect().bottom - drawer.getBoundingClientRect().top + 18;
        dock.style.setProperty("--dock-bottom", `${Math.max(16, Math.round(inset))}px`);
    }, [aboveCodeDrawer, layoutTick]);

    const onGripPointerDown = (event: PointerEvent<HTMLElement>) => {
        const dock = dockRef.current;
        if (placement.locked || !dock || event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        const rect = dock.getBoundingClientRect();
        drag.current = { dx: event.clientX - rect.left, dy: event.clientY - rect.top, last: null };
        // The preview iframe would swallow the pointer while the dock passes over it (globals.css).
        dock.offsetParent?.setAttribute("data-dock-dragging", "true");
    };
    const onGripPointerMove = (event: PointerEvent<HTMLElement>) => {
        const panel = dockRef.current?.offsetParent as HTMLElement | null;
        if (!drag.current || !panel) return;
        const origin = panel.getBoundingClientRect();
        const pos = measure({ x: event.clientX - origin.left - drag.current.dx, y: event.clientY - origin.top - drag.current.dy });
        if (!pos) return;
        drag.current.last = pos;
        setLivePos(pos);
    };
    const endDrag = useCallback(() => {
        if (!drag.current) return;
        const last = drag.current.last;
        drag.current = null;
        dockRef.current?.offsetParent?.removeAttribute("data-dock-dragging");
        setLivePos(null);
        if (last) persist({ locked: false, x: last.x, y: last.y });
    }, [persist]);
    const onGripPointerUp = (event: PointerEvent<HTMLElement>) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
        endDrag();
    };
    // A release outside the grip (capture lost, pointer over the preview iframe) still ends the drag.
    useEffect(() => {
        window.addEventListener("pointerup", endDrag);
        window.addEventListener("blur", endDrag);
        return () => {
            window.removeEventListener("pointerup", endDrag);
            window.removeEventListener("blur", endDrag);
        };
    }, [endDrag]);
    const reset = () => persist({ locked: placement.locked, x: null, y: null });
    const onGripKeyDown = (event: KeyboardEvent<HTMLElement>) => {
        if (placement.locked) return;
        const step = event.shiftKey ? 48 : 16;
        const delta: Record<string, Point> = { ArrowLeft: { x: -step, y: 0 }, ArrowRight: { x: step, y: 0 }, ArrowUp: { x: 0, y: -step }, ArrowDown: { x: 0, y: step } };
        if (event.key === "Home") {
            event.preventDefault();
            reset();
            return;
        }
        const d = delta[event.key];
        const dock = dockRef.current;
        if (!d || !dock) return;
        event.preventDefault();
        const from = position ?? { x: dock.offsetLeft, y: dock.offsetTop };
        const pos = measure({ x: from.x + d.x, y: from.y + d.y });
        if (pos) persist({ locked: false, ...pos });
    };
    const toggleLock = () => persist({ ...placement, locked: !placement.locked });

    return {
        dockRef,
        locked: placement.locked,
        free: Boolean(position),
        dragging: Boolean(livePos),
        toggleLock,
        reset,
        grip: { onPointerDown: onGripPointerDown, onPointerMove: onGripPointerMove, onPointerUp: onGripPointerUp, onPointerCancel: onGripPointerUp, onLostPointerCapture: endDrag, onKeyDown: onGripKeyDown },
    };
}

/**
 * The floating tool dock over the canvas (mockup, Framer-style): Naviga / Seleziona / Modifica,
 * Salva come versione while editing, device width — after a switch Anteprima | Codice | Prompt that
 * always says what the panel shows.
 */
export function PreviewDock(props: {
    view: "preview" | "code" | "prompt";
    /** Side-by-side code and preview: the canvas tools stay available next to the code ones. */
    split?: boolean;
    mode: CanvasMode;
    onMode: (mode: CanvasMode) => void;
    hasArtifacts: boolean;
    canEdit: boolean;
    savingEdit: boolean;
    /** Something was changed in Modifica since it opened or since the last save. */
    canSaveEdit?: boolean;
    onSaveEdit: () => void;
    /** What the last save did, above the dock, with "Aggiorna sito" when the site shows an older version. */
    notice?: { tone: "ok" | "error"; text: string; action?: { label: string; onClick: () => void }; onClose: () => void } | null;
    viewportSlot: ReactNode;
    onCode: () => void;
    onPrompt: () => void;
    onBackToPreview: () => void;
    previewPending: boolean;
    /** The code drawer is open below the preview: the docked position moves above it. */
    aboveCodeDrawer?: boolean;
    /** Images of the page in Modifica, and the workspace's own "image clicked in the preview" flow. */
    images?: { items: MediaItem[]; selectedId: string | null; onPick: (item: MediaItem) => void; onRescan: () => void };
}) {
    const { t } = useTranslation();
    const modes: Array<{ key: CanvasMode; icon: typeof Hand }> = [
        { key: "nav", icon: Hand },
        { key: "select", icon: MousePointerClick },
        { key: "edit", icon: Type },
    ];
    // What the panel shows: one always-visible switch, like the HTML / CSS / JS tabs (owner, 2026-12-04).
    const views: Array<{ key: "preview" | "code" | "prompt"; icon: typeof Hand; onClick: () => void }> = [
        { key: "preview", icon: Eye, onClick: props.onBackToPreview },
        { key: "code", icon: Code2, onClick: props.onCode },
        { key: "prompt", icon: ScrollText, onClick: props.onPrompt },
    ];
    const sep = <span className="mx-0.5 h-5 w-px bg-border-strong" aria-hidden />;
    const dock = useDockPlacement(Boolean(props.aboveCodeDrawer));
    return (
        <div
            ref={dock.dockRef}
            data-dock-locked={dock.locked ? "true" : "false"}
            className={cn(
                "ws-dock pointer-events-auto absolute z-20 flex items-center gap-1 rounded-xl border border-solid border-border-strong bg-surface-2/95 p-1.5 shadow-2xl backdrop-blur",
                dock.free ? "left-[var(--dock-x)] top-[var(--dock-y)]" : "bottom-[var(--dock-bottom,1rem)] left-1/2 -translate-x-1/2",
                !dock.locked && "outline-dashed outline-1 outline-offset-[3px] outline-primary/70",
            )}
        >
            {props.notice ? (
                <div
                    role="status"
                    className={cn(
                        "absolute bottom-full left-1/2 mb-2 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-lg border border-solid px-3 py-1.5 text-label shadow-xl",
                        props.notice.tone === "ok" ? "border-border-strong bg-surface-2 text-foreground" : "border-destructive/50 bg-destructive/15 text-foreground",
                    )}
                >
                    {props.notice.tone === "ok" ? <Check className="h-3.5 w-3.5 text-success" aria-hidden /> : <AlertTriangle className="h-3.5 w-3.5 text-destructive" aria-hidden />}
                    <span>{props.notice.text}</span>
                    {props.notice.action ? (
                        <Button type="button" size="xs" className="h-6" onClick={props.notice.action.onClick}>
                            {props.notice.action.label}
                        </Button>
                    ) : null}
                    <Button type="button" size="icon-sm" variant="ghost" className="h-6 w-6 bg-transparent" aria-label={t("workspaceV2.dock.noticeClose")} onClick={props.notice.onClose}>
                        <X className="h-3.5 w-3.5" />
                    </Button>
                </div>
            ) : null}
            {!dock.locked ? (
                <span
                    role="button"
                    tabIndex={0}
                    aria-label={t("workspaceV2.dock.gripLabel")}
                    title={t("workspaceV2.dock.gripTitle")}
                    className={cn("flex h-7 w-4 touch-none items-center justify-center text-muted-strong", dock.dragging ? "cursor-grabbing" : "cursor-grab")}
                    onDoubleClick={dock.reset}
                    {...dock.grip}
                >
                    <GripVertical className="h-4 w-4" aria-hidden />
                </span>
            ) : null}
            <div className="flex rounded-lg bg-background/60 p-0.5" role="group" aria-label={t("workspaceV2.dock.viewLabel")}>
                {views.map(({ key, icon: Icon, onClick }) => {
                    const active = props.view === key;
                    return (
                        <Button
                            key={key}
                            type="button"
                            size="xs"
                            variant="ghost"
                            aria-pressed={active}
                            className={cn("relative h-7 gap-1.5 px-2.5", active ? "bg-primary/15 text-foreground" : "bg-transparent text-muted-strong")}
                            title={t(`workspaceV2.dock.${key}Title`)}
                            onClick={() => { if (!active) onClick(); }}
                        >
                            <Icon className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">{t(`workspaceV2.dock.view.${key}`)}</span>
                            {key === "preview" && props.previewPending && !active ? <span className="absolute right-1 top-1 h-1.5 w-1.5 animate-pulse rounded-full bg-primary" /> : null}
                        </Button>
                    );
                })}
            </div>
            {props.view === "preview" || props.split ? sep : null}
            {props.view === "preview" || props.split ? (
                <>
                    <div className="flex rounded-lg bg-background/60 p-0.5">
                        {modes.map(({ key, icon: Icon }) => {
                            const disabled = !props.hasArtifacts || (key === "edit" && !props.canEdit);
                            return (
                                <Button
                                    key={key}
                                    type="button"
                                    size="xs"
                                    variant="ghost"
                                    disabled={disabled}
                                    className={cn("h-7 gap-1.5 px-2.5", props.mode === key ? "bg-surface-3 text-foreground" : "bg-transparent text-muted-strong")}
                                    title={t(`workspaceV2.dock.${key}Title`)}
                                    onClick={() => props.onMode(key)}
                                >
                                    <Icon className="h-3.5 w-3.5" />
                                    <span className="hidden sm:inline">{t(`workspaceV2.dock.${key}`)}</span>
                                </Button>
                            );
                        })}
                    </div>
                    {props.mode === "edit" && props.images ? (
                        <DockImagesPanel items={props.images.items} selectedId={props.images.selectedId} onPick={props.images.onPick} onRescan={props.images.onRescan} />
                    ) : null}
                    {props.mode === "edit" ? (
                        <Button
                            type="button"
                            size="xs"
                            className="h-7 gap-1.5"
                            disabled={props.savingEdit || props.canSaveEdit === false}
                            onClick={props.onSaveEdit}
                            title={props.canSaveEdit === false ? t("workspaceV2.dock.saveNothing") : t("workspace.ui.saveEditTitle")}
                            aria-label={props.savingEdit ? t("workspace.ui.saveEditSaving") : t("workspaceV2.dock.save")}
                        >
                            <Save className="h-3.5 w-3.5 sm:hidden" aria-hidden />
                            <span className="hidden sm:inline">{props.savingEdit ? t("workspace.ui.saveEditSaving") : t("workspaceV2.dock.save")}</span>
                        </Button>
                    ) : null}
                    <span className="hidden md:block">{sep}</span>
                    <div className="hidden md:block">{props.viewportSlot}</div>
                </>
            ) : null}
            {sep}
            <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-pressed={dock.locked}
                className={cn("h-7 w-7 bg-transparent", dock.locked ? "text-accent" : "text-muted-strong")}
                title={t(dock.locked ? "workspaceV2.dock.lockedTitle" : "workspaceV2.dock.unlockedTitle")}
                aria-label={t("workspaceV2.dock.lockLabel")}
                onClick={dock.toggleLock}
            >
                {dock.locked ? <Lock className="h-4 w-4" /> : <LockOpen className="h-4 w-4" />}
            </Button>
        </div>
    );
}
