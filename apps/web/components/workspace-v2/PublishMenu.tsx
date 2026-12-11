"use client";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Copy, ExternalLink, Globe, Link2 } from "lucide-react";
import { SLUG_MAX_CHARS, type SiteDeploymentDto } from "@andy-code-cat/contracts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { AnchoredPanel } from "./AnchoredPanel";

export type SlugCheckState = "idle" | "checking" | "available" | "taken" | "invalid" | "reserved" | "error";

export interface PublishMenuProps {
    hasArtifacts: boolean;
    state: "idle" | "loading" | "error";
    deployment: SiteDeploymentDto | null;
    /** The shareable address, already resolved (absolute or path). */
    url: string | null;
    copied: boolean;
    publishedVersion: number | null;
    activeVersion: number | null;
    stale: boolean;
    siteLink: (url: string) => string;
    onPublish: () => void;
    onUnpublish: () => void;
    onCopyLink: () => void;
    /** Controlled open state (the status chip in the bar opens the same menu). */
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
    slug: {
        editMode: boolean;
        input: string;
        checkState: SlugCheckState;
        saving: boolean;
        toggleEditor: () => void;
        updateInput: (value: string) => void;
        save: () => void;
        remove: () => void;
        cancel: () => void;
    };
}

/**
 * "Pubblica" (manual §5 PublishMenu): the publish button opens the whole publication — status,
 * address, copy/open, slug, update, remove. Same handlers as the classic Live banner (usePublish).
 */
