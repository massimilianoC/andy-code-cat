"use client";

import { useTranslation } from "react-i18next";
import { Code2, Eye, Hand, MousePointerClick, ScrollText, Type } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type CanvasMode = "nav" | "select" | "edit";

/**
 * The floating tool dock over the canvas (mockup, Framer-style): Naviga / Seleziona / Modifica,
 * Salva come versione while editing, device width, code and prompt — and the way back to the
 * preview when code or prompt are open.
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
    onSaveEdit: () => void;
    viewportSlot: ReactNode;
    onCode: () => void;
    onPrompt: () => void;
    onBackToPreview: () => void;
    previewPending: boolean;
}) {
    const { t } = useTranslation();
    const modes: Array<{ key: CanvasMode; icon: typeof Hand }> = [
        { key: "nav", icon: Hand },
        { key: "select", icon: MousePointerClick },
        { key: "edit", icon: Type },
    ];
    const sep = <span className="mx-0.5 h-5 w-px bg-border-strong" aria-hidden />;
    return (
        <div className="pointer-events-auto absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1 rounded-xl border border-solid border-border-strong bg-surface-2/95 p-1.5 shadow-2xl backdrop-blur">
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
                    {props.mode === "edit" ? (
                        <Button type="button" size="xs" className="h-7" disabled={props.savingEdit} onClick={props.onSaveEdit} title={t("workspace.ui.saveEditTitle")}>
                            {props.savingEdit ? t("workspace.ui.saveEditSaving") : t("workspaceV2.dock.save")}
                        </Button>
                    ) : null}
                    {sep}
                    <div className="hidden md:block">{props.viewportSlot}</div>
                    <span className="hidden md:block">{sep}</span>
                </>
            ) : (
                <>
                    <Button type="button" size="xs" variant="ghost" className="relative h-7 bg-transparent" onClick={props.onBackToPreview}>
                        <Eye className="h-3.5 w-3.5" />
                        {t("workspaceV2.dock.backToPreview")}
                        {props.previewPending ? <span className="absolute right-1 top-1 h-1.5 w-1.5 animate-pulse rounded-full bg-primary" /> : null}
                    </Button>
                    {sep}
                </>
            )}
            <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                className={cn("h-7 w-7", props.view === "code" ? "bg-surface-3 text-foreground" : "bg-transparent text-muted-strong")}
                title={t("workspaceV2.dock.code")}
                onClick={props.onCode}
            >
                <Code2 className="h-4 w-4" />
            </Button>
            <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                className={cn("h-7 w-7", props.view === "prompt" ? "bg-surface-3 text-foreground" : "bg-transparent text-muted-strong")}
                title={t("workspaceV2.dock.prompt")}
                onClick={props.onPrompt}
            >
                <ScrollText className="h-4 w-4" />
            </Button>
        </div>
    );
}
