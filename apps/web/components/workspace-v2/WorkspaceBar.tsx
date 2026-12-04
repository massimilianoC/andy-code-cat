"use client";

import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ArrowLeft, BookOpen, ChevronDown, Download, FileImage, FileText, Hammer, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type { HubLocation } from "@/components/projectHub/projectHubNav";

export interface WorkspaceBarProps {
    projectName: string;
    onBack: () => void;
    onOpenHub: (location: HubLocation) => void;
    /** Publication status for the chip next to the name. */
    live: { online: boolean; version: number | null; stale: boolean };
    /** Build / Impara switch: absent when the rail carries it. */
    workMode?: "build" | "didactic";
    onWorkModeChange?: (mode: "build" | "didactic") => void;
    /** Clicking the publication status opens the publish menu. */
    onStatusClick?: () => void;
    costEur: number;
    /** Export / capture: absent while there is nothing to export. */
    exporting?: {
        zipBusy: boolean;
        captureBusy: boolean;
        onZip: () => void;
        onCapture: (format: "jpg" | "pdf") => void;
    };
    /** Version menu (the existing SnapshotHistoryPanel). */
    versionSlot?: ReactNode;
    /** Publish menu. */
    publishSlot: ReactNode;
    /** The open-the-site icon (OpenSiteButton), shown when the site is online. */
    openSite?: ReactNode;
}

/**
 * The workspace bar of the new interface (manual §6 Workspace): where you are and what you can do
 * with the whole project — name menu (Project Hub), publication status, Build/Impara, versions,
 * cost, export, publish. The tools that act on the page live in the preview toolbar.
 */
export function WorkspaceBar(props: WorkspaceBarProps) {
    const { t } = useTranslation();
    const hubItems: Array<{ key: string; location: HubLocation }> = [
        { key: "info", location: { tab: "info" } },
        { key: "brief", location: { tab: "brief" } },
        { key: "dati", location: { tab: "dati" } },
        { key: "analytics", location: { tab: "analytics" } },
        { key: "media", location: { tab: "media" } },
        { key: "costi", location: { tab: "costi" } },
    ];
    const { live } = props;
    return (
        <div className="flex h-12 shrink-0 items-center gap-1.5 border-0 border-b border-solid border-border bg-surface px-2 sm:gap-2 sm:px-3">
            <Button type="button" variant="ghost" size="bar" className="bg-transparent text-muted-strong" onClick={props.onBack} title={t("workspaceV2.bar.backTitle")}>
                <ArrowLeft className="h-4 w-4" />
                <span className="hidden sm:inline">{t("workspaceV2.bar.projects")}</span>
            </Button>
            <span className="hidden text-faint sm:inline">/</span>
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button type="button" variant="ghost" size="bar" className="max-w-[150px] bg-transparent sm:max-w-[280px] text-title-sm font-semibold">
                        <span className="truncate">{props.projectName}</span>
                        <ChevronDown className="h-3.5 w-3.5 text-faint" />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-64 p-1.5 text-label">
                    <DropdownMenuLabel className="text-caption uppercase tracking-wide text-faint">{t("workspaceV2.bar.projectMenu")}</DropdownMenuLabel>
                    {hubItems.map((item) => (
                        <DropdownMenuItem key={item.key} onSelect={() => props.onOpenHub(item.location)}>
                            {t(`workspaceV2.bar.hub.${item.key}`)}
                        </DropdownMenuItem>
                    ))}
                </DropdownMenuContent>
            </DropdownMenu>
            <Button
                type="button"
                variant="ghost"
                onClick={props.onStatusClick}
                className={cn(
                    "hidden h-6 items-center gap-1.5 rounded-full sm:inline-flex px-2.5 text-caption font-medium leading-none",
                    !live.online ? "bg-muted text-muted-foreground hover:bg-muted" : live.stale ? "bg-warning/15 text-warning hover:bg-warning/20" : "bg-success/15 text-success hover:bg-success/20",
                )}
                title={live.online && live.stale ? t("workspaceV2.bar.staleTitle") : undefined}
            >
                <span className={cn("h-1.5 w-1.5 rounded-full", !live.online ? "bg-muted-foreground" : live.stale ? "bg-warning" : "bg-success")} />
                {!live.online
                    ? t("workspaceV2.bar.draft")
                    : live.stale
                        ? t("workspaceV2.bar.onlineStale", { v: live.version ?? "?" })
                        : t("workspaceV2.bar.online", { v: live.version ?? "?" })}
            </Button>

            {props.workMode && props.onWorkModeChange ? (
            <div className="ml-3 hidden rounded-md border border-solid border-border p-0.5 lg:inline-flex">
                {(["build", "didactic"] as const).map((mode) => (
                    <Button
                        key={mode}
                        type="button"
                        size="xs"
                        variant="ghost"
                        className={cn("h-6 gap-1 px-2", props.workMode === mode ? "bg-surface-3 text-foreground" : "bg-transparent text-muted-strong")}
                        onClick={() => props.onWorkModeChange?.(mode)}
                        title={t(`workspaceV2.bar.mode.${mode}Title`)}
                    >
                        {mode === "build" ? <Hammer className="h-3.5 w-3.5" /> : <BookOpen className="h-3.5 w-3.5" />}
                        {t(`workspaceV2.bar.mode.${mode}`)}
                    </Button>
                ))}
            </div>
            ) : null}

            <div className="ml-auto flex items-center gap-1.5">
                <div className="hidden md:block">{props.versionSlot}</div>
                <Button
                    type="button"
                    variant="ghost"
                    size="bar"
                    className="hidden bg-transparent tabular-nums text-muted-strong sm:inline-flex"
                    title={t("workspaceV2.bar.costTitle")}
                    onClick={() => props.onOpenHub({ tab: "costi" })}
                >
                    €{props.costEur.toFixed(2)}
                </Button>
                {props.exporting ? (
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button type="button" variant="ghost" size="icon-sm" className="bg-transparent" title={t("workspaceV2.bar.exportTitle")}>
                                {props.exporting.zipBusy || props.exporting.captureBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-60 p-1.5 text-label">
                            <DropdownMenuItem disabled={props.exporting.zipBusy} onSelect={props.exporting.onZip}>
                                <Download className="mr-2 h-4 w-4" />
                                {t("workspaceV2.bar.exportZip")}
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuLabel className="text-caption uppercase tracking-wide text-faint">{t("workspaceV2.bar.capture")}</DropdownMenuLabel>
                            <DropdownMenuItem disabled={props.exporting.captureBusy} onSelect={() => props.exporting?.onCapture("jpg")}>
                                <FileImage className="mr-2 h-4 w-4" />
                                {t("workspaceV2.bar.captureJpg")}
                            </DropdownMenuItem>
                            <DropdownMenuItem disabled={props.exporting.captureBusy} onSelect={() => props.exporting?.onCapture("pdf")}>
                                <FileText className="mr-2 h-4 w-4" />
                                {t("workspaceV2.bar.capturePdf")}
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                ) : null}
                {props.openSite}
                {props.publishSlot}
            </div>
        </div>
    );
}
