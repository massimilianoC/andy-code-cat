"use client";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Columns2, Eye, Info, Maximize2, PanelBottom, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { AnchoredPanel } from "./AnchoredPanel";
import type { CodeLayout } from "./codeLayout";

export type CodeTab = "html" | "css" | "js";
export type PreviewTabKey = "preview" | CodeTab | "prompt";

/** Where the version on screen comes from, shown behind ⓘ. */
export interface PreviewSource {
    format: string;
    provider?: string | null;
    model?: string | null;
    quality: "none" | "clean" | "injected" | string;
    exampleCollections: string[];
    previewError?: string | null;
}

/**
 * The browser frame over the canvas (mockup): what you are looking at — page, version, address,
 * sample data — with "where this version comes from" behind ⓘ and a reload. In code view the same
 * bar holds the HTML / CSS / JS tabs and where the code sits: below, side by side or full screen.
 */
export function PreviewFrameBar(props: {
    mode: "preview" | "code" | "prompt";
    version: number | null;
    address: string | null;
    source: PreviewSource;
    onReload: () => void;
    codeTab?: CodeTab;
    onCodeTab?: (tab: CodeTab) => void;
    codeLayout?: CodeLayout;
    onCodeLayout?: (layout: CodeLayout) => void;
    selectionLabel?: string;
}) {
    const { t } = useTranslation();
    const [infoOpen, setInfoOpen] = useState(false);
    const { source } = props;
    return (
        <div className="flex h-9 shrink-0 items-center gap-2 rounded-t-lg border-0 border-b border-solid border-border bg-surface-2 px-3">
            <span className="flex gap-1" aria-hidden>
                <span className="h-2.5 w-2.5 rounded-full bg-border-strong" />
                <span className="h-2.5 w-2.5 rounded-full bg-border-strong" />
                <span className="h-2.5 w-2.5 rounded-full bg-border-strong" />
            </span>
            {props.mode === "code" && props.onCodeTab ? (
                <div className="ml-2 flex items-center gap-1">
                    {(["html", "css", "js"] as const).map((tab) => (
                        <Button
                            key={tab}
                            type="button"
                            size="xs"
                            variant="ghost"
                            className={cn("h-6 px-2.5", props.codeTab === tab ? "bg-surface-3 text-foreground" : "bg-transparent text-muted-strong")}
                            onClick={() => props.onCodeTab?.(tab)}
                        >
                            {tab.toUpperCase()}
                        </Button>
                    ))}
                    {props.onCodeLayout ? (
                        <div role="group" aria-label={t("workspaceV2.frame.codeLayout")} className="ml-1 flex items-center gap-0.5 rounded-md bg-background/60 p-0.5">
                            {(
                                [
                                    { key: "below", icon: PanelBottom, label: "workspaceV2.frame.codeBelow", className: "" },
                                    { key: "side", icon: Columns2, label: "workspaceV2.frame.sideBySide", className: "hidden md:inline-flex" },
                                    { key: "full", icon: Maximize2, label: "workspaceV2.frame.codeFull", className: "" },
                                ] as const
                            ).map(({ key, icon: Icon, label, className }) => (
                                <Button
                                    key={key}
                                    type="button"
                                    size="xs"
                                    variant="ghost"
                                    aria-pressed={props.codeLayout === key}
                                    title={t(label)}
                                    className={cn("h-5 gap-1 px-1.5", className, props.codeLayout === key ? "bg-surface-3 text-foreground" : "bg-transparent text-muted-strong")}
                                    onClick={() => props.onCodeLayout?.(key)}
                                >
                                    <Icon className="h-3.5 w-3.5" aria-hidden />
                                    <span className="hidden lg:inline">{t(label)}</span>
                                </Button>
                            ))}
                        </div>
                    ) : null}
                    {props.selectionLabel ? <span className="ml-2 truncate text-caption text-faint">{props.selectionLabel}</span> : null}
                </div>
            ) : (
                <div className="ml-2 flex min-w-0 flex-1 items-center gap-1.5 rounded-md bg-background/60 px-2.5 py-0.5 text-label text-muted-strong">
                    <Eye className="h-3.5 w-3.5 shrink-0 text-faint" />
                    <span className="font-medium text-foreground">{props.mode === "prompt" ? t("workspaceV2.frame.prompt") : t("workspaceV2.frame.preview")}</span>
                    {props.version != null ? <span>· v{props.version}</span> : null}
                    {props.address ? <span className="truncate">· {props.address}</span> : null}
                </div>
            )}
            <div className="ml-auto flex items-center gap-1">
                {source.exampleCollections.length > 0 ? (
                    <span className="hidden rounded-full bg-warning/20 px-2 text-caption text-warning sm:inline" title={source.exampleCollections.join(", ")}>
                        {t("workspace.siteData.exampleData")}
                    </span>
                ) : null}
                {source.previewError ? (
                    <span className="rounded-full bg-destructive/15 px-2 text-caption text-destructive" title={source.previewError}>
                        {t("workspace.siteData.previewUnavailable")}
                    </span>
                ) : null}
                <AnchoredPanel
                    open={infoOpen}
                    onClose={() => setInfoOpen(false)}
                    className="w-64"
                    trigger={
                        <Button type="button" size="icon-sm" variant="ghost" className="h-6 w-6 bg-transparent text-muted-strong" title={t("workspaceV2.toolbar.sourceTitle")} onClick={() => setInfoOpen((v) => !v)}>
                            <Info className="h-3.5 w-3.5" />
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
                {props.mode === "preview" ? (
                    <Button type="button" size="icon-sm" variant="ghost" className="h-6 w-6 bg-transparent text-muted-strong" title={t("workspaceV2.frame.reload")} onClick={props.onReload}>
                        <RotateCw className="h-3.5 w-3.5" />
                    </Button>
                ) : null}
            </div>
        </div>
    );
}
