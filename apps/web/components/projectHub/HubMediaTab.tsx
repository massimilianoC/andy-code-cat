"use client";

import { useHubDirty } from "@/components/hub-v2/hubDirty";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { addUrlReference, listProjectAssets, uploadProjectAsset, type ProjectAssetDto } from "@/lib/api";
import { AssetThumb } from "./AssetThumb";
import { HubWebReferences } from "@/components/web-reference/HubWebReferences";

const UPLOAD_ACCEPT =
    "image/*,application/pdf,text/*,application/json,.docx,.doc,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.rtf,application/rtf,.odt,application/vnd.oasis.opendocument.text,.xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,.pptx,.ppt,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.ms-powerpoint";

type SourceFilter = "all" | ProjectAssetDto["source"];
const SOURCE_FILTERS: SourceFilter[] = ["all", "user_upload", "url_reference", "platform_generated"];

interface HubMediaTabProps {
    projectId: string;
    token: string;
    active: boolean;
    /** Shows a "Use" button on each asset (the media picker of the workspace edit mode). */
    onPick?: (asset: ProjectAssetDto) => void;
    /** Called after an upload, an update or a delete, so the workspace can reload its own list. */
    onAssetsChanged?: () => void;
}

/** MEDIA tab of the Project Hub: the project library, uploaded, from the web or generated. */
export function HubMediaTab({ projectId, token, active, onPick, onAssetsChanged }: HubMediaTabProps) {
    const { t } = useTranslation();
    const [assets, setAssets] = useState<ProjectAssetDto[]>([]);
    const [loading, setLoading] = useState(true);
    const [filter, setFilter] = useState<SourceFilter>("all");
    const [urlPanelOpen, setUrlPanelOpen] = useState(false);
    const [urlInput, setUrlInput] = useState("");
    const [urlLabel, setUrlLabel] = useState("");
    const [uploading, setUploading] = useState(false);
    const [uploadError, setUploadError] = useState<string | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    // A typed, not yet added address is unsaved input (new interface only).
    useHubDirty(urlPanelOpen && (urlInput.trim().length > 0 || urlLabel.trim().length > 0));

    useEffect(() => {
        if (!active || !token) return;
        let live = true;
        setLoading(true);
        listProjectAssets(token, projectId)
            .then((res) => { if (live) setAssets(res.assets); })
            .catch(() => {})
            .finally(() => { if (live) setLoading(false); });
        return () => { live = false; };
    }, [active, token, projectId]);

    const counts = useMemo(() => {
        const byKind: Record<string, number> = { all: assets.length };
        for (const asset of assets) byKind[asset.source] = (byKind[asset.source] ?? 0) + 1;
        return byKind;
    }, [assets]);
    const visible = filter === "all" ? assets : assets.filter((asset) => asset.source === filter);

    const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        if (!token || !e.target.files?.[0]) return;
        const file = e.target.files[0];
        setUploading(true);
        setUploadError(null);
        try {
            const res = await uploadProjectAsset(token, projectId, file, { scope: "project" });
            setAssets((a) => [res.asset, ...a]);
            onAssetsChanged?.();
        } catch (err: unknown) {
            const msg =
                err instanceof Error ? err.message :
                (err as { body?: { error?: string } })?.body?.error ?? t("config.media.uploadError");
            setUploadError(msg);
        } finally {
            setUploading(false);
            e.target.value = "";
        }
    };

    const handleAddUrl = async () => {
        if (!token || !urlInput.trim()) return;
        try {
            const res = await addUrlReference(token, projectId, { url: urlInput.trim(), label: urlLabel.trim() || undefined, scope: "project" });
            setAssets((a) => [res.asset, ...a]);
            setUrlInput("");
            setUrlLabel("");
            setUrlPanelOpen(false);
            onAssetsChanged?.();
        } catch (err) {
            setUploadError(err instanceof Error ? err.message : t("config.media.uploadError"));
        }
    };

    const handleAssetUpdate = useCallback((id: string, data: Partial<ProjectAssetDto>) => {
        setAssets((a) => a.map((asset) => (asset.id === id ? { ...asset, ...data } : asset)));
        onAssetsChanged?.();
    }, [onAssetsChanged]);

    const handleAssetDelete = useCallback((id: string) => {
        setAssets((a) => a.filter((asset) => asset.id !== id));
        onAssetsChanged?.();
    }, [onAssetsChanged]);

    return (
        <div className="flex flex-col gap-4 min-h-0">
            <div className="flex flex-wrap items-center gap-2">
                <div role="group" aria-label={t("hub.media.filter")} className="flex flex-wrap gap-1.5">
                    {SOURCE_FILTERS.map((kind) => (
                        <Button
                            key={kind}
                            type="button"
                            size="sm"
                            variant={filter === kind ? "default" : "outline"}
                            aria-pressed={filter === kind}
                            onClick={() => setFilter(kind)}
                        >
                            {t(`hub.media.source.${kind}`)} ({counts[kind] ?? 0})
                        </Button>
                    ))}
                </div>
                <div className="flex gap-2 sm:ml-auto">
                    <Button variant="outline" size="sm" onClick={() => { setUploadError(null); fileInputRef.current?.click(); }} disabled={uploading}>
                        <Upload className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                        {uploading ? t("config.media.uploading") : t("config.media.upload")}
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => setUrlPanelOpen(!urlPanelOpen)} disabled={uploading}>
                        <Link2 className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                        {t("config.media.addUrl")}
                    </Button>
                    <input ref={fileInputRef} type="file" className="hidden" accept={UPLOAD_ACCEPT} onChange={handleFileUpload} />
                </div>
            </div>

            {uploadError ? (
                <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 flex items-start gap-2">
                    <span className="text-destructive text-xs leading-snug flex-1">{uploadError}</span>
                    <button type="button" className="p-0 bg-transparent hover:bg-transparent text-destructive/60 hover:text-destructive text-xs shrink-0" onClick={() => setUploadError(null)} aria-label={t("config.media.cancel")}>✕</button>
                </div>
            ) : null}

            {urlPanelOpen ? (
                <div className="border border-border rounded-md p-3 grid gap-2 sm:grid-cols-[2fr_1fr_auto_auto] bg-muted/20">
                    <Input placeholder={t("config.media.urlPlaceholder")} value={urlInput} onChange={(e) => setUrlInput(e.target.value)} className="text-sm" />
                    <Input placeholder={t("config.media.labelPlaceholder")} value={urlLabel} onChange={(e) => setUrlLabel(e.target.value)} className="text-sm" />
                    <Button size="sm" onClick={handleAddUrl} disabled={!urlInput.trim()}>{t("config.media.add")}</Button>
                    <Button size="sm" variant="ghost" onClick={() => { setUrlPanelOpen(false); setUrlInput(""); setUrlLabel(""); }}>{t("config.media.cancel")}</Button>
                </div>
            ) : null}

            {!loading && (filter === "all" || filter === "url_reference") ? (
                <HubWebReferences
                    assets={assets}
                    token={token}
                    projectId={projectId}
                    onRead={(assetId, summary) => handleAssetUpdate(assetId, { webReference: summary })}
                />
            ) : null}

            {loading ? (
                <p className="text-sm text-muted-foreground py-8 text-center">{t("config.loading")}</p>
            ) : visible.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-center">
                    <Upload className="w-10 h-10 text-muted-foreground/40 mb-3" aria-hidden="true" />
                    <p className="text-sm text-muted-foreground">{t("config.media.empty")}</p>
                    <p className="text-xs text-muted-foreground/70 mt-1">{t("config.media.emptyHint")}</p>
                </div>
            ) : (
                <div className={cn("grid gap-3", "grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6")}>
                    {visible.map((asset) => (
                        <AssetThumb
                            key={asset.id}
                            asset={asset}
                            token={token}
                            projectId={projectId}
                            onUpdate={handleAssetUpdate}
                            onDelete={handleAssetDelete}
                            onPick={onPick}
                        />
                    ))}
                </div>
            )}
        </div>
    );
}
