"use client";

import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { UnsavedEditorChoice } from "@/lib/workspace/unsavedEditor";

/**
 * Held chat turn: the code editor has changes that are not a saved version, and the turn would be
 * evolved from the saved version without them. The user decides; nothing is dropped silently.
 */
export default function UnsavedEditorDialog({ open, saving, onChoose }: {
    open: boolean;
    saving: boolean;
    onChoose: (choice: UnsavedEditorChoice) => void;
}) {
    const { t } = useTranslation();
    return (
        <Dialog open={open} onOpenChange={(next) => { if (!next && !saving) onChoose("cancel"); }}>
            <DialogContent className="max-w-md">
                <DialogHeader>
                    <DialogTitle>{t("workspace.unsavedEditor.title")}</DialogTitle>
                    <DialogDescription>{t("workspace.unsavedEditor.description")}</DialogDescription>
                </DialogHeader>
                <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
                    <Button variant="outline" size="sm" disabled={saving} onClick={() => onChoose("cancel")}>
                        {t("workspace.unsavedEditor.cancel")}
                    </Button>
                    <Button variant="outline" size="sm" disabled={saving} onClick={() => onChoose("send-without")}>
                        {t("workspace.unsavedEditor.sendWithout")}
                    </Button>
                    <Button size="sm" disabled={saving} onClick={() => onChoose("save-and-send")}>
                        {saving ? t("workspace.unsavedEditor.saving") : t("workspace.unsavedEditor.saveAndSend")}
                    </Button>
                </div>
            </DialogContent>
        </Dialog>
    );
}
