"use client";

import { useTranslation } from "react-i18next";
import {
    AlertTriangle, ClipboardCopy, Copy, Database, ExternalLink, FileText, Globe, Info, Loader2, MoreHorizontal, Settings, Sparkles, Trash2,
} from "lucide-react";
import type { Project } from "@/lib/api";
import { ownerSiteLink, resolvePublicSiteAddress } from "@/app/workspace/features/header/publishUrl";
import { ArtifactBadges } from "@/components/ArtifactBadges";
import CostBadge from "@/components/cost/CostBadge";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { QrCodeMenu } from "@/components/shell/QrCodeMenu";
import { isArcadeProject } from "@/lib/arcade/arcadeRecipe";
import { relativeTime } from "./format";
import { useProjectPreview } from "./useProjectPreview";

const GRADIENTS = [
    "from-indigo-400 to-purple-500", "from-sky-400 to-blue-600", "from-emerald-400 to-teal-600", "from-rose-400 to-pink-600",
    "from-amber-400 to-orange-500", "from-violet-400 to-indigo-600", "from-cyan-400 to-sky-600", "from-fuchsia-400 to-purple-600",
];

/** Spreads the gradients over the whole id: Mongo ids share their first characters. */
function gradientIndex(id: string): number {
    let hash = 0;
    for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
    return hash % GRADIENTS.length;
}

/** The card's fallback cover for a project without an image (the kiosk's Libreria cards too). */
export function projectCardGradient(id: string): string {
    return GRADIENTS[gradientIndex(id)]!;
}

export interface ProjectCardV2Props {
    project: Project;
    template?: { label: string; category?: string };
    onOpen: (project: Project) => void;
    onOpenSettings: (project: Project) => void;
    onOpenData: (project: Project) => void;
    onDuplicate: (project: Project) => void;
    onDelete: (project: Project) => void;
    onCopyPrompt: (project: Project, what: "userPrompt" | "brief") => void;
    /** "Migliora questo gioco" (ARCADE_LIBRARY_REVIEW.md §9): offered on Arcade games with a version. */
    onImprove?: (project: Project) => void;
    /** A background run in flight on this project: the card says Andy is working on it, with a spinner. */
    activeRun?: { kind: string } | null;
}

/**
 * Project card of the new dashboard (UI_DESIGN_SYSTEM.md §5 ProjectCard): the picture first, at
 * most three signals, everything else one click away (ⓘ details, ⋯ actions). Same functions as
 * the classic ProjectCard: open, published site, settings (Hub), data, duplicate, copy prompt,
 * copy brief, delete; details: template, versions, SDK/forms/capabilities, cost, created, prompt.
 */
