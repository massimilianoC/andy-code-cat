"use client";

/**
 * ZIP export choice: the site alone, or the site with the project's data (data/, importable in
 * MongoDB). Including the data requires the owner to accept the responsibility declaration; the
 * version accepted is DATA_EXPORT_RESPONSIBILITY_VERSION and the server records it.
 */
import React, { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { DATA_EXPORT_RESPONSIBILITY_VERSION } from "@andy-code-cat/contracts";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

interface ExportZipDialogProps {
    open: boolean;
    busy: boolean;
    onClose: () => void;
    onExport: (options: { includeData: boolean }) => void;
}

export function ExportZipDialog({ open, busy, onClose, onExport }: ExportZipDialogProps) {
    const { t } = useTranslation();
    const [includeData, setIncludeData] = useState(false);
    const [accepted, setAccepted] = useState(false);
    const includeId = useId();
    const acceptId = useId();

    // Every opening starts from the site-only export: the declaration is accepted per export.
    useEffect(() => {
        if (open) {
            setIncludeData(false);
            setAccepted(false);
        }
    }, [open]);

    const canExport = !busy && (!includeData || accepted);

    return (
        <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
            <DialogContent className="max-w-lg">
                <DialogHeader>
                    <DialogTitle>{t("workspace.exportData.title")}</DialogTitle>
                    <DialogDescription>{t("workspace.exportData.description")}</DialogDescription>
                </DialogHeader>

                <div className="space-y-3 text-sm">
                    <label htmlFor={includeId} className="flex items-start gap-2 cursor-pointer">
                        <input
                            id={includeId}
                            type="checkbox"
                            className="mt-1"
                            checked={includeData}
                            onChange={(event) => {
                                setIncludeData(event.target.checked);
                                if (!event.target.checked) setAccepted(false);
                            }}
                        />
                        <span>
                            <span className="font-medium text-foreground">{t("workspace.exportData.include")}</span>
                            <span className="block text-muted-foreground">{t("workspace.exportData.includeHint")}</span>
                        </span>
                    </label>

                    {includeData ? (
                        <div className="rounded-md border border-border bg-muted/40 p-3 space-y-2">
                            <p className="font-medium text-foreground">{t("workspace.exportData.declarationTitle")}</p>
                            <p className="text-muted-foreground whitespace-pre-line">{t("workspace.exportData.declaration")}</p>
                            <label htmlFor={acceptId} className="flex items-start gap-2 cursor-pointer">
                                <input
                                    id={acceptId}
                                    type="checkbox"
                                    className="mt-1"
                                    checked={accepted}
                                    onChange={(event) => setAccepted(event.target.checked)}
                                />
                                <span className="text-foreground">{t("workspace.exportData.accept")}</span>
                            </label>
                            <p className="text-xs text-muted-foreground">
                                {t("workspace.exportData.version", { version: DATA_EXPORT_RESPONSIBILITY_VERSION })}
                            </p>
                        </div>
                    ) : null}
                </div>

                <DialogFooter>
                    <Button variant="ghost" onClick={onClose}>{t("workspace.exportData.cancel")}</Button>
                    <Button disabled={!canExport} onClick={() => onExport({ includeData })}>
                        {includeData ? t("workspace.exportData.exportWithData") : t("workspace.exportData.exportSite")}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
