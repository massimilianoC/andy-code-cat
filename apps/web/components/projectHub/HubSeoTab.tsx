"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Images, RefreshCw, RotateCcw } from "lucide-react";
import { PROJECT_SEO_LIMITS, type SiteSeoViewDto, type UpdateProjectSeoInput } from "@andy-code-cat/contracts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { HubSettingRow, HubSettingsGroup, HubSettingsRows, HubSwitch, HubTextSetting } from "@/components/hub-v2/HubControls";
import { downloadProjectAssetDataUrl } from "@/lib/api";
import { getProjectSeo, rerenderProjectSeo, setProjectSeo } from "@/lib/api/seo";
import { fetchThumbnailBlobUrl } from "@/components/ProjectCard";
import { MediaPickerDialog } from "./MediaPickerDialog";

interface HubSeoTabProps {
    projectId: string;
    token: string;
    active: boolean;
}

/** The address as a search result shows it: host and path, without the scheme. */
export function seoDisplayUrl(url: string | null): string {
    if (!url) return "";
    return url.replace(/^https?:\/\//, "").replace(/\/$/, "");
}

/**
 * SEO of the published site (SEO_PUBLISHED_SITES.md, PROJECT_HUB_SPEC.md §3 SEO): every tag the live
 * site carries, a Google and a social preview, the owner's overrides, the "indexable" switch and
 * "update published metadata". Built from the Hub's settings controls (HubControls).
 */
export function HubSeoTab({ projectId, token, active }: HubSeoTabProps) {
    const { t } = useTranslation();
    const [view, setView] = useState<SiteSeoViewDto | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [message, setMessage] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [picker, setPicker] = useState(false);
    const [imageUrl, setImageUrl] = useState<string | null>(null);

    const load = useCallback(async () => {
        try {
            setView(await getProjectSeo(token, projectId));
            setError(null);
        } catch (err) {
            setError(err instanceof Error ? err.message : t("hub.loadError"));
        }
    }, [token, projectId, t]);

    useEffect(() => { if (active && token) void load(); }, [active, token, load]);

    // The og:image preview: the chosen asset, or the version's screenshot.
    const image = view?.computed.image ?? null;
    useEffect(() => {
        if (!active || !image) { setImageUrl(null); return; }
        let live = true;
        let blob: string | null = null;
        const run = async () => {
            if (image.assetId) {
                const url = await downloadProjectAssetDataUrl(token, projectId, image.assetId).catch(() => null);
                if (live) setImageUrl(url);
            } else if (image.snapshotId) {
                blob = await fetchThumbnailBlobUrl(projectId, image.snapshotId);
                if (live) setImageUrl(blob);
            }
        };
        void run();
        return () => {
            live = false;
            if (blob) URL.revokeObjectURL(blob);
        };
    }, [active, token, projectId, image?.assetId, image?.snapshotId]); // eslint-disable-line react-hooks/exhaustive-deps

    const save = async (input: UpdateProjectSeoInput): Promise<boolean> => {
        setBusy(true);
        setMessage(null);
        try {
            const next = await setProjectSeo(token, projectId, input);
            setView(next);
            setMessage(next.metadataRendered === false ? t("hub.seo.renderFailed") : next.metadataRendered ? t("hub.seo.savedLive") : t("hub.saved"));
            return true;
        } catch (err) {
            setMessage(err instanceof Error ? err.message : t("hub.saveError"));
            return false;
        } finally {
            setBusy(false);
        }
    };

    const rerender = async () => {
        setBusy(true);
        setMessage(null);
        try {
            setView(await rerenderProjectSeo(token, projectId));
            setMessage(t("hub.seo.rendered"));
        } catch (err) {
            setMessage(err instanceof Error ? err.message : t("hub.saveError"));
        } finally {
            setBusy(false);
        }
    };

    if (error) return <p className="py-8 text-center text-sm text-destructive">{error}</p>;
    if (!view) return <p className="py-8 text-center text-sm text-muted-foreground">{t("config.loading")}</p>;

    const { computed, overrides, site } = view;
    const shownUrl = computed.canonical ?? site.publicUrl;
    const source = (key: string) => t(`hub.seo.source.${key}`);

    return (
        <div className="flex max-w-3xl flex-col gap-2">
            {message ? <p className="m-0 text-label text-muted-strong" role="status">{message}</p> : null}

            <HubSettingsGroup title={t("hub.seo.preview.title")} hint={site.published ? undefined : t("hub.seo.preview.unpublished")}>
                <div className="grid gap-3 md:grid-cols-2">
                    <div className="flex flex-col gap-1 rounded-lg border border-solid border-border-strong bg-card p-4" aria-label={t("hub.seo.preview.google")}>
                        <span className="text-caption text-faint">{t("hub.seo.preview.google")}</span>
                        <span className="truncate text-label text-muted-strong">{seoDisplayUrl(shownUrl) || t("hub.seo.preview.noAddress")}</span>
                        <span className="text-title-sm font-semibold text-primary">{computed.title}</span>
                        <span className="line-clamp-2 text-label text-muted-strong">{computed.description || t("hub.seo.preview.noDescription")}</span>
                    </div>
                    <div className="flex flex-col overflow-hidden rounded-lg border border-solid border-border-strong bg-card" aria-label={t("hub.seo.preview.social")}>
                        {imageUrl ? (
                            <img src={imageUrl} alt="" className="aspect-[1.91/1] w-full object-cover object-top" />
                        ) : (
                            <div className="flex aspect-[1.91/1] w-full items-center justify-center bg-surface-2 text-caption text-faint">{t("hub.seo.preview.noImage")}</div>
                        )}
                        <div className="flex flex-col gap-0.5 p-3">
                            <span className="truncate text-caption uppercase text-faint">{seoDisplayUrl(shownUrl).split("/")[0]}</span>
                            <span className="truncate text-body font-semibold">{computed.title}</span>
                            <span className="line-clamp-2 text-label text-muted-strong">{computed.description}</span>
                        </div>
                    </div>
                </div>
            </HubSettingsGroup>

            <HubSettingsGroup title={t("hub.seo.indexing.title")}>
                <HubSettingsRows>
                    <HubSettingRow
                        label={t("hub.seo.indexing.indexable")}
                        hint={computed.noindexReason === "instance" ? t("hub.seo.indexing.instance")
                            : computed.noindexReason === "no-publication-domain" ? t("hub.seo.indexing.noDomain") : t("hub.seo.indexing.indexableHint")}
                    >
                        <Badge variant={computed.indexable ? "success" : "secondary"}>{computed.robots}</Badge>
                        <HubSwitch checked={overrides.indexable} label={t("hub.seo.indexing.indexable")} disabled={busy} onChange={(indexable) => void save({ indexable })} />
                    </HubSettingRow>
                    <HubSettingRow label={t("hub.seo.indexing.canonical")} hint={t("hub.seo.indexing.canonicalHint")}>
                        <code className="max-w-[22rem] truncate text-label text-muted-strong">{computed.canonical ?? t("hub.seo.indexing.none")}</code>
                    </HubSettingRow>
                </HubSettingsRows>
            </HubSettingsGroup>

            <HubSettingsGroup title={t("hub.seo.meta.title")} hint={t("hub.seo.meta.hint")}>
                <HubSettingsRows>
                    <HubSettingRow label={t("hub.seo.meta.pageTitle")} hint={`${source(computed.titleSource)} · ${computed.title.length}/${PROJECT_SEO_LIMITS.title}`} htmlFor="hub-seo-title">
                        <HubTextSetting id="hub-seo-title" value={overrides.title ?? ""} placeholder={computed.title} maxLength={PROJECT_SEO_LIMITS.title}
                            className="w-72" onSave={(value) => save({ title: value.trim() || null })} />
                    </HubSettingRow>
                    <HubSettingRow label={t("hub.seo.meta.description")} hint={`${source(computed.descriptionSource)} · ${computed.description.length}/160`} htmlFor="hub-seo-description">
                        <HubTextSetting id="hub-seo-description" value={overrides.description ?? ""} placeholder={computed.description} maxLength={PROJECT_SEO_LIMITS.description}
                            className="w-72" onSave={(value) => save({ description: value.trim() || null })} />
                    </HubSettingRow>
                    <HubSettingRow label={t("hub.seo.meta.image")} hint={image ? source(image.source) : t("hub.seo.preview.noImage")}>
                        <Button type="button" variant="outline" size="xs" disabled={busy} onClick={() => setPicker(true)}>
                            <Images className="h-3.5 w-3.5" />
                            {t("hub.seo.meta.pickImage")}
                        </Button>
                        {overrides.imageAssetId ? (
                            <Button type="button" variant="ghost" size="xs" disabled={busy} onClick={() => void save({ imageAssetId: null })}>
                                <RotateCcw className="h-3.5 w-3.5" />
                                {t("hub.seo.meta.automatic")}
                            </Button>
                        ) : null}
                    </HubSettingRow>
                    <HubSettingRow label={t("hub.seo.meta.language")}>
                        <code className="text-label text-muted-strong">{computed.language ?? t("hub.seo.indexing.none")}</code>
                    </HubSettingRow>
                </HubSettingsRows>
            </HubSettingsGroup>

            <HubSettingsGroup
                title={t("hub.seo.live.title")}
                hint={!site.published ? t("hub.seo.live.notPublished") : site.inSync === false ? t("hub.seo.live.outOfSync") : site.inSync ? t("hub.seo.live.inSync") : undefined}
                actions={
                    <Button type="button" size="bar" variant="outline" disabled={busy || !site.published} onClick={() => void rerender()}>
                        <RefreshCw className="h-4 w-4" />
                        {t("hub.seo.live.rerender")}
                    </Button>
                }
            >
                <pre className="m-0 max-h-80 overflow-auto whitespace-pre-wrap break-all rounded-lg border border-solid border-border-strong bg-card p-3 text-caption text-muted-strong">
                    {computed.tags.join("\n")}
                </pre>
            </HubSettingsGroup>

            <MediaPickerDialog
                projectId={projectId}
                open={picker}
                onClose={() => setPicker(false)}
                onPick={(asset) => {
                    setPicker(false);
                    void save({ imageAssetId: asset.id });
                }}
            />
        </div>
    );
}
