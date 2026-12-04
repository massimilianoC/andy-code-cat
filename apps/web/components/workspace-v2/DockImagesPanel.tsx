"use client";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Image as ImageIcon, RefreshCw } from "lucide-react";
import type { MediaItem } from "@/components/media";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { AnchoredPanel } from "./AnchoredPanel";
import { mediaItemName } from "./dockImages";

/**
 * "Immagini (n)" in the dock while in Modifica: the images of the page shown in the preview. Picking
 * one runs the same flow as clicking it in the preview (the page scrolls to it and the image tools
 * open in the chat) — the caller passes the workspace's own handler.
 */
export function DockImagesPanel(props: {
    items: MediaItem[];
    selectedId: string | null;
    onPick: (item: MediaItem) => void;
    onRescan: () => void;
}) {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    const count = props.items.length;
    return (
        <AnchoredPanel
            open={open && count > 0}
            onClose={() => setOpen(false)}
            side="top"
            align="start"
            className="w-72 p-2"
            trigger={
                <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    disabled={count === 0}
                    aria-expanded={open && count > 0}
                    aria-label={t("workspaceV2.dock.imagesLabel", { count })}
                    title={count === 0 ? t("workspaceV2.dock.imagesNone") : t("workspaceV2.dock.imagesTitle")}
                    className={cn("h-7 gap-1.5 px-2", open ? "bg-surface-3 text-foreground" : "bg-transparent text-muted-strong")}
                    onClick={() => setOpen((v) => !v)}
                >
                    <ImageIcon className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">{t("workspaceV2.dock.images")}</span>
                    <span className="rounded-full bg-surface-3 px-1.5 text-caption tabular-nums text-muted-strong">{count}</span>
                </Button>
            }
        >
            <div className="mb-1.5 flex items-center justify-between gap-2 px-1">
                <span className="text-caption font-semibold uppercase tracking-wide text-faint">{t("workspaceV2.dock.imagesHeading", { count })}</span>
                <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    className="h-6 w-6 bg-transparent text-muted-strong"
                    title={t("workspaceV2.dock.imagesRescan")}
                    aria-label={t("workspaceV2.dock.imagesRescan")}
                    onClick={props.onRescan}
                >
                    <RefreshCw className="h-3.5 w-3.5" />
                </Button>
            </div>
            <ul className="m-0 flex max-h-80 list-none flex-col gap-0.5 overflow-y-auto p-0">
                {props.items.map((item) => {
                    const name = mediaItemName(item) ?? t("workspaceV2.dock.imageEmbedded");
                    const selected = item.id === props.selectedId;
                    return (
                        <li key={item.id}>
                            <Button
                                type="button"
                                variant="ghost"
                                className={cn(
                                    "h-auto w-full justify-start gap-2.5 px-1.5 py-1.5 text-left",
                                    selected ? "bg-surface-3 text-foreground" : "bg-transparent text-foreground",
                                )}
                                onClick={() => {
                                    props.onPick(item);
                                    setOpen(false);
                                }}
                            >
                                <img src={item.src} alt="" aria-hidden className="h-10 w-14 shrink-0 rounded-md bg-background object-cover" />
                                <span className="flex min-w-0 flex-col">
                                    <span className="truncate text-label">{name}</span>
                                    <span className="text-caption text-faint">
                                        {t(item.mediaType === "background" ? "workspaceV2.dock.imageKindBackground" : "workspaceV2.dock.imageKindImage")}
                                        {item.width && item.height ? ` · ${item.width}×${item.height}` : ""}
                                    </span>
                                </span>
                            </Button>
                        </li>
                    );
                })}
            </ul>
        </AnchoredPanel>
    );
}
