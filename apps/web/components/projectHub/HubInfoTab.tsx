"use client";

import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Database, ExternalLink, PenLine } from "lucide-react";
import type { ProjectDataSummaryDto } from "@andy-code-cat/contracts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getProject, renameProject, type Project } from "@/lib/api/projects";
import { getProjectDataSummary } from "@/lib/api/projectData";
import { resolvePublicSiteAddress } from "@/app/workspace/features/header/publishUrl";
import type { HubLocation } from "./projectHubNav";
import { DataNotificationSettings } from "./DataNotificationSettings";
import { HubCover } from "./HubCover";
import { HubCard, HubStat } from "./HubCard";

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
    const lastWrite = capabilities.map((c) => c.lastWriteAt).filter((d): d is string => Boolean(d)).sort().pop();
    const dateTime = (iso: string) => new Date(iso).toLocaleString(i18n.language || undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

    return (
        <div className="space-y-5">
            {/* Key figures first: what the owner looks for when opening a project. */}
            <dl className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <HubStat
                    label={t("hub.info.status")}
                    value={publicHref ? t("hub.info.published") : t("hub.info.notPublished")}
                    tone={publicHref ? "good" : "muted"}
                    hint={publicHref ? (
                        <a href={publicHref} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                            {t("hub.info.openSite")}<ExternalLink className="w-3 h-3" aria-hidden="true" />
                        </a>
                    ) : t("hub.info.publishHint")}
                />
                <HubStat label={t("hub.info.dataStat")} value={totalRecords.toLocaleString(i18n.language || undefined)} hint={lastWrite ? t("hub.info.lastData", { date: dateTime(lastWrite) }) : t("projectData.noWrites")} />
                <HubStat label={t("hub.info.cost")} value={facts.totalCostEur != null ? formatEur(facts.totalCostEur) : "—"} hint={t("hub.info.costHint")} />
                <HubStat label={t("hub.info.created")} value={project?.createdAt ? new Date(project.createdAt).toLocaleDateString(i18n.language || undefined, { day: "numeric", month: "short", year: "numeric" }) : "—"} hint={facts.presetLabel ?? project?.presetId} />
            </dl>

            <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_21rem]">
                <div className="space-y-5 min-w-0">
                    <HubCard id="hub-info-identity" title={t("hub.info.identity")} icon={<PenLine className="w-4 h-4" />}>
                        <div className="space-y-1.5">
                            <Label htmlFor="hub-project-name" className="text-xs text-muted-foreground">{t("config.projectName")}</Label>
                            <div className="flex gap-2">
                                <Input id="hub-project-name" value={name} onChange={(e) => { setName(e.target.value); setMessage(null); }} placeholder={t("config.projectNamePlaceholder")} className="text-base" />
                                <Button onClick={() => void saveName()} disabled={!canSave || saving}>{saving ? t("config.saving") : t("config.save")}</Button>
                            </div>
                            <p role="status" className="text-xs text-muted-foreground min-h-[1rem]">{message}</p>
                        </div>
                        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                            <div className={facts.presetRecommendedModelLabel ? "rounded-lg bg-muted/40 px-3 py-2" : "rounded-lg bg-muted/40 px-3 py-2 sm:col-span-2"}>
                                <dt className="text-xs text-muted-foreground">{t("hub.info.preset")}</dt>
                                <dd className="text-foreground font-medium truncate">{facts.presetLabel ?? project?.presetId ?? t("hub.info.noPreset")}</dd>
                            </div>
                            {facts.presetRecommendedModelLabel ? (
                                <div className="rounded-lg bg-muted/40 px-3 py-2">
                                    <dt className="text-xs text-muted-foreground">{t("hub.info.model")}</dt>
                                    <dd className="text-foreground font-medium truncate" title={facts.presetRecommendedModelLabel}>{facts.presetRecommendedModelLabel}</dd>
                                </div>
                            ) : null}
                            <div className="rounded-lg bg-muted/40 px-3 py-2 sm:col-span-2">
                                <dt className="text-xs text-muted-foreground">{t("hub.info.address")}</dt>
                                <dd className="text-foreground break-all">
                                    {publicHref ? (
                                        <a href={publicHref} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                                            {facts.publishedUrl}<ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                                        </a>
                                    ) : <span className="text-muted-foreground">{t("hub.info.notPublished")}</span>}
                                </dd>
                            </div>
                        </dl>
                    </HubCard>

                    <HubCard
                        id="hub-info-data"
                        title={t("hub.info.dataTitle")}
                        description={t("hub.info.dataHint")}
                        icon={<Database className="w-4 h-4" />}
                        actions={<Button variant="outline" size="sm" onClick={() => onNavigate({ tab: "dati" })}>{t("hub.info.openData")}</Button>}
                    >
                        {capabilities.length === 0 ? (
                            <p className="text-sm text-muted-foreground">{t("projectData.empty")}</p>
                        ) : (
                            <ul className="grid gap-2 sm:grid-cols-2 list-none p-0 m-0">
                                {capabilities.map((capability) => (
                                    <li key={capability.id}>
                                        <button
                                            type="button"
                                            onClick={() => onNavigate({ tab: "dati", sub: SUBTAB_OF_CAPABILITY[capability.id] })}
                                            className="w-full block rounded-lg border border-border bg-muted/30 px-3 py-2.5 text-left font-normal text-foreground hover:border-primary/50 hover:bg-primary/5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                        >
                                            <span className="flex items-center justify-between gap-2">
                                                <span className="text-sm font-medium text-foreground">{t(`hub.capability.${capability.id}`, { defaultValue: capability.label })}</span>
                                                <span className={capability.records > 0 ? "text-base font-semibold tabular-nums text-foreground" : "text-base tabular-nums text-muted-foreground"}>{capability.records}</span>
                                            </span>
                                            <span className="block text-xs text-muted-foreground mt-0.5">
                                                {capability.lastWriteAt
                                                    ? t("hub.info.lastData", { date: dateTime(capability.lastWriteAt) })
                                                    : t("projectData.noWrites")}
                                            </span>
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </HubCard>

                    <HubCard id="hub-info-notify">
                        <DataNotificationSettings projectId={projectId} token={token} active={active} />
                    </HubCard>
                </div>

                <aside>
                    <HubCard>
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
                    </HubCard>
                </aside>
            </div>
        </div>
    );
}