export function ProjectCardV2({ project, template, onOpen, onOpenSettings, onOpenData, onDuplicate, onDelete, onCopyPrompt, onImprove, activeRun }: ProjectCardV2Props) {
    const { t, i18n } = useTranslation();
    const { imageUrl, legacyHtml, promptExcerpt, snapCount } = useProjectPreview(project);
    const gradient = GRADIENTS[gradientIndex(project.id)];
    const forms = project.artifactStatus?.forms;
    const formsWarning = forms === "not_configured" || forms === "unmanaged";
    const records = project.dataRecords ?? 0;
    const siteHref = project.publishedUrl ? ownerSiteLink(project.publishedUrl) : null;

    return (
        <div data-project-id={project.id} data-working={activeRun ? "true" : undefined} className="group relative aspect-[4/3] overflow-hidden rounded-xl border border-border-strong bg-card data-[working=true]:border-primary/70 transition-colors hover:border-primary/60 border-solid data-[returned=true]:ring-2 data-[returned=true]:ring-primary data-[returned=true]:ring-offset-2 data-[returned=true]:ring-offset-background">
            {/* Picture: the whole card is the open target */}
            <Button
                type="button"
                variant="ghost"
                className="absolute inset-0 block h-full w-full rounded-none bg-transparent p-0 hover:bg-transparent"
                aria-label={t("dashboardV2.card.open", { name: project.name })}
                onClick={() => onOpen(project)}
            >
                {imageUrl ? (
                    <img src={imageUrl} alt="" aria-hidden className="pointer-events-none h-full w-full select-none object-cover object-top" />
                ) : legacyHtml ? (
                    <span className="pointer-events-none absolute inset-0 overflow-hidden">
                        <iframe
                            srcDoc={legacyHtml}
                            title={t("dashboardV2.card.preview", { name: project.name })}
                            sandbox="allow-scripts"
                            scrolling="no"
                            aria-hidden
                            className="h-[720px] w-[960px] origin-top-left scale-[0.42] border-0"
                        />
                    </span>
                ) : (
                    <span className={cn("absolute inset-0 flex items-center justify-center bg-gradient-to-br", gradient)}>
                        <span className="select-none text-8xl font-bold text-white/40">{project.name.charAt(0).toUpperCase()}</span>
                    </span>
                )}
                <span className="pointer-events-none absolute inset-x-0 bottom-0 h-3/5 bg-gradient-to-t from-black/90 via-black/50 to-transparent" />
            </Button>

            {/* Status */}
            <span className="pointer-events-none absolute left-3 top-3" aria-live="polite">
                {activeRun ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-black/75 px-2.5 py-0.5 text-caption font-medium text-primary-foreground ring-1 ring-primary/70">
                        <Loader2 className="h-3 w-3 animate-spin text-primary motion-reduce:animate-none" aria-hidden />
                        {t(activeRun.kind === "turn" ? "dashboardV2.card.improving" : "dashboardV2.card.creating")}
                    </span>
                ) : project.publishedUrl ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-black/70 px-2.5 py-0.5 text-caption font-medium text-success">
                        <span className="h-1.5 w-1.5 rounded-full bg-success" />
                        {t("dashboardV2.card.online")}
                    </span>
                ) : (
                    <span className="inline-flex rounded-full bg-black/70 px-2.5 py-0.5 text-caption font-medium text-muted-strong">
                        {t("dashboardV2.card.draft")}
                    </span>
                )}
            </span>

            {/* Quick actions on hover */}
            <div className="absolute right-2 top-2 flex gap-1 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
                {project.publishedUrl ? (
                    <QrCodeMenu
                        publicUrl={resolvePublicSiteAddress(project.publishedUrl)}
                        betaUrl={project.betaUrl ? resolvePublicSiteAddress(project.betaUrl) : null}
                        fileName={`qr-${project.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || project.id}`}
                    />
                ) : null}
                <Button type="button" size="icon-sm" variant="secondary" className="bg-black/70 text-white hover:bg-black/90" title={t("card.menu.settings")} aria-label={t("card.menu.settings")} onClick={() => onOpenSettings(project)}>
                    <Settings className="h-4 w-4" />
                </Button>
                <Button type="button" size="icon-sm" variant="secondary" className="bg-black/70 text-white hover:bg-black/90" title={t("card.menu.openData")} aria-label={t("card.menu.openData")} onClick={() => onOpenData(project)}>
                    <Database className="h-4 w-4" />
                </Button>
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button type="button" size="icon-sm" variant="secondary" className="bg-black/70 text-white hover:bg-black/90" aria-label={t("card.options")}>
                            <MoreHorizontal className="h-4 w-4" />
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-56 p-1.5 text-label">
                        <DropdownMenuItem className="gap-2" onSelect={() => onOpen(project)}><ExternalLink className="h-4 w-4 text-faint" />{t("card.menu.open")}</DropdownMenuItem>
                        {siteHref ? (
                            <DropdownMenuItem className="gap-2" onSelect={() => window.open(siteHref, "_blank", "noopener,noreferrer")}><Globe className="h-4 w-4 text-faint" />{t("dashboardV2.card.openSite")}</DropdownMenuItem>
                        ) : null}
                        {onImprove && isArcadeProject(project) && project.activeSnapshotId ? (
                            <DropdownMenuItem className="gap-2" onSelect={() => onImprove(project)}><Sparkles className="h-4 w-4 text-faint" />{t("arcade.improve.eyebrow")}</DropdownMenuItem>
                        ) : null}
                        <DropdownMenuItem className="gap-2" onSelect={() => onOpenSettings(project)}><Settings className="h-4 w-4 text-faint" />{t("card.menu.settings")}</DropdownMenuItem>
                        <DropdownMenuItem className="gap-2" onSelect={() => onOpenData(project)}><Database className="h-4 w-4 text-faint" />{t("card.menu.openData")}</DropdownMenuItem>
                        <DropdownMenuItem className="gap-2" onSelect={() => onDuplicate(project)}><Copy className="h-4 w-4 text-faint" />{t("card.menu.duplicate")}</DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem className="gap-2" onSelect={() => onCopyPrompt(project, "userPrompt")}><ClipboardCopy className="h-4 w-4 text-faint" />{t("card.menu.copyPrompt")}</DropdownMenuItem>
                        <DropdownMenuItem className="gap-2" onSelect={() => onCopyPrompt(project, "brief")}><FileText className="h-4 w-4 text-faint" />{t("card.menu.copyBrief")}</DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem className="gap-2 text-destructive focus:bg-destructive/10 focus:text-destructive" onSelect={() => onDelete(project)}><Trash2 className="h-4 w-4" />{t("card.menu.delete")}</DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>

            {/* Footer: name, template · time, at most three signals */}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end gap-2 px-3.5 pb-3">
                <div className="min-w-0 flex-1">
                    <div className="truncate text-title-sm font-semibold text-white">{project.name}</div>
                    <div className="truncate text-caption text-white/70">
                        {template ? `${template.label} · ` : ""}{relativeTime(project.createdAt, t)}
                    </div>
                </div>
                <div className="pointer-events-auto flex shrink-0 items-center gap-1">
                    {formsWarning ? (
                        <span className="inline-flex h-7 items-center rounded-md bg-black/60 px-1.5 text-warning" title={forms === "unmanaged" ? t("card.badge.formNotDelivering") : t("card.badge.formsNotConfigured")}>
                            <AlertTriangle className="h-4 w-4" />
                        </span>
                    ) : null}
                    {records > 0 ? (
                        <Button type="button" size="xs" variant="secondary" className="bg-black/60 text-white hover:bg-black/80" title={t("card.data", { count: records, name: project.name })} onClick={() => onOpenData(project)}>
                            <Database className="h-3.5 w-3.5" />
                            <span className="tabular-nums">{records}</span>
                        </Button>
                    ) : null}
                    {siteHref ? (
                        <Button asChild size="icon-sm" variant="secondary" className="h-7 w-7 bg-black/60 text-white hover:bg-black/80">
                            <a href={siteHref} target="_blank" rel="noopener noreferrer" title={t("dashboardV2.card.openSite")} aria-label={t("dashboardV2.card.openSite")}>
                                <Globe className="h-3.5 w-3.5" />
                            </a>
                        </Button>
                    ) : null}
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button type="button" size="icon-sm" variant="secondary" className="h-7 w-7 bg-black/60 text-white hover:bg-black/80" aria-label={t("dashboardV2.card.details")} title={t("dashboardV2.card.details")}>
                                <Info className="h-3.5 w-3.5" />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" side="top" className="w-80 p-3 text-label">
                            <dl className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2">
                                {template ? (<><dt className="text-faint">{t("dashboardV2.card.template")}</dt><dd>{template.category ? `${template.category} · ` : ""}{template.label}</dd></>) : null}
                                <dt className="text-faint">{t("dashboardV2.card.versions")}</dt><dd>{snapCount > 0 ? snapCount : "—"}</dd>
                                {project.artifactStatus?.artifact ? (<><dt className="text-faint">{t("dashboardV2.card.features")}</dt><dd className="flex flex-wrap gap-1"><ArtifactBadges status={project.artifactStatus} /></dd></>) : null}
                                {project.totalCostEur != null && project.totalCostEur > 0 ? (
                                    <><dt className="text-faint">{t("dashboardV2.card.cost")}</dt><dd><CostBadge amount={project.totalCostEur} projectId={project.id} scope="project" label="Costo LLM" /></dd></>
                                ) : null}
                                <dt className="text-faint">{t("dashboardV2.card.created")}</dt>
                                <dd>{new Date(project.createdAt).toLocaleDateString(i18n.language || undefined, { day: "numeric", month: "short", year: "numeric" })}</dd>
                            </dl>
                            {promptExcerpt ? <p className="mt-3 border-0 border-t border-solid border-border pt-2 text-caption italic text-muted-strong">“{promptExcerpt}”</p> : null}
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>
            </div>
        </div>
    );
}
