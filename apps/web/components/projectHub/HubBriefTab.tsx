"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { DisclosurePanel } from "@/components/ui/disclosure-panel";
import { BrandAssetsManager } from "@/components/brand/BrandAssetsManager";
import { cn } from "@/lib/utils";
import { FileText, Palette } from "lucide-react";
import { HubCard } from "./HubCard";
import { useHubDirty } from "@/components/hub-v2/hubDirty";
import { getProjectMoodboard, getStyleTags, updateProjectMoodboard, type ProjectMoodboardDto, type StyleTagCatalog } from "@/lib/api";

type MoodboardTagField =
    | "eraTags" | "visualTags" | "paletteTags" | "typographyTags" | "layoutTags"
    | "toneTags" | "referenceTags" | "audienceTags" | "featureTags" | "sectorTags";

const TAG_CATEGORY_KEYS: { key: string; field: MoodboardTagField }[] = [
    { key: "era", field: "eraTags" },
    { key: "visual", field: "visualTags" },
    { key: "palette", field: "paletteTags" },
    { key: "typography", field: "typographyTags" },
    { key: "layout", field: "layoutTags" },
    { key: "tone", field: "toneTags" },
    { key: "audience", field: "audienceTags" },
    { key: "feature", field: "featureTags" },
    { key: "sector", field: "sectorTags" },
    { key: "reference", field: "referenceTags" },
];

const TEXTAREA =
    "w-full bg-muted/30 border border-border rounded-md px-3 py-2 text-sm text-foreground resize-y focus:outline-none focus:ring-1 focus:ring-ring placeholder:text-muted-foreground";

interface HubBriefTabProps {
    projectId: string;
    token: string;
    active: boolean;
    /** Guide questions of the active preset, shown while the brief is empty. */
    briefGuideQuestions?: string[];
}

