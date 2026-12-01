"use client";

import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import type { ProjectArtifactStatus } from "@/lib/api/projects";

/**
 * Shelf badges of a project's active version (M1, SDK_PLAN_REVIEW_2026-11-30 §7.6). They read only
 * the stored artifact profile plus the forms status the API computes on read; the score is not
 * shown here (it exists for the stress batch and the corpus report).
 */
export function ArtifactBadges({ status }: { status?: ProjectArtifactStatus }) {
    const { t } = useTranslation();
    if (!status) return null;
    const { artifact, forms } = status;
    // A version without a profile (not analysed yet) shows no badge: the owner decided that
    // everything existing is alpha, so no "legacy" label (profiles are backfilled).
    if (!artifact) return null;
    const chips: Array<{ key: string; label: string }> = [];
    if (artifact.capabilities.includes("arcade")) chips.push({ key: "arcade", label: t("card.badge.arcade") });
    if (artifact.pages > 1) chips.push({ key: "pages", label: t("card.badge.multipage", { count: artifact.pages }) });
    if (artifact.capabilities.includes("data-lists")) chips.push({ key: "data", label: t("card.badge.data") });
    if (artifact.capabilities.includes("sound")) chips.push({ key: "sound", label: t("card.badge.sound") });
    return (
        <>
            {artifact.sdk !== "none" ? <Badge variant="secondary" className="h-auto px-1.5 py-0.5 text-xs">{t("card.badge.sdk", { major: artifact.sdk })}</Badge> : null}
            {forms === "active" ? <Badge variant="success" className="h-auto px-1.5 py-0.5 text-xs">{t("card.badge.formsActive")}</Badge> : null}
            {forms === "not_configured" ? <Badge variant="destructive" className="h-auto px-1.5 py-0.5 text-xs">{t("card.badge.formsNotConfigured")}</Badge> : null}
            {forms === "unmanaged" ? <Badge variant="destructive" className="h-auto px-1.5 py-0.5 text-xs">{t("card.badge.formNotDelivering")}</Badge> : null}
            {chips.slice(0, 3).map((chip) => <Badge key={chip.key} variant="outline" className="h-auto px-1.5 py-0.5 text-xs">{chip.label}</Badge>)}
            {chips.length > 3 ? <Badge variant="outline" className="h-auto px-1.5 py-0.5 text-xs">+{chips.length - 3}</Badge> : null}
            {artifact.issues > 0 ? <Badge variant="outline" className="h-auto px-1.5 py-0.5 text-xs">{t("card.badge.issues", { count: artifact.issues })}</Badge> : null}
        </>
    );
}

/** Arcade cartridge chips: SDK game or classic, and what the game uses. */
export function ArcadeArtifactChips({ status }: { status?: ProjectArtifactStatus }) {
    const { t } = useTranslation();
    const artifact = status?.artifact ?? null;
    const classic = !artifact || !artifact.capabilities.includes("arcade") || artifact.sdk === "none";
    return (
        <span className="flex items-center gap-1 rounded-md bg-black/70 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-white backdrop-blur sm:text-xs">
            <span>{classic ? t("arcade.chip.classic") : t("arcade.chip.sdk", { major: artifact!.sdk })}</span>
            {artifact?.capabilities.includes("saves") ? <span role="img" aria-label={t("arcade.chip.saves")}>💾</span> : null}
            {artifact?.capabilities.includes("sound") ? <span role="img" aria-label={t("arcade.chip.sound")}>🔊</span> : null}
        </span>
    );
}
