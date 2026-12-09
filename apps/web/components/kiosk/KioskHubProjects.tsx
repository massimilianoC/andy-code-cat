"use client";

import { useMemo, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { KIOSK_MAX_ITEMS, KIOSK_SHELF_SOURCES } from "@andy-code-cat/contracts";
import type { Project } from "@/lib/api/projects";
import { kioskShelfIds, moveItemDown } from "@/lib/kiosk/kioskHub";
import { moveItemUp, toggleItem } from "@/lib/kiosk/kioskUi";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { HubSegmented, HubSettingRow, HubSettingsGroup, HubSettingsRows } from "@/components/hub-v2/HubControls";
import { KioskProjectThumb } from "./KioskProjectThumb";
import type { KioskSectionProps } from "./KioskHubDialog";

/** One project row of the kiosk screens: picture, name, published or not, and its actions. */
export function KioskProjectRow({ project, index, fallbackName, actions }: { project: Project | null; index?: number; fallbackName: string; actions?: ReactNode }) {
    const { t } = useTranslation();
    return (
        <li className="flex items-center gap-3 px-3 py-2">
            {index !== undefined ? <span className="w-5 text-right text-caption tabular-nums text-faint">{index + 1}</span> : null}
            {project ? <KioskProjectThumb project={project} className="h-9 w-12 shrink-0 rounded-md" /> : <span className="h-9 w-12 shrink-0 rounded-md bg-surface-2" />}
            <span className="min-w-0 flex-1 truncate text-body">{project?.name ?? fallbackName}</span>
            {project && !project.publishedUrl ? <Badge variant="secondary">{t("kioskHub.projects.notPublished")}</Badge> : null}
            {actions}
        </li>
    );
}

/**
 * Progetti (KIOSK_MODE.md §12.6 K2): where the shelf comes from — hand-picked (add, remove,
 * reorder) or every game of the owner, shown read-only. Guests see only the published ones.
 */
export function KioskHubProjects({ kiosk, projects, save, saveSettings }: KioskSectionProps) {
    const { t } = useTranslation();
    const byId = useMemo(() => new Map(projects.map((project) => [project.id, project])), [projects]);
    const manual = kiosk.settings.shelfSource === "manual";
    const shelf = kioskShelfIds(kiosk, projects);
    const offShelf = projects.filter((project) => !kiosk.itemIds.includes(project.id) && !kiosk.pendingItemIds.includes(project.id));
    // With the shelf the edit was made on: a guest's item appended meanwhile is never overwritten
    // (409 KIOSK_SHELF_CHANGED, then the Hub shows the fresh shelf).
    const setItems = (itemIds: string[]) => void save({ itemIds, itemIdsBase: kiosk.itemIds });

    return (
        <>
            <HubSettingsRows>
                <HubSettingRow label={t("kioskHub.projects.source")} hint={t("kioskHub.projects.sourceHint")}>
                    <HubSegmented label={t("kioskHub.projects.source")} value={kiosk.settings.shelfSource}
                        options={KIOSK_SHELF_SOURCES.map((source) => ({ value: source, label: t(`kioskHub.projects.sources.${source}`) }))}
                        onChange={(shelfSource) => void saveSettings({ shelfSource })} />
                </HubSettingRow>
            </HubSettingsRows>

            <HubSettingsGroup
                title={t("kioskHub.projects.shelf", { count: shelf.length, max: KIOSK_MAX_ITEMS })}
                hint={t("kioskHub.projects.shelfHint")}
                actions={manual && offShelf.length > 0 && kiosk.itemIds.length < KIOSK_MAX_ITEMS ? (
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button type="button" size="bar" variant="outline" className="gap-1.5">
                                <Plus className="h-4 w-4" />
                                {t("kioskHub.projects.add")}
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="max-h-80 w-72 overflow-y-auto">
                            {offShelf.map((project) => (
                                <DropdownMenuItem key={project.id} className="gap-2" onSelect={() => setItems(toggleItem(kiosk.itemIds, project.id))}>
                                    <span className="flex-1 truncate">{project.name}</span>
                                    {!project.publishedUrl ? <span className="text-caption text-faint">{t("kioskHub.projects.notPublished")}</span> : null}
                                </DropdownMenuItem>
                            ))}
                        </DropdownMenuContent>
                    </DropdownMenu>
                ) : undefined}
            >
                {shelf.length === 0 ? (
                    <p className="m-0 rounded-lg border border-dashed border-border-strong px-4 py-6 text-center text-body text-muted-strong">
                        {manual ? t("kioskHub.projects.emptyManual") : t("kioskHub.projects.emptyAll")}
                    </p>
                ) : (
                    <ol className="m-0 flex list-none flex-col divide-y divide-solid divide-border overflow-hidden rounded-lg border border-solid border-border-strong bg-card p-0">
                        {shelf.map((id, index) => (
                            <KioskProjectRow key={id} index={index} project={byId.get(id) ?? null} fallbackName={t("kioskHub.projects.missing")}
                                actions={manual ? (
                                    <span className="flex shrink-0 gap-0.5">
                                        <Button type="button" size="icon-sm" variant="ghost" aria-label={t("kioskHub.projects.moveUp")} title={t("kioskHub.projects.moveUp")} disabled={index === 0}
                                            onClick={() => setItems(moveItemUp(kiosk.itemIds, index))}>
                                            <ArrowUp className="h-4 w-4" />
                                        </Button>
                                        <Button type="button" size="icon-sm" variant="ghost" aria-label={t("kioskHub.projects.moveDown")} title={t("kioskHub.projects.moveDown")} disabled={index === shelf.length - 1}
                                            onClick={() => setItems(moveItemDown(kiosk.itemIds, index))}>
                                            <ArrowDown className="h-4 w-4" />
                                        </Button>
                                        <Button type="button" size="icon-sm" variant="ghost" aria-label={t("kioskHub.projects.remove")} title={t("kioskHub.projects.remove")}
                                            onClick={() => setItems(toggleItem(kiosk.itemIds, id))}>
                                            <Trash2 className="h-4 w-4" />
                                        </Button>
                                    </span>
                                ) : undefined} />
                        ))}
                    </ol>
                )}
                {!manual ? <p className="m-0 text-label text-faint">{t("kioskHub.projects.allHint")}</p> : null}
            </HubSettingsGroup>
        </>
    );
}
