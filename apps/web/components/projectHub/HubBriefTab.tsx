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
import { FileText, Palette, UserRound } from "lucide-react";
import { HubCard } from "./HubCard";
import { useHubDirty } from "@/components/hub-v2/hubDirty";
import {
    getProjectMoodboard, getStyleTags, getUserStyleProfile, updateProjectMoodboard, updateUserStyleProfile,
    type ProjectMoodboardDto, type StyleTagCatalog, type StyleTagDef, type UserStyleProfileDto,
} from "@/lib/api";

/** A tag category of the style-tag catalog and the field of the stored card it fills. */
interface TagCategory { key: string; field: string }

/** A project's style: the moodboard's ten tag categories. */
export const PROJECT_TAG_CATEGORIES: readonly TagCategory[] = [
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

/**
 * The account's card (Account Hub → Brief e stile, ACCOUNT_HUB_AND_PROJECT_TREE.md AH1): the same
 * ten categories the onboarding questionnaire edits (`UserStyleProfile`), at most five tags each.
 */
export const ACCOUNT_TAG_CATEGORIES: readonly TagCategory[] = [
    { key: "identity", field: "identityTags" },
    { key: "sector", field: "sectorTags" },
    { key: "audience", field: "audienceTags" },
    { key: "visual", field: "visualTags" },
    { key: "palette", field: "paletteTags" },
    { key: "typography", field: "typographyTags" },
    { key: "layout", field: "layoutTags" },
    { key: "tone", field: "toneTags" },
    { key: "reference", field: "referenceTags" },
    { key: "feature", field: "featureTags" },
];

/**
 * At most five tags per category, on the account's card (the profile's contract) and on a project's
 * moodboard (`UpdateProjectMoodboard`'s MAX_TAGS_PER_CATEGORY): a sixth would fail the whole save.
 */
export const ACCOUNT_TAGS_PER_CATEGORY = 5;

/**
 * The catalog of `GET /v1/style-tags` is keyed `TC-<CATEGORY>` ("TC-VISUAL"): a category is read by
 * that key (and by its plain one, for a catalog keyed otherwise).
 */
export function catalogTags(catalog: StyleTagCatalog, key: string): StyleTagDef[] {
    return catalog[`TC-${key.toUpperCase()}`] ?? catalog[key] ?? [];
}

/**
 * The tags a Brief tab offers. The account's card reads the catalog by its real keys. A project's Hub
 * keeps reading it by the plain key, as it always has (so it offers none in production): offering
 * project tags would widen what reaches generation and image prompts, an owner decision (B3 review).
 */
export function hubCatalogTags(catalog: StyleTagCatalog, key: string, account: boolean): StyleTagDef[] {
    return account ? catalogTags(catalog, key) : (catalog[key] ?? []);
}

const TEXTAREA =
    "w-full bg-muted/30 border border-border rounded-md px-3 py-2 text-sm text-foreground resize-y focus:outline-none focus:ring-1 focus:ring-ring placeholder:text-muted-foreground";

type HubBriefTabProps = {
    token: string;
    active: boolean;
    /** Guide questions of the active preset, shown while the brief is empty. */
    briefGuideQuestions?: string[];
} & (
    | { scope?: "project"; projectId: string }
    /** The account's card instead of a project's brief (the Account Hub). */
    | { scope: "account"; projectId?: undefined }
);

type CardValues = Partial<ProjectMoodboardDto> & Partial<UserStyleProfileDto> & Record<string, unknown>;

function accountTags(profile: UserStyleProfileDto): CardValues {
    const values: CardValues = {};
    for (const { field } of ACCOUNT_TAG_CATEGORIES) values[field] = (profile as unknown as Record<string, string[] | undefined>)[field] ?? [];
    return values;
}

/**
 * BRIEF tab of the Project Hub: brief, style notes, style tags and project brand assets. With
 * `scope="account"` it is the Account Hub's Brief e stile: the account's card, the tags of the
 * style profile, saved where the onboarding questionnaire saves them (which keeps working).
 */
export function HubBriefTab(props: HubBriefTabProps) {
    const { token, active, briefGuideQuestions } = props;
    const account = props.scope === "account";
    const projectId = props.projectId;
    const categories = account ? ACCOUNT_TAG_CATEGORIES : PROJECT_TAG_CATEGORIES;
    const { t } = useTranslation();
    const [moodboard, setMoodboard] = useState<CardValues>({});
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
        const card: Promise<CardValues> = account
            ? getUserStyleProfile(token).then(({ profile }) => accountTags(profile))
            : getProjectMoodboard(token, projectId!).then(({ moodboard: value }) => value as CardValues);
        Promise.all([card, getStyleTags()])
            .then(([values, tagsRes]) => {
                if (!live) return;
                setMoodboard(values);
                setCatalog(tagsRes.catalog);
                setDirty(false);
            })
            .catch(() => { if (live) setMessage(t("hub.loadError")); })
            .finally(() => { if (live) setLoading(false); });
        return () => { live = false; };
    }, [active, token, projectId, account, t]);

    const edit = useCallback((patch: CardValues) => {
        setMoodboard((m) => ({ ...m, ...patch }));
        setDirty(true);
        setMessage(null);
    }, []);

    const toggleTag = useCallback((field: string, tagId: string) => {
        setMoodboard((m) => {
            const current = (m[field] ?? []) as string[];
            if (!current.includes(tagId) && current.length >= ACCOUNT_TAGS_PER_CATEGORY) return m;
            const next = current.includes(tagId) ? current.filter((id) => id !== tagId) : [...current, tagId];
            return { ...m, [field]: next };
        });
        setDirty(true);
        setMessage(null);
    }, []);

    const save = async (): Promise<boolean> => {
        setSaving(true);
        try {
            if (account) {
                const tags: Record<string, string[]> = {};
                for (const { field } of ACCOUNT_TAG_CATEGORIES) tags[field] = (moodboard[field] ?? []) as string[];
                await updateUserStyleProfile(token, tags);
            } else {
                await updateProjectMoodboard(token, projectId!, moodboard);
            }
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

    const saveRow = (
        <div className="flex items-center gap-3">
            <Button onClick={() => void save()} disabled={saving || !dirty}>
                {saving ? t("config.saving") : t("config.save")}
            </Button>
            <p role="status" className="text-xs text-muted-foreground">{message ?? (dirty ? t("hub.unsaved") : null)}</p>
        </div>
    );

    return (
        <div className="grid gap-5 lg:grid-cols-2">
            {account ? (
            <HubCard id="hub-brief-text" title={t("accountHub.brief.title")} description={t("accountHub.brief.lead")} icon={<UserRound className="w-4 h-4" />}>
            <div className="space-y-4">
                <p className="m-0 text-label text-muted-strong">{t("accountHub.brief.questionnaire")}</p>
                <Button asChild variant="outline" size="sm">
                    <a href="/onboarding?edit=1">{t("accountHub.brief.openQuestionnaire")}</a>
                </Button>
                {saveRow}
            </div>
            </HubCard>
            ) : (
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

                {saveRow}

                <Separator />

                <DisclosurePanel title="Brand Identity" subtitle={t("hub.brief.brandSubtitle")}>
                    <BrandAssetsManager scope="project" projectId={projectId!} token={token} allowFileUpload={false} />
                </DisclosurePanel>
            </div>
            </HubCard>
            )}

            <HubCard id="hub-brief-tags" title={t("hub.brief.tagsTitle")} description={t(account ? "accountHub.brief.tagsHint" : "hub.brief.tagsHint")} icon={<Palette className="w-4 h-4" />}>
            <div className="space-y-4">
                {categories.every(({ key }) => hubCatalogTags(catalog, key, account).length === 0) ? (
                    <p className="text-sm text-muted-foreground">{t("hub.brief.noTags")}</p>
                ) : null}
                {categories.map(({ key, field }) => {
                    const catTags = hubCatalogTags(catalog, key, account);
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
