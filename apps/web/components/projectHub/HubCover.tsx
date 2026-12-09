"use client";

import { useHubDirty } from "@/components/hub-v2/hubDirty";
import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ImageIcon, RotateCcw, Sparkles, Upload, Images } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { setProjectCover } from "@/lib/api/projects";
import {
    downloadProjectAssetDataUrl,
    generateProjectImage,
    getProjectMoodboard,
    listProjectAssets,
    uploadProjectAsset,
    type ProjectAssetDto,
} from "@/lib/api";
import { fetchThumbnailBlobUrl } from "@/components/ProjectCard";

interface HubCoverProps {
    projectId: string;
    token: string;
    active: boolean;
    projectName: string;
    coverAssetId?: string;
    /** Snapshot whose screenshot is the automatic image. */
    thumbnailSnapshotId?: string;
    onChanged: (coverAssetId: string | undefined) => void;
    /** Offers "Generate" (image generation is an artifact's: false on a kiosk). Default true. */
    allowGenerate?: boolean;
    /** The line shown while no image is chosen; default: the automatic screenshot's. */
    autoHint?: string;
}

type Mode = "idle" | "pick" | "generate";

/**
 * Featured image of the project (PROJECT_HUB_SPEC.md §3 INFO, phase H3): automatic (the active
 * version's screenshot), an image from MEDIA, an upload, or a generated image. Inline panels only.
 * Also a kiosk's cover (KIOSK_MODE.md §11): no screenshot, no generation.
 */
