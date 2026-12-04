"use client";

import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Columns2, Info, MousePointerClick, PencilLine, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { AnchoredPanel } from "./AnchoredPanel";

export type PreviewTabKey = "preview" | "html" | "css" | "js" | "prompt";

export interface PreviewSource {
    format: string;
    provider?: string | null;
    model?: string | null;
    quality: "none" | "clean" | "injected" | string;
    exampleCollections: string[];
    previewError?: string | null;
}

export interface PreviewToolbarProps {
    tab: PreviewTabKey;
    onTab: (tab: PreviewTabKey) => void;
    /** A new preview is waiting while a code tab is open. */
    previewPending: boolean;
    splitMode: boolean;
    onToggleSplit: () => void;
    hasArtifacts: boolean;
    canEdit: boolean;
    inspectMode: boolean;
    onToggleInspect: () => void;
    editMode: boolean;
    onToggleEdit: () => void;
    savingEdit: boolean;
    onSaveEdit: () => void;
    selectionLabel?: string;
    viewportSlot?: ReactNode;
    source: PreviewSource;
}

/**
 * One toolbar over the canvas (manual §6): view (page / code / prompt), the tools that act on the
 * page (Ispeziona, Modifica + Salva versione), the device width, and "where does this version come
 * from" folded into one ⓘ instead of a row of badges.
 */
export function PreviewToolbar(props: PreviewToolbarProps) {
    const { t } = useTranslation();
    const [infoOpen, setInfoOpen] = useState(false);
    const tabs: PreviewTabKey[] = props.splitMode ? ["html", "css", "js", "prompt"] : ["preview", "html", "css", "js", "prompt"];
    const pageTools = props.tab === "preview" || props.splitMode;
    const { source } = props;
    const sampleData = source.exampleCollections.length > 0;
    return (
        <div className="flex h-11 shrink-0 items-center gap-1.5 border-0 border-b border-solid border-border px-2 sm:gap-2 sm:px-3">
            <div className="inline-flex rounded-md border border-solid border-border p-0.5">
                {tabs.map((key) => (
                    <Button
                        key={key}
                        type="button"
                        size="xs"
                        variant="ghost"
                        className={cn("relative h-6 px-1.5 sm:px-2.5", props.tab === key ? "bg-surface-3 text-foreground" : "bg-transparent text-muted-strong")}
                        onClick={() => props.onTab(key)}
                        title={key === "prompt" ? t("workspace.ui.promptTabTitle") : undefined}
                    >
                        {t(`workspaceV2.toolbar.tab.${key}`)}
                        {key === "preview" && props.previewPending && props.tab !== "preview" ? (
                            <span className="absolute right-0.5 top-0.5 h-1.5 w-1.5 animate-pulse rounded-full bg-primary" />
                        ) : null}
                    </Button>
                ))}
            </div>
            <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                className={cn("hidden h-7 w-7 md:inline-flex", props.splitMode ? "bg-surface-3" : "bg-transparent")}
                onClick={props.onToggleSplit}
                title={t("workspaceV2.toolbar.split")}
            >
                <Columns2 className="h-4 w-4" />
            </Button>

            {pageTools ? (
                <div className="flex items-center gap-1 sm:ml-2 sm:gap-1.5">
                    <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={!props.hasArtifacts}
                        className={cn("h-7 border-border-strong", props.inspectMode ? "bg-primary/15 text-foreground" : "bg-transparent")}
                        onClick={props.onToggleInspect}
                        aria-label={t("workspaceV2.toolbar.inspect")}
                        title={props.hasArtifacts
                            ? (props.inspectMode ? t("workspace.ui.inspectOffTitle") : t("workspace.ui.inspectOnTitle"))
                            : t("workspace.ui.inspectNoArtifacts")}
                    >
                        <MousePointerClick className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">{t("workspaceV2.toolbar.inspect")}</span>
                    </Button>
                    {props.canEdit && !props.inspectMode ? (
                        <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            className={cn("h-7 border-border-strong", props.editMode ? "bg-primary/15 text-foreground" : "bg-transparent")}
                            onClick={props.onToggleEdit}
                            aria-label={t("workspaceV2.toolbar.edit")}
                            title={props.editMode ? t("workspace.ui.editOffTitle") : t("workspace.ui.editOnTitle")}
                        >
                            <PencilLine className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">{t("workspaceV2.toolbar.edit")}</span>
                        </Button>
                    ) : null}
                    {props.editMode ? (
                        <Button type="button" size="xs" className="h-7" disabled={props.savingEdit} onClick={props.onSaveEdit} title={t("workspace.ui.saveEditTitle")}>
                            <Save className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">{props.savingEdit ? t("workspace.ui.saveEditSaving") : t("workspaceV2.toolbar.saveVersion")}</span>
                        </Button>
                    ) : null}
                </div>
            ) : props.selectionLabel ? (
                <span className="ml-2 truncate text-caption text-faint">{props.selectionLabel}</span>
            ) : null}

            <div className="ml-auto flex items-center gap-1.5">
                {sampleData ? (
                    <span className="hidden rounded-full bg-warning/15 px-2 py-0.5 text-caption text-warning sm:inline" title={source.exampleCollections.join(", ")}>
                        {t("workspace.siteData.exampleData")}
                    </span>
                ) : null}
                {source.previewError ? (
                    <span className="rounded-full bg-destructive/15 px-2 py-0.5 text-caption text-destructive" title={source.previewError}>
                        {t("workspace.siteData.previewUnavailable")}
                    </span>
                ) : null}
                {pageTools && props.hasArtifacts ? <div className="hidden md:block">{props.viewportSlot}</div> : null}
                <AnchoredPanel
                    open={infoOpen}
                    onClose={() => setInfoOpen(false)}
                    className="w-64"
                    trigger={
                        <Button type="button" size="icon-sm" variant="ghost" className="h-7 w-7 bg-transparent" title={t("workspaceV2.toolbar.sourceTitle")} onClick={() => setInfoOpen((v) => !v)}>
                            <Info className="h-4 w-4" />
                        </Button>
                    }
                >
                    <p className="m-0 mb-2 font-semibold">{t("workspaceV2.toolbar.sourceTitle")}</p>
                    <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                        <dt className="text-faint">{t("workspaceV2.toolbar.provider")}</dt><dd className="m-0 truncate">{source.provider ?? "—"}</dd>
                        <dt className="text-faint">{t("workspaceV2.toolbar.model")}</dt><dd className="m-0 truncate">{source.model ?? "—"}</dd>
                        <dt className="text-faint">{t("workspaceV2.toolbar.quality")}</dt><dd className="m-0">{source.quality === "none" ? "—" : source.quality}</dd>
                        <dt className="text-faint">{t("workspaceV2.toolbar.format")}</dt><dd className="m-0">{source.format}</dd>
                    </dl>
                </AnchoredPanel>
            </div>
        </div>
    );
}
