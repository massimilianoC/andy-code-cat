"use client";

import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Database, ExternalLink } from "lucide-react";
import type { ProjectDataSummaryDto } from "@andy-code-cat/contracts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { getProject, renameProject, type Project } from "@/lib/api/projects";
import { getProjectDataSummary } from "@/lib/api/projectData";
import { resolvePublicSiteAddress } from "@/app/workspace/features/header/publishUrl";
import type { HubLocation } from "./projectHubNav";
import { DataNotificationSettings } from "./DataNotificationSettings";
import { HubCover } from "./HubCover";

export interface HubProjectFacts {
    presetLabel?: string;
    presetRecommendedModelLabel?: string;
    publishedUrl?: string | null;
    totalCostEur?: number;
    /** A snapshot whose thumbnail is the automatic featured image. */
    thumbnailSnapshotId?: string;
}

interface HubInfoTabProps {
    projectId: string;
    token: string;
    active: boolean;
    projectName?: string;
    onRename?: (name: string) => void;
    facts: HubProjectFacts;
    onNavigate: (location: HubLocation) => void;
    /** The library refreshes its card image when the featured image changes. */
    onCoverChanged?: (coverAssetId: string | undefined) => void;
}

const SUBTAB_OF_CAPABILITY: Record<string, string> = {
    forms: "moduli",
    leaderboard: "arcade",
    arcade_saves: "arcade",
    records: "record",
};

function formatEur(value: number): string {
    if (value <= 0) return "€0.00";
    return value < 1 ? `€${value.toFixed(3)}` : `€${value.toFixed(2)}`;
}

/** INFO tab of the Project Hub: name, preset, addresses, featured image and a data overview. */
export function HubInfoTab({ projectId, token, active, projectName, onRename, facts, onNavigate, onCoverChanged }: HubInfoTabProps) {
    const { t, i18n } = useTranslation();
    const [project, setProject] = useState<Project | null>(null);
    const [name, setName] = useState(projectName ?? "");
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState<string | null>(null);
    const [summary, setSummary] = useState<ProjectDataSummaryDto | null>(null);

    useEffect(() => { if (projectName) setName(projectName); }, [projectName]);

    useEffect(() => {
        if (!active || !token) return;
        let live = true;
        getProject(token, projectId)
            .then(({ project: loaded }) => {
                if (!live) return;
                setProject(loaded);
                setName((current) => current || loaded.name);
            })
            .catch(() => {});
        getProjectDataSummary(token, projectId)
            .then((next) => { if (live) setSummary(next); })
            .catch(() => {});
        return () => { live = false; };
    }, [active, token, projectId]);

    const currentName = project?.name ?? projectName ?? "";
    const canSave = name.trim().length >= 3 && name.trim() !== currentName;

    const saveName = async () => {
        setSaving(true);
        setMessage(null);
        try {
            const { project: updated } = await renameProject(token, projectId, name.trim());
            setProject(updated);
            onRename?.(updated.name);
            setMessage(t("hub.saved"));
        } catch {
            setMessage(t("hub.saveError"));
        } finally {
            setSaving(false);
        }
    };

    const publicHref = facts.publishedUrl ? resolvePublicSiteAddress(facts.publishedUrl) : null;
    const capabilities = summary?.capabilities ?? [];
    const totalRecords = capabilities.reduce((sum, c) => sum + c.records, 0);

    return (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
            <div className="space-y-6">
                <section className="space-y-3" aria-labelledby="hub-info-identity">
                    <h3 id="hub-info-identity" className="text-sm font-semibold text-foreground">{t("hub.info.identity")}</h3>
                    <div className="space-y-1.5">
                        <Label htmlFor="hub-project-name">{t("config.projectName")}</Label>
                        <div className="flex gap-2">
                            <Input id="hub-project-name" value={name} onChange={(e) => { setName(e.target.value); setMessage(null); }} placeholder={t("config.projectNamePlaceholder")} />
                            <Button onClick={() => void saveName()} disabled={!canSave || saving}>{saving ? t("config.saving") : t("config.save")}</Button>
                        </div>
                        <p role="status" className="text-xs text-muted-foreground min-h-[1rem]">{message}</p>
                    </div>
                    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                        {facts.presetLabel ? (<><dt className="text-muted-foreground">{t("hub.info.preset")}</dt><dd><Badge variant="outline">{facts.presetLabel}</Badge></dd></>) : null}
                        {facts.presetRecommendedModelLabel ? (<><dt className="text-muted-foreground">{t("hub.info.model")}</dt><dd className="text-foreground">{facts.presetRecommendedModelLabel}</dd></>) : null}
                        {project?.createdAt ? (<><dt className="text-muted-foreground">{t("hub.info.created")}</dt><dd className="text-foreground">{new Date(project.createdAt).toLocaleDateString(i18n.language || undefined)}</dd></>) : null}
                        {facts.totalCostEur != null ? (<><dt className="text-muted-foreground">{t("hub.info.cost")}</dt><dd className="text-foreground tabular-nums">{formatEur(facts.totalCostEur)}</dd></>) : null}
                        <dt className="text-muted-foreground">{t("hub.info.address")}</dt>
                        <dd className="text-foreground break-all">
                            {publicHref ? (
                                <a href={publicHref} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                                    {facts.publishedUrl}<ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                                </a>
                            ) : t("hub.info.notPublished")}
                        </dd>
                    </dl>
                </section>

                <DataNotificationSettings projectId={projectId} token={token} active={active} />

                <section className="space-y-3" aria-labelledby="hub-info-data">
                    <h3 id="hub-info-data" className="text-sm font-semibold text-foreground flex items-center gap-2">
                        <Database className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
                        {t("hub.info.data", { count: totalRecords })}
                    </h3>
                    {capabilities.length === 0 ? (
                        <p className="text-sm text-muted-foreground">{t("projectData.empty")}</p>
                    ) : (
                        <ul className="grid gap-2 sm:grid-cols-2 list-none p-0 m-0">
                            {capabilities.map((capability) => (
                                <li key={capability.id}>
                                    <button
                                        type="button"
                                        onClick={() => onNavigate({ tab: "dati", sub: SUBTAB_OF_CAPABILITY[capability.id] })}
                                        className="w-full block rounded-md border border-border bg-card px-3 py-2 text-left font-normal text-foreground hover:bg-secondary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    >
                                        <span className="flex items-center justify-between gap-2">
                                            <span className="text-sm text-foreground">{capability.label}</span>
                                            <Badge variant={capability.records > 0 ? "accent" : "outline"}>{capability.records}</Badge>
                                        </span>
                                        <span className="block text-xs text-muted-foreground mt-0.5">
                                            {capability.lastWriteAt
                                                ? t("projectData.lastWrite", { date: new Date(capability.lastWriteAt).toLocaleString(i18n.language || undefined) })
                                                : t("projectData.noWrites")}
                                        </span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>
            </div>

            <aside>
                <HubCover
                    projectId={projectId}
                    token={token}
                    active={active}
                    projectName={currentName}
                    coverAssetId={project?.coverAssetId}
                    thumbnailSnapshotId={facts.thumbnailSnapshotId}
                    onChanged={(coverAssetId) => {
                        setProject((current) => (current ? { ...current, coverAssetId } : current));
                        onCoverChanged?.(coverAssetId);
                    }}
                />
            </aside>
        </div>
    );
}