export function HubCover({ projectId, token, active, projectName, coverAssetId, thumbnailSnapshotId, onChanged, allowGenerate = true, autoHint }: HubCoverProps) {
    const { t } = useTranslation();
    const [imageUrl, setImageUrl] = useState<string | null>(null);
    const [mode, setMode] = useState<Mode>("idle");
    const [images, setImages] = useState<ProjectAssetDto[]>([]);
    const [thumbs, setThumbs] = useState<Record<string, string>>({});
    const [prompt, setPrompt] = useState("");
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState<string | null>(null);
    const fileRef = useRef<HTMLInputElement>(null);
    // A typed, not yet generated cover prompt is unsaved input (new interface only).
    useHubDirty(mode === "generate" && prompt.trim().length > 0);

    // The image shown: the chosen asset, else the automatic screenshot.
    useEffect(() => {
        if (!active) return;
        let live = true;
        let blob: string | null = null;
        setImageUrl(null);
        const load = async () => {
            if (coverAssetId) {
                try {
                    const url = await downloadProjectAssetDataUrl(token, projectId, coverAssetId);
                    if (live) setImageUrl(url);
                    return;
                } catch {
                    // not ready or deleted: fall back to the screenshot
                }
            }
            if (thumbnailSnapshotId) {
                blob = await fetchThumbnailBlobUrl(projectId, thumbnailSnapshotId);
                if (live) setImageUrl(blob);
            }
        };
        void load();
        return () => {
            live = false;
            if (blob) URL.revokeObjectURL(blob);
        };
    }, [active, token, projectId, coverAssetId, thumbnailSnapshotId]);

    const apply = async (assetId: string | null, done: string) => {
        setBusy(true);
        setMessage(null);
        try {
            const { project } = await setProjectCover(token, projectId, assetId);
            onChanged(project.coverAssetId);
            setMode("idle");
            setMessage(done);
        } catch (error) {
            setMessage(error instanceof Error ? error.message : t("hub.saveError"));
        } finally {
            setBusy(false);
        }
    };

    const openPicker = async () => {
        setMode("pick");
        setMessage(null);
        try {
            const { assets } = await listProjectAssets(token, projectId);
            const onlyImages = assets.filter((asset) => asset.mimeType.startsWith("image/"));
            setImages(onlyImages);
            for (const asset of onlyImages.slice(0, 24)) {
                downloadProjectAssetDataUrl(token, projectId, asset.id)
                    .then((url) => setThumbs((current) => ({ ...current, [asset.id]: url })))
                    .catch(() => {});
            }
        } catch {
            setMessage(t("hub.loadError"));
        }
    };

    const openGenerator = async () => {
        setMode("generate");
        setMessage(null);
        if (prompt) return;
        // Seed the prompt from the project brief; the owner edits it before generating.
        const brief = await getProjectMoodboard(token, projectId).then((res) => res.moodboard.projectBrief ?? "").catch(() => "");
        const about = brief.replace(/\s+/g, " ").trim().slice(0, 400);
        setPrompt((current) => current || t("hub.cover.promptSeed", { name: projectName, about: about || projectName }));
    };

    const upload = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (!file) return;
        setBusy(true);
        setMessage(null);
        try {
            const { asset } = await uploadProjectAsset(token, projectId, file, { scope: "project" });
            setBusy(false);
            await apply(asset.id, t("hub.cover.set"));
        } catch (error) {
            setBusy(false);
            setMessage(error instanceof Error ? error.message : t("config.media.uploadError"));
        }
    };

    const generate = async () => {
        if (!prompt.trim()) return;
        setBusy(true);
        setMessage(t("hub.cover.generating"));
        try {
            const result = await generateProjectImage(token, projectId, {
                prompt: prompt.trim().slice(0, 2000),
                fileNameHint: "copertina",
                scope: "project",
                targetMode: "foreground",
            });
            setBusy(false);
            await apply(result.asset.id, t("hub.cover.generated"));
        } catch (error) {
            setBusy(false);
            setMessage(error instanceof Error ? error.message : t("hub.cover.generateError"));
        }
    };

    return (
        <section className="space-y-2" aria-labelledby="hub-info-cover">
            <h3 id="hub-info-cover" className="text-sm font-semibold text-foreground">{t("hub.info.cover")}</h3>
            <div className="aspect-video w-full overflow-hidden rounded-md border border-border bg-muted/30 flex items-center justify-center">
                {imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={imageUrl} alt={t("hub.info.coverAlt", { name: projectName })} className="w-full h-full object-cover object-top" />
                ) : (
                    <ImageIcon className="w-8 h-8 text-muted-foreground/50" aria-hidden="true" />
                )}
            </div>
            <p className="text-xs text-muted-foreground">{coverAssetId ? t("hub.cover.custom") : autoHint ?? t("hub.cover.auto")}</p>

            <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" className="gap-1.5" disabled={busy} onClick={() => void openPicker()}>
                    <Images className="w-3.5 h-3.5" aria-hidden="true" />{t("hub.cover.pick")}
                </Button>
                <Button variant="outline" size="sm" className="gap-1.5" disabled={busy} onClick={() => fileRef.current?.click()}>
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />{t("hub.cover.upload")}
                </Button>
                {allowGenerate ? (
                    <Button variant="outline" size="sm" className="gap-1.5" disabled={busy} onClick={() => void openGenerator()}>
                        <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />{t("hub.cover.generate")}
                    </Button>
                ) : null}
                {coverAssetId ? (
                    <Button variant="ghost" size="sm" className="gap-1.5" disabled={busy} onClick={() => void apply(null, t("hub.cover.reset"))}>
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />{t("hub.cover.useAuto")}
                    </Button>
                ) : null}
                <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(event) => void upload(event)} />
            </div>

            {mode === "pick" ? (
                <div className="rounded-md border border-border p-2 space-y-2">
                    {images.length === 0 ? (
                        <p className="text-xs text-muted-foreground">{t("hub.cover.noImages")}</p>
                    ) : (
                        <ul className="grid grid-cols-3 gap-2 list-none p-0 m-0">
                            {images.map((asset) => (
                                <li key={asset.id}>
                                    <button
                                        type="button"
                                        onClick={() => void apply(asset.id, t("hub.cover.set"))}
                                        disabled={busy}
                                        className={cn(
                                            "block w-full aspect-square p-0 overflow-hidden rounded border bg-muted/30 hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                            asset.id === coverAssetId ? "border-primary" : "border-border",
                                        )}
                                        aria-label={t("hub.cover.useImage", { name: asset.label ?? asset.originalName })}
                                        title={asset.label ?? asset.originalName}
                                    >
                                        {thumbs[asset.id] ? (
                                            // eslint-disable-next-line @next/next/no-img-element
                                            <img src={thumbs[asset.id]} alt="" className="w-full h-full object-cover" />
                                        ) : null}
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                    <Button variant="ghost" size="sm" onClick={() => setMode("idle")}>{t("config.media.cancel")}</Button>
                </div>
            ) : null}

            {mode === "generate" && allowGenerate ? (
                <div className="rounded-md border border-border p-2 space-y-2">
                    <label htmlFor="hub-cover-prompt" className="text-xs text-muted-foreground">{t("hub.cover.promptLabel")}</label>
                    <textarea
                        id="hub-cover-prompt"
                        value={prompt}
                        onChange={(event) => setPrompt(event.target.value)}
                        maxLength={2000}
                        className="w-full h-24 bg-muted/30 border border-border rounded-md px-2 py-1.5 text-sm text-foreground resize-y focus:outline-none focus:ring-1 focus:ring-ring"
                    />
                    <p className="text-xs text-muted-foreground">{t("hub.cover.costHint")}</p>
                    <div className="flex gap-2">
                        <Button size="sm" disabled={busy || !prompt.trim()} onClick={() => void generate()}>{t("hub.cover.generateNow")}</Button>
                        <Button variant="ghost" size="sm" disabled={busy} onClick={() => setMode("idle")}>{t("config.media.cancel")}</Button>
                    </div>
                </div>
            ) : null}

            <p role="status" className="text-xs text-muted-foreground min-h-[1rem]">{message}</p>
        </section>
    );
}