export function PublishMenu(props: PublishMenuProps) {
    const { t } = useTranslation();
    const [ownOpen, setOwnOpen] = useState(false);
    const open = props.open ?? ownOpen;
    const setOpen = (value: boolean | ((v: boolean) => boolean)) => {
        const next = typeof value === "function" ? value(open) : value;
        if (props.onOpenChange) props.onOpenChange(next);
        else setOwnOpen(next);
    };
    const { deployment, stale, state, slug } = props;
    const live = deployment?.status === "live";
    const busy = state === "loading";
    const label = busy
        ? t("workspaceV2.publish.working")
        : !live
            ? t("workspaceV2.publish.publish")
            : stale
                ? t("workspaceV2.publish.update")
                : t("workspaceV2.publish.published");
    const slugMsg: Record<SlugCheckState, string> = {
        idle: "",
        checking: t("workspace.ui.slugChecking"),
        available: t("workspace.ui.slugAvailable"),
        taken: t("workspace.ui.slugTaken"),
        invalid: t("workspace.ui.slugInvalid"),
        reserved: t("workspace.ui.slugReserved"),
        error: t("workspace.ui.slugError"),
    };
    const secondary = deployment && (deployment.betaUrl || deployment.customSlug)
        ? { href: deployment.betaUrl ?? `/p/${deployment.publishId}/`, text: deployment.betaUrl ? `beta: ${deployment.betaUrl}` : `/p/${deployment.publishId}` }
        : null;

    return (
        <AnchoredPanel
            open={open}
            onClose={() => setOpen(false)}
            keepOpen={slug.editMode && slug.input.trim().length > 0}
            className="w-[360px]"
            trigger={
                <Button
                    type="button"
                    size="bar"
                    disabled={!props.hasArtifacts && !live}
                    variant={live && !stale ? "outline" : "default"}
                    className={cn("relative", live && !stale ? "border-border-strong bg-transparent" : "")}
                    onClick={() => setOpen((value) => !value)}
                    title={props.hasArtifacts || live ? undefined : t("workspaceV2.publish.nothing")}
                >
                    <Globe className="h-4 w-4" />
                    {label}
                    {stale ? <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-warning" /> : null}
                </Button>
            }
        >
            <div className="flex items-center gap-2 pb-2">
                <span className="text-body font-semibold">{t("workspaceV2.publish.title")}</span>
                <span
                    className={cn(
                        "ml-auto inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-caption font-medium",
                        live ? "bg-success/15 text-success" : "bg-muted text-muted-foreground",
                    )}
                >
                    <span className={cn("h-1.5 w-1.5 rounded-full", live ? "bg-success" : "bg-muted-foreground")} />
                    {live
                        ? t("workspaceV2.publish.onlineV", { v: props.publishedVersion ?? "?" })
                        : t("workspaceV2.publish.draft")}
                </span>
            </div>

            {live && stale ? (
                <div className="mb-2 flex items-center gap-2 rounded-md bg-warning/10 px-2.5 py-2 text-warning">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span className="flex-1">
                        {t("workspace.ui.staleVersion", { published: props.publishedVersion ?? "?", current: props.activeVersion ?? "?" })}
                    </span>
                    <Button type="button" size="xs" variant="outline" className="bg-transparent" disabled={busy || !props.hasArtifacts} onClick={props.onPublish}>
                        {t("workspace.ui.updatePublish")}
                    </Button>
                </div>
            ) : null}

            {live && props.url ? (
                <div className="space-y-1">
                    <div className="flex items-center gap-1.5 rounded-md bg-surface-3 px-2.5 py-1.5">
                        <Link2 className="h-3.5 w-3.5 text-faint" />
                        <span className="flex-1 truncate">{deployment?.customSlug ?? props.url}</span>
                        <Button type="button" size="icon-sm" variant="ghost" className="h-7 w-7 bg-transparent" title={t("workspace.ui.copyLink")} onClick={props.onCopyLink}>
                            <Copy className="h-3.5 w-3.5" />
                        </Button>
                        <Button asChild size="icon-sm" variant="ghost" className="h-7 w-7 bg-transparent text-foreground">
                            <a href={props.siteLink(props.url)} target="_blank" rel="noopener noreferrer" title={t("workspaceV2.publish.open")}>
                                <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                        </Button>
                    </div>
                    {props.copied ? <p className="m-0 px-1 text-caption text-success">{t("workspace.ui.copied")}</p> : null}
                    {secondary ? (
                        <a href={props.siteLink(secondary.href)} target="_blank" rel="noopener noreferrer" className="block truncate px-2.5 text-caption text-faint">
                            {secondary.text}
                        </a>
                    ) : null}
                </div>
            ) : (
                <p className="m-0 text-muted-strong">{t("workspaceV2.publish.draftHint")}</p>
            )}

            {live ? (
                <div className="mt-2">
                    {slug.editMode ? (
                        <div className="space-y-1.5 rounded-md border border-solid border-border p-2">
                            <Input
                                value={slug.input}
                                maxLength={SLUG_MAX_CHARS}
                                placeholder={t("workspace.ui.slugPlaceholder")}
                                onChange={(event) => slug.updateInput(event.target.value)}
                                className="h-8 text-label"
                            />
                            <p
                                className={cn(
                                    "m-0 min-h-4 text-caption",
                                    slug.checkState === "available" ? "text-success" : slug.checkState === "taken" || slug.checkState === "error" ? "text-destructive" : "text-warning",
                                )}
                            >
                                {slugMsg[slug.checkState]}
                            </p>
                            <div className="flex gap-1.5">
                                <Button type="button" size="xs" disabled={slug.saving || (!!slug.input.trim() && slug.checkState !== "available")} onClick={slug.save}>
                                    {slug.saving ? t("workspace.ui.slugSaving") : t("workspace.ui.slugSave")}
                                </Button>
                                {deployment?.customSlug ? (
                                    <Button type="button" size="xs" variant="ghost" className="bg-transparent" disabled={slug.saving} onClick={slug.remove}>
                                        {t("workspace.ui.slugRemove")}
                                    </Button>
                                ) : null}
                                <Button type="button" size="xs" variant="ghost" className="bg-transparent" onClick={slug.cancel}>
                                    {t("workspace.ui.slugCancel")}
                                </Button>
                            </div>
                        </div>
                    ) : (
                        <Button type="button" size="xs" variant="ghost" className="bg-transparent px-1 text-muted-strong" onClick={slug.toggleEditor}>
                            {deployment?.customSlug ? t("workspace.ui.editSlug") : t("workspace.ui.setSlug")}
                        </Button>
                    )}
                </div>
            ) : null}

            <div className="mt-3 flex items-center gap-2 border-0 border-t border-solid border-border pt-3">
                {live ? (
                    <Button type="button" size="xs" variant="ghost" className="bg-transparent text-destructive" disabled={busy} onClick={props.onUnpublish}>
                        {t("workspace.ui.unpublish")}
                    </Button>
                ) : null}
                <Button type="button" size="xs" className="ml-auto" disabled={busy || !props.hasArtifacts} onClick={props.onPublish}>
                    {busy
                        ? t("workspaceV2.publish.working")
                        : live
                            ? t("workspaceV2.publish.publishV", { v: props.activeVersion ?? "" })
                            : t("workspaceV2.publish.publishNow")}
                </Button>
            </div>
            {state === "error" ? <p className="m-0 mt-2 text-caption text-destructive">{t("workspace.ui.publishStateError")}</p> : null}
        </AnchoredPanel>
    );
}
