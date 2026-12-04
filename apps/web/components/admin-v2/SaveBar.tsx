"use client";

import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * One save bar per settings page (UI_DESIGN_SYSTEM.md §5 SaveBar): sticks to the bottom of the
 * scrolling content, appears only when something is unsaved ("Modifiche non salvate · Annulla ·
 * Salva"), and confirms briefly after a save.
 */
export function SaveBar({
    dirty,
    saving,
    saved,
    detail,
    onDiscard,
    onSave,
}: {
    dirty: boolean;
    saving: boolean;
    /** True for a few seconds after a successful save. */
    saved?: boolean;
    /** What is unsaved, e.g. the names of the changed groups. */
    detail?: ReactNode;
    onDiscard: () => void;
    onSave: () => void;
}) {
    const { t } = useTranslation();
    if (!dirty && !saving && !saved) return null;
    return (
        <div className="sticky -bottom-5 z-20 -mx-4 mt-6 flex items-center gap-3 border-0 border-t border-solid border-border-strong bg-card px-4 py-2.5 shadow-lg lg:-mx-6 lg:px-6" role="status">
            {dirty || saving ? (
                <>
                    <span className="h-2 w-2 shrink-0 rounded-full bg-warning" aria-hidden />
                    <span className="min-w-0 flex-1 truncate text-label text-foreground">
                        <span className="font-semibold">{t("adminV2.saveBar.unsaved")}</span>
                        {detail ? <span className="text-muted-foreground"> · {detail}</span> : null}
                    </span>
                    <Button type="button" variant="ghost" size="bar" className="bg-transparent" disabled={saving} onClick={onDiscard}>
                        {t("adminV2.saveBar.discard")}
                    </Button>
                    <Button type="button" size="bar" disabled={saving} onClick={onSave}>
                        {saving ? t("adminV2.saveBar.saving") : t("adminV2.saveBar.save")}
                    </Button>
                </>
            ) : (
                <span className="flex items-center gap-2 text-label text-success">
                    <CheckCircle2 className="h-4 w-4" />
                    {t("adminV2.saveBar.saved")}
                </span>
            )}
        </div>
    );
}