/** BRIEF tab of the Project Hub: brief, style notes, style tags and project brand assets. */
export function HubBriefTab({ projectId, token, active, briefGuideQuestions }: HubBriefTabProps) {
    const { t } = useTranslation();
    const [moodboard, setMoodboard] = useState<Partial<ProjectMoodboardDto>>({});
    const [catalog, setCatalog] = useState<StyleTagCatalog>({});
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [dirty, setDirty] = useState(false);
    const [message, setMessage] = useState<string | null>(null);

    useEffect(() => {
        if (!active || !token) return;
        let live = true;
        setLoading(true);
        setMessage(null);
        Promise.all([getProjectMoodboard(token, projectId), getStyleTags()])
            .then(([moodRes, tagsRes]) => {
                if (!live) return;
                setMoodboard(moodRes.moodboard);
                setCatalog(tagsRes.catalog);
                setDirty(false);
            })
            .catch(() => { if (live) setMessage(t("hub.loadError")); })
            .finally(() => { if (live) setLoading(false); });
        return () => { live = false; };
    }, [active, token, projectId, t]);

    const edit = useCallback((patch: Partial<ProjectMoodboardDto>) => {
        setMoodboard((m) => ({ ...m, ...patch }));
        setDirty(true);
        setMessage(null);
    }, []);

    const toggleTag = useCallback((field: MoodboardTagField, tagId: string) => {
        setMoodboard((m) => {
            const current = (m[field] ?? []) as string[];
            const next = current.includes(tagId) ? current.filter((id) => id !== tagId) : [...current, tagId];
            return { ...m, [field]: next };
        });
        setDirty(true);
        setMessage(null);
    }, []);

    const save = async (): Promise<boolean> => {
        setSaving(true);
        try {
            await updateProjectMoodboard(token, projectId, moodboard);
            setDirty(false);
            setMessage(t("hub.saved"));
            return true;
        } catch {
            setMessage(t("hub.saveError"));
            return false;
        } finally {
            setSaving(false);
        }
    };
    // The new interface's guard (no-op in the classic hub).
    useHubDirty(dirty, save);

    if (loading) return <p className="text-sm text-muted-foreground py-8 text-center">{t("config.loading")}</p>;

    return (
        <div className="grid gap-5 lg:grid-cols-2">
            <HubCard id="hub-brief-text" title={t("hub.brief.title")} description={t("hub.brief.hint")} icon={<FileText className="w-4 h-4" />}>
            <div className="space-y-5">
                <div className="space-y-1.5">
                    <Label htmlFor="hub-brief">{t("config.brief")}</Label>
                    <textarea
                        id="hub-brief"
                        className={cn(TEXTAREA, "h-40")}
                        placeholder={t("config.briefPlaceholder")}
                        value={moodboard.projectBrief ?? ""}
                        onChange={(e) => edit({ projectBrief: e.target.value })}
                    />
                    {!moodboard.projectBrief && briefGuideQuestions && briefGuideQuestions.length > 0 ? (
                        <div className="rounded-md border border-border bg-muted/20 p-2.5 space-y-1">
                            <p className="text-[0.65rem] uppercase font-semibold text-muted-foreground tracking-wide">{t("config.briefGuide")}</p>
                            <ol className="space-y-0.5 list-decimal list-inside">
                                {briefGuideQuestions.map((q, i) => (
                                    <li key={i} className="text-xs text-muted-foreground">{q}</li>
                                ))}
                            </ol>
                        </div>
                    ) : null}
                </div>

                <div className="space-y-1.5">
                    <Label htmlFor="hub-style-notes">{t("config.styleNotes")}</Label>
                    <textarea
                        id="hub-style-notes"
                        className={cn(TEXTAREA, "h-24")}
                        placeholder={t("config.styleNotesPlaceholder")}
                        value={moodboard.styleNotes ?? ""}
                        onChange={(e) => edit({ styleNotes: e.target.value })}
                    />
                </div>

                <div className="flex items-center gap-3">
                    <input
                        type="checkbox"
                        id="hub-inherit"
                        checked={moodboard.inheritFromUser ?? true}
                        onChange={(e) => edit({ inheritFromUser: e.target.checked })}
                        className="w-4 h-4 accent-primary cursor-pointer"
                    />
                    <Label htmlFor="hub-inherit" className="cursor-pointer">{t("config.inheritUser")}</Label>
                </div>

                <div className="flex items-center gap-3">
                    <Button onClick={() => void save()} disabled={saving || !dirty}>
                        {saving ? t("config.saving") : t("config.save")}
                    </Button>
                    <p role="status" className="text-xs text-muted-foreground">{message ?? (dirty ? t("hub.unsaved") : null)}</p>
                </div>

                <Separator />

                <DisclosurePanel title="Brand Identity" subtitle={t("hub.brief.brandSubtitle")}>
                    <BrandAssetsManager scope="project" projectId={projectId} token={token} allowFileUpload={false} />
                </DisclosurePanel>
            </div>
            </HubCard>

            <HubCard id="hub-brief-tags" title={t("hub.brief.tagsTitle")} description={t("hub.brief.tagsHint")} icon={<Palette className="w-4 h-4" />}>
            <div className="space-y-4">
                {TAG_CATEGORY_KEYS.every(({ key }) => (catalog[key] ?? []).length === 0) ? (
                    <p className="text-sm text-muted-foreground">{t("hub.brief.noTags")}</p>
                ) : null}
                {TAG_CATEGORY_KEYS.map(({ key, field }) => {
                    const catTags = catalog[key] ?? [];
                    if (catTags.length === 0) return null;
                    const selected = (moodboard[field] ?? []) as string[];
                    return (
                        <fieldset key={key} className="space-y-2">
                            <legend className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t(`config.tagCategories.${key}`)}</legend>
                            <div className="flex flex-wrap gap-1.5">
                                {catTags.map((tag) => {
                                    const on = selected.includes(tag.id);
                                    return (
                                        <button key={tag.id} type="button" aria-pressed={on} onClick={() => toggleTag(field, tag.id)} className="p-0 bg-transparent hover:bg-transparent rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                                            <Badge
                                                variant={on ? "default" : "outline"}
                                                className={cn(
                                                    "cursor-pointer select-none transition-colors text-xs",
                                                    on ? "bg-primary text-primary-foreground hover:bg-primary/80" : "text-muted-foreground hover:text-foreground",
                                                )}
                                            >
                                                {tag.emoji ? <span className="mr-1" aria-hidden="true">{tag.emoji}</span> : null}
                                                {tag.label}
                                            </Badge>
                                        </button>
                                    );
                                })}
                            </div>
                        </fieldset>
                    );
                })}
            </div>
            </HubCard>
        </div>
    );
}
