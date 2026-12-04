"use client";

import React, { useEffect, useRef, useState } from "react";
import { ownerSiteLink } from "@/app/workspace/features/header/publishUrl";
import { useTranslation } from "react-i18next";
import type { Project } from "../lib/api";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { getThumbnail, getPromptExcerpt, getSnapCount } from "@/lib/thumbnail";
import { getValidAccessToken, refreshAccessToken } from "@/lib/api/call";
import { downloadProjectAssetDataUrl } from "@/lib/api/assets";
import CostBadge from "@/components/cost/CostBadge";
import { ArtifactBadges } from "@/components/ArtifactBadges";
import { Database, Settings } from "lucide-react";

interface ProjectCardProps {
    project: Project;
    onOpen: (project: Project) => void;
    onOpenData?: (project: Project) => void;
    /** Opens the Project Hub (settings, media, data, analytics) in a dialog. */
    onOpenSettings?: (project: Project) => void;
    /** Template the project was made from, and its macro category (e.g. "Game & XR"). */
    template?: { label: string; category?: string };
    onDuplicate: (project: Project) => void;
    onDelete: (project: Project) => void;
    onCopyPrompt?: (project: Project, what: "userPrompt" | "brief") => void;
}

const GRADIENT_PALETTES = [
    "from-indigo-400 to-purple-500",
    "from-sky-400 to-blue-600",
    "from-emerald-400 to-teal-600",
    "from-rose-400 to-pink-600",
    "from-amber-400 to-orange-500",
    "from-violet-400 to-indigo-600",
    "from-cyan-400 to-sky-600",
    "from-fuchsia-400 to-purple-600",
];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function relativeTime(dateString: string, t: (key: string, opts?: any) => string): string {
    const diff = Date.now() - new Date(dateString).getTime();
    const minutes = Math.floor(diff / 60_000);
    if (minutes < 2) return t("time.justNow");
    if (minutes < 60) return t("time.minutesAgo", { count: minutes });
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return t("time.hoursAgo", { count: hours });
    const days = Math.floor(hours / 24);
    if (days < 7) return t("time.daysAgo", { count: days });
    return new Date(dateString).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

/** Fetch a thumbnail JPEG with auth and return an object URL, or null on failure. */
export async function fetchThumbnailBlobUrl(projectId: string, snapshotId: string): Promise<string | null> {
    const base = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000").replace(/\/$/, "");
    const url = `${base}/v1/projects/${projectId}/preview-snapshots/${snapshotId}/thumbnail`;
    try {
        async function fetchThumbnail(accessToken: string) {
            return fetch(url, {
                headers: {
                    Authorization: `Bearer ${accessToken}`,
                    "x-project-id": projectId,
                },
            });
        }
        let res = await fetchThumbnail(await getValidAccessToken());
        if (res.status === 401) {
            res = await fetchThumbnail(await refreshAccessToken());
        }
        if (!res.ok) return null;
        const blob = await res.blob();
        return URL.createObjectURL(blob);
    } catch {
        return null;
    }
}

export default function ProjectCard({ project, onOpen, onOpenData, onOpenSettings, onDuplicate, onDelete, onCopyPrompt, template }: ProjectCardProps) {
    const { t } = useTranslation();
    const gradientIndex = project.id.charCodeAt(0) % GRADIENT_PALETTES.length;
    const gradient = GRADIENT_PALETTES[gradientIndex];

    // screenshotUrl — Puppeteer JPEG blob URL (preferred when available)
    const [screenshotUrl, setScreenshotUrl] = useState<string | null>(null);
    // legacyHtml — full-HTML localStorage-based thumbnail (fallback)
    const [legacyHtml, setLegacyHtml] = useState<string | null>(null);
    const [promptExcerpt, setPromptExcerpt] = useState<string | null>(null);
    const [snapCount, setSnapCount] = useState(0);
    const iframeRef = useRef<HTMLIFrameElement>(null);
    const blobUrlRef = useRef<string | null>(null);

    useEffect(() => {
        setLegacyHtml(getThumbnail(project.id));
        setPromptExcerpt(getPromptExcerpt(project.id));
        setSnapCount(getSnapCount(project.id));
    }, [project.id]);

    // Featured image chosen by the owner (PROGETTO → Info) wins over the screenshot.
    const [coverUrl, setCoverUrl] = useState<string | null>(null);
    useEffect(() => {
        setCoverUrl(null);
        if (!project.coverAssetId) return;
        let cancelled = false;
        downloadProjectAssetDataUrl("", project.id, project.coverAssetId)
            .then((url) => { if (!cancelled) setCoverUrl(url); })
            .catch(() => { /* asset gone or not ready: the screenshot stays */ });
        return () => { cancelled = true; };
    }, [project.id, project.coverAssetId]);

    // Fetch Puppeteer screenshot when the project has one ready
    useEffect(() => {
        if (!project.activeThumbnailSnapshotId) return;
        let cancelled = false;

        fetchThumbnailBlobUrl(project.id, project.activeThumbnailSnapshotId).then((url) => {
            if (cancelled || !url) return;
            // Revoke previous blob URL to avoid memory leaks
            if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current);
            blobUrlRef.current = url;
            setScreenshotUrl(url);
        });

        return () => {
            cancelled = true;
        };
    }, [project.id, project.activeThumbnailSnapshotId]);

    // Revoke blob URL on unmount
    useEffect(() => {
        return () => {
            if (blobUrlRef.current) {
                URL.revokeObjectURL(blobUrlRef.current);
                blobUrlRef.current = null;
            }
        };
    }, []);

    return (
        <div data-project-id={project.id} className="group relative bg-card rounded-2xl border border-border overflow-hidden hover:shadow-xl hover:border-primary/40 transition-all duration-200 flex flex-col data-[returned=true]:ring-2 data-[returned=true]:ring-primary data-[returned=true]:ring-offset-2 data-[returned=true]:ring-offset-background">
            {/* Thumbnail — full-width top section */}
            <button
                className="relative overflow-hidden flex-shrink-0 cursor-pointer focus:outline-none w-full p-0 rounded-none bg-transparent hover:bg-transparent"
                style={{ height: "220px" }}
                onClick={() => onOpen(project)}
                aria-label={`Apri ${project.name}`}
            >
                {coverUrl || screenshotUrl ? (
                    /* Featured image, else the Puppeteer JPEG screenshot — anchored to top */
                    <img
                        src={coverUrl ?? screenshotUrl ?? undefined}
                        alt={`Anteprima ${project.name}`}
                        aria-hidden="true"
                        style={{
                            width: "100%",
                            height: "100%",
                            objectFit: "cover",
                            objectPosition: "top center",
                            display: "block",
                            pointerEvents: "none",
                            userSelect: "none",
                        }}
                    />
                ) : legacyHtml ? (
                    /* Fallback: render actual snapshot HTML at reduced scale */
                    <div className="absolute inset-0 overflow-hidden">
                        <iframe
                            ref={iframeRef}
                            srcDoc={legacyHtml}
                            title={`Anteprima ${project.name}`}
                            sandbox="allow-scripts"
                            scrolling="no"
                            aria-hidden="true"
                            style={{
                                width: "960px",
                                height: "640px",
                                border: "none",
                                transform: "scale(0.37)",
                                transformOrigin: "top left",
                                pointerEvents: "none",
                                userSelect: "none",
                            }}
                        />
                    </div>
                ) : (
                    /* Gradient fallback with initial letter */
                    <div className={`absolute inset-0 bg-gradient-to-br ${gradient} flex items-center justify-center`}>
                        <span className="text-white/40 text-8xl font-bold select-none">
                            {project.name.charAt(0).toUpperCase()}
                        </span>
                    </div>
                )}
                {/* Hover overlay with CTA */}
                <div className="absolute inset-0 bg-black/0 group-hover:bg-black/25 transition-colors duration-200 flex items-center justify-center">
                    <span className="opacity-0 group-hover:opacity-100 transition-opacity duration-200 text-white text-sm font-semibold bg-black/60 px-4 py-2 rounded-lg pointer-events-none">
                        {t("card.openWorkspaceHover")}
                    </span>
                </div>
            </button>

            {/* Info strip */}
            <div className="flex flex-col flex-1 p-4 gap-1.5">
                {/* Title row */}
                <div className="flex items-start justify-between gap-2">
                    <button
                        className="flex-1 min-w-0 text-left font-semibold text-foreground text-sm leading-snug truncate hover:text-primary transition-colors"
                        onClick={() => onOpen(project)}
                    >
                        {project.name}
                    </button>

                    {/* Context menu */}
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <button
                                className="flex-shrink-0 p-1 rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors"
                                aria-label={t("card.options")}
                            >
                                <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                                    <path d="M10 6a2 2 0 110-4 2 2 0 010 4zm0 6a2 2 0 110-4 2 2 0 010 4zm0 6a2 2 0 110-4 2 2 0 010 4z" />
                                </svg>
                            </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-44">
                            <DropdownMenuItem onClick={() => onOpen(project)} className="gap-2 cursor-pointer">
                                <svg className="w-4 h-4 text-muted-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                                </svg>
                                {t("card.menu.open")}
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => onDuplicate(project)} className="gap-2 cursor-pointer">
                                <svg className="w-4 h-4 text-muted-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                                </svg>
                                {t("card.menu.duplicate")}
                            </DropdownMenuItem>
                            {onOpenSettings && (
                                <DropdownMenuItem onClick={() => onOpenSettings(project)} className="gap-2 cursor-pointer">
                                    <Settings className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
                                    {t("card.menu.settings")}
                                </DropdownMenuItem>
                            )}
                            {onOpenData && (
                                <DropdownMenuItem onClick={() => onOpenData(project)} className="gap-2 cursor-pointer">
                                    <svg className="w-4 h-4 text-muted-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M4 19h16M4 15h10M4 11h16M4 7h7" />
                                    </svg>
                                    {t("card.menu.openData")}
                                </DropdownMenuItem>
                            )}
                            {onCopyPrompt && (
                                <>
                                    {/* Two entries, not one: the user's own words and the brief they
                                        became are different things, and the single entry that used to be
                                        here copied neither — it copied the prompt template, which is the
                                        same text for every project. Availability is decided by the server
                                        when the item is clicked; a project that never went through Vibe
                                        has no user prompt, and that is reported rather than guessed. */}
                                    <DropdownMenuItem onClick={() => onCopyPrompt(project, "userPrompt")} className="gap-2 cursor-pointer">
                                    <svg className="w-4 h-4 text-muted-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M8 5H6a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2v-1M8 5a2 2 0 002 2h2a2 2 0 002-2M8 5a2 2 0 012-2h2a2 2 0 012 2" />
                                    </svg>
                                    {t("card.menu.copyPrompt")}
                                </DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => onCopyPrompt(project, "brief")} className="gap-2 cursor-pointer">
                                    <svg className="w-4 h-4 text-muted-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M8 5H6a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2v-1M8 5a2 2 0 002 2h2a2 2 0 002-2M8 5a2 2 0 012-2h2a2 2 0 012 2" />
                                    </svg>
                                    {t("card.menu.copyBrief")}
                                </DropdownMenuItem>
                                </>
                            )}
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                                onClick={() => onDelete(project)}
                                className="gap-2 cursor-pointer text-destructive focus:text-destructive focus:bg-destructive/10"
                            >
                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                </svg>
                                {t("card.menu.delete")}
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>

                {/* Meta row: date + version count */}
                <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs text-muted-foreground">{relativeTime(project.createdAt, t)}</span>
                    {snapCount > 0 && (
                        <Badge variant="secondary" className="text-xs px-1.5 py-0.5 h-auto">
                            {t("card.version", { count: snapCount })}
                        </Badge>
                    )}
                    {template ? (
                        <Badge
                            variant="outline"
                            className="h-auto px-1.5 py-0.5 text-xs border-primary/40 text-primary"
                            title={template.category ? `${template.category} · ${template.label}` : template.label}
                        >
                            {template.category ? <span className="text-muted-foreground mr-1">{template.category} ·</span> : null}{template.label}
                        </Badge>
                    ) : null}
                    <ArtifactBadges status={project.artifactStatus} />
                </div>

                {/* Prompt excerpt */}
                {promptExcerpt && (
                    <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                        {promptExcerpt}
                    </p>
                )}

                {/* Cost + publish row, with the project settings and data shortcuts */}
                {(project.totalCostEur != null || project.publishedUrl || onOpenSettings) && (
                    <div className="flex items-center gap-2 flex-wrap pt-0.5">
                        {onOpenSettings && (
                            <button
                                type="button"
                                onClick={() => onOpenSettings(project)}
                                className="inline-flex items-center justify-center h-6 w-6 p-0 rounded bg-transparent text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                aria-label={t("card.settings", { name: project.name })}
                                title={t("card.menu.settings")}
                            >
                                <Settings className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                        )}
                        {onOpenData && (project.dataRecords ?? 0) > 0 && (
                            <button
                                type="button"
                                onClick={() => onOpenData(project)}
                                className="inline-flex items-center gap-1 h-6 rounded px-1.5 py-0 text-xs font-medium text-foreground bg-secondary/60 hover:bg-secondary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                aria-label={t("card.data", { count: project.dataRecords ?? 0, name: project.name })}
                                title={t("card.data", { count: project.dataRecords ?? 0, name: project.name })}
                            >
                                <Database className="w-3.5 h-3.5" aria-hidden="true" />
                                <span className="tabular-nums">{project.dataRecords}</span>
                            </button>
                        )}
                        {project.totalCostEur != null && project.totalCostEur > 0 && (
                            <CostBadge
                                amount={project.totalCostEur}
                                projectId={project.id}
                                scope="project"
                                label="Costo LLM"
                            />
                        )}
                        {project.publishedUrl && (
                            <a
                                href={ownerSiteLink(project.publishedUrl)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-xs text-primary hover:text-primary/80 bg-primary/10 rounded px-1.5 py-0.5 transition-colors"
                                onClick={(e) => e.stopPropagation()}
                                title="Sito pubblicato — apri in nuova scheda"
                            >
                                <svg className="w-3 h-3 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                                </svg>
                                Pubblicato
                            </a>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}
