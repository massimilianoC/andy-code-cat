"use client";

import { useTranslation } from "react-i18next";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/**
 * "Stai uscendo dal progetto" (UI_DESIGN_SYSTEM.md §7 Leaving the project): any exit with unsaved
 * editor changes asks first — save and leave, leave without saving, or stay. It also says that
 * running generations go on in the background.
 */
export function LeaveGuardDialog({
    open,
    saving,
    running,
    onSaveAndLeave,
    onLeave,
    onStay,
}: {
    open: boolean;
    saving: boolean;
    running: number;
    onSaveAndLeave: () => void;
    onLeave: () => void;
    onStay: () => void;
}) {
    const { t } = useTranslation();
    return (
        <Dialog open={open} onOpenChange={(value) => { if (!value && !saving) onStay(); }}>
            <DialogContent className="max-w-md">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <AlertTriangle className="h-5 w-5 text-warning" />
                        {t("workspaceV2.leave.title")}
                    </DialogTitle>
                    <DialogDescription className="text-body text-muted-strong">{t("workspaceV2.leave.body")}</DialogDescription>
                </DialogHeader>
                {running > 0 ? <p className="text-label text-faint">{t("workspaceV2.leave.running", { count: running })}</p> : null}
                <DialogFooter className="gap-2 sm:justify-between">
                    <Button type="button" variant="ghost" className="bg-transparent" disabled={saving} onClick={onStay}>
                        {t("workspaceV2.leave.stay")}
                    </Button>
                    <div className="flex gap-2">
                        <Button type="button" variant="outline" className="text-destructive" disabled={saving} onClick={onLeave}>
                            {t("workspaceV2.leave.discard")}
                        </Button>
                        <Button type="button" disabled={saving} onClick={onSaveAndLeave}>
                            {saving ? t("workspaceV2.leave.saving") : t("workspaceV2.leave.save")}
                        </Button>
                    </div>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
