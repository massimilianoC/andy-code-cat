"use client";

import { AssetDatasetDigest } from "./AssetDatasetDigest";
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Bookmark, FileText, Globe, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { deleteProjectAsset, downloadProjectAssetDataUrl, updateProjectAsset, type ProjectAssetDto } from "@/lib/api";

/** One asset of the project library: thumbnail, use-in-project toggle, delete, role and description. */
export function AssetThumb({
    asset,
    token,
    projectId,
    onUpdate,
    onDelete,
    onPick,
}: {
    asset: ProjectAssetDto;
    token: string;
    projectId: string;
    onUpdate: (id: string, data: Partial<ProjectAssetDto>) => void;
    onDelete: (id: string) => void;
    onPick?: (asset: ProjectAssetDto) => void;
}) {
    const [showMeta, setShowMeta] = useState(false);
    const [descText, setDescText] = useState(asset.descriptionText ?? "");
    const [previewUrl, setPreviewUrl] = useState<string>("");
    const { t } = useTranslation();

    const isImage = asset.mimeType.startsWith("image/");
    const isPdf = asset.mimeType === "application/pdf";
    const isUrl = asset.source === "url_reference";

    useEffect(() => {
        if (!isImage) {
            setPreviewUrl("");
            return;
        }

        let disposed = false;
        downloadProjectAssetDataUrl(token, projectId, asset.id)
            .then((url) => {
                if (!disposed) setPreviewUrl(url);
            })
            .catch(() => {
                if (!disposed) setPreviewUrl("");
            });

        return () => {
            disposed = true;
        };
    }, [asset.id, isImage, projectId, token]);

    async function handleUseChange(checked: boolean) {
        await updateProjectAsset(token, projectId, asset.id, { useInProject: checked }).catch(() => {});
        onUpdate(asset.id, { useInProject: checked });
    }

    async function handleRoleChange(role: string) {
        await updateProjectAsset(token, projectId, asset.id, { styleRole: role }).catch(() => {});
        onUpdate(asset.id, { styleRole: role as ProjectAssetDto["styleRole"] });
    }

    async function handleDescBlur() {
        await updateProjectAsset(token, projectId, asset.id, { descriptionText: descText }).catch(() => {});
        onUpdate(asset.id, { descriptionText: descText });
    }

    async function handleDelete() {
        if (!confirm(t("config.media.confirmDelete", { name: asset.label ?? asset.originalName }))) return;
        await deleteProjectAsset(token, projectId, asset.id).catch(() => {});
        onDelete(asset.id);
    }

    return (
        <div className="relative group border border-border rounded-md p-1.5 bg-card/50 hover:bg-card transition-colors">
            {/* Thumbnail */}
            <div className="w-full aspect-square flex items-center justify-center overflow-hidden rounded mb-1 bg-muted/30">
                {isImage && previewUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                        src={previewUrl}
                        alt={asset.label ?? asset.originalName}
                        className="w-full h-full object-cover"
                        onError={(e) => {
                            (e.currentTarget as HTMLImageElement).style.display = "none";
                        }}
                    />
                ) : isPdf ? (
                    <FileText className="w-8 h-8 text-muted-foreground" />
                ) : isUrl ? (
                    <Globe className="w-8 h-8 text-muted-foreground" />
                ) : (
                    <FileText className="w-8 h-8 text-muted-foreground" />
                )}
            </div>

            {/* Label */}
            <p
                className="text-[0.65rem] text-muted-foreground truncate w-full text-center"
                title={asset.originalName}
            >
                {asset.label ?? asset.originalName}
            </p>
            <div className="mt-1 flex items-center justify-center gap-1 flex-wrap">
                <Badge variant="outline" className="text-[9px] uppercase tracking-wide">
                    {asset.scope === "user" ? "my library" : asset.scope}
                </Badge>
                {asset.generationStatus === "queued" ? (
                    <Badge variant="secondary" className="text-[9px] uppercase tracking-wide">queued</Badge>
                ) : null}
                {asset.enrichmentTrace?.provenance.enrichmentStatus === "pending" && (
                    <Badge variant="secondary" className="text-[9px] uppercase tracking-wide animate-pulse">analyzing</Badge>
                )}
                {asset.enrichmentTrace?.provenance.enrichmentStatus === "ready" && (
                    <Badge variant="outline" className="text-[9px] uppercase tracking-wide text-green-600 border-green-500">enriched</Badge>
                )}
                {asset.enrichmentTrace?.provenance.enrichmentStatus === "failed" && (
                    <Badge variant="destructive" className="text-[9px] uppercase tracking-wide" title={asset.enrichmentTrace.provenance.errorMessage ?? undefined}>enrichment failed</Badge>
                )}
            </div>

            {/* Always-visible bottom bar: useInProject toggle + delete */}
            <div className="flex items-center justify-between mt-1 px-0.5">
                <button
                    type="button"
                    title={asset.useInProject ? t("config.media.excludeFromProject") : t("config.media.useInProject")}
                    onClick={() => handleUseChange(!asset.useInProject)}
                    className={cn(
                        "flex items-center gap-0.5 text-[0.6rem] rounded px-1 py-0.5 transition-colors",
                        asset.useInProject
                            ? "bg-primary/20 text-primary"
                            : "text-muted-foreground hover:text-foreground"
                    )}
                >
                    <Bookmark className="w-2.5 h-2.5" />
                    <span>{asset.useInProject ? t("config.media.inUse") : t("config.media.use")}</span>
                </button>
                <div className="flex items-center gap-1">
                    {onPick ? (
                        <Button type="button" variant="outline" size="sm" className="h-6 px-2 text-[10px]" onClick={() => onPick(asset)}>
                            Use
                        </Button>
                    ) : null}
                    <button
                        type="button"
                        title={t("config.media.deleteAsset")}
                        onClick={handleDelete}
                        className="text-muted-foreground hover:text-destructive transition-colors p-0.5 rounded"
                    >
                        <Trash2 className="w-3 h-3" />
                    </button>
                </div>
            </div>

            {/* Settings button — role & description (still gear-hover) */}
            <Button
                variant="ghost"
                size="icon"
                className="absolute top-0.5 right-0.5 h-5 w-5 opacity-0 group-hover:opacity-100 transition-opacity text-[0.6rem]"
                onClick={() => setShowMeta(!showMeta)}
                title={t("config.media.advancedOptions")}
            >
                ⚙
            </Button>

            {/* Meta dropdown — role + description + enrichment preview */}
            {showMeta && (
                <div className="absolute z-20 top-full left-0 w-52 bg-card border border-border rounded-md shadow-xl p-2.5 space-y-2 mt-1 overflow-y-auto max-h-64">
                    <select
                        className="w-full text-xs bg-muted border border-border rounded px-1.5 py-1 text-foreground"
                        value={asset.styleRole ?? ""}
                        onChange={(e) => handleRoleChange(e.target.value)}
                    >
                        <option value="">{t("config.media.styleRole")}</option>
                        <option value="inspiration">Inspiration</option>
                        <option value="material">Material</option>
                        <option value="logo">Logo</option>
                        <option value="background">Background</option>
                        <option value="icon">Icon</option>
                        <option value="watermark">Watermark</option>
                        <option value="reference">Reference</option>
                    </select>
                    <Input
                    placeholder={t("config.media.descriptionPlaceholder")}
                        value={descText}
                        onChange={(e) => setDescText(e.target.value)}
                        onBlur={handleDescBlur}
                        className="text-xs h-7"
                    />
                    {asset.enrichmentTrace?.provenance.enrichmentStatus === "ready" && asset.enrichmentTrace.documentBrief && (
                        <div className="space-y-1 pt-1 border-t border-border">
                            <p className="text-[9px] uppercase text-muted-foreground tracking-wide">{t("config.media.assetBriefHeading")}</p>
                            <p className="text-[10px] text-foreground leading-tight">{asset.enrichmentTrace.documentBrief.purposeSentence}</p>
                            <p className="text-[10px] text-muted-foreground leading-tight line-clamp-4">{asset.enrichmentTrace.documentBrief.contentSummary}</p>
                            {asset.enrichmentTrace.documentBrief.keyMessages.length > 0 && (
                                <ul className="space-y-0.5">
                                    {asset.enrichmentTrace.documentBrief.keyMessages.slice(0, 4).map((msg, i) => (
                                        <li key={i} className="text-[10px] text-muted-foreground leading-tight">· {msg}</li>
                                    ))}
                                </ul>
                            )}
                            <Badge variant="secondary" className="text-[9px] px-1 py-0">{asset.enrichmentTrace.documentBrief.suggestedStyleRole}</Badge>
                        </div>
                    )}
                    {asset.enrichmentTrace?.dataset ? <AssetDatasetDigest dataset={asset.enrichmentTrace.dataset} /> : null}
                    {asset.enrichmentTrace?.designSignals && (
                        <div className="space-y-1 pt-1 border-t border-border">
                            <p className="text-[9px] uppercase text-muted-foreground tracking-wide">{t("config.media.assetDesignSignalsHeading")}</p>
                            <Badge variant="secondary" className="text-[9px] px-1 py-0">{asset.enrichmentTrace.designSignals.imageCategory}</Badge>
                            {asset.enrichmentTrace.designSignals.suggestedWebUse.length > 0 && (
                                <p className="text-[10px] text-muted-foreground leading-tight">{asset.enrichmentTrace.designSignals.suggestedWebUse.join(", ")}</p>
                            )}
                            <Badge variant="secondary" className="text-[9px] px-1 py-0">{asset.enrichmentTrace.designSignals.suggestedStyleRole}</Badge>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
