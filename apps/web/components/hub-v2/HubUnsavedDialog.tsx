"use client";

import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { HubDirtyState } from "./hubDirty";

/**
 * "Hai modifiche non salvate" — asked by the Project Hub before it closes, or switches section,
 * while a section holds unsaved input (UI_DESIGN_SYSTEM.md §7). "Salva" only when every unsaved
 * section can save from here.
 */
export function HubUnsavedDialog({ state }: { state: HubDirtyState }) {
    const { t } = useTranslation();
    const [saving, setSaving] = useState(false);
    const [failed, setFailed] = useState(false);
    const open = state.pending !== null;

    const stay = () => { if (!saving) { setFailed(false); state.resolve("stay"); } };
    const leave = () => { setFailed(false); state.resolve("leave"); };
    const saveAndLeave = async () => {
        setSaving(true);
        setFailed(false);
        const ok = await state.saveAll();
        setSaving(false);
        if (ok) state.resolve("leave");
        else setFailed(true);
    };

    return (
        <Dialog open={open} onOpenChange={(value) => { if (!value) stay(); }}>
            <DialogContent className="max-w-md" hideClose>
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <AlertTriangle className="h-5 w-5 text-warning" aria-hidden="true" />
                        {t("hubV2.guard.title")}
                    </DialogTitle>
                    <DialogDescription className="text-body text-muted-strong">{t("hubV2.guard.body")}</DialogDescription>
                </DialogHeader>
                {failed ? <p role="alert" className="m-0 text-label text-destructive">{t("hubV2.guard.saveFailed")}</p> : null}
                <DialogFooter className="gap-2 sm:justify-between">
                    <Button type="button" variant="ghost" className="bg-transparent" disabled={saving} onClick={stay}>
                        {t("hubV2.guard.stay")}
                    </Button>
                    <div className="flex gap-2">
                        <Button type="button" variant="outline" className="text-destructive" disabled={saving} onClick={leave}>
                            {t("hubV2.guard.discard")}
                        </Button>
                        {state.canSave ? (
                            <Button type="button" disabled={saving} onClick={() => void saveAndLeave()}>
                                {saving ? t("hubV2.guard.saving") : t("hubV2.guard.save")}
                            </Button>
                        ) : null}
                    </div>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
