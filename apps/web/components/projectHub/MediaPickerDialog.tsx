"use client";

import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getToken } from "@/lib/token-store";
import type { ProjectAssetDto } from "@/lib/api";
import { HubMediaTab } from "./HubMediaTab";

interface MediaPickerDialogProps {
    projectId: string;
    open: boolean;
    onClose: () => void;
    onPick: (asset: ProjectAssetDto) => void;
}

/**
 * Picks a project asset for the element selected in the workspace edit mode. A picker, not project
 * management: the same library is managed in PROGETTO → MEDIA.
 */
export function MediaPickerDialog({ projectId, open, onClose, onPick }: MediaPickerDialogProps) {
    const { t } = useTranslation();
    const [token, setToken] = useState("");
    useEffect(() => { if (open) setToken(getToken() ?? ""); }, [open]);

    return (
        <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
            <DialogContent className="max-w-5xl w-[calc(100vw-2rem)] max-h-[85vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>{t("hub.mediaPicker.title")}</DialogTitle>
                    <DialogDescription>{t("hub.mediaPicker.description")}</DialogDescription>
                </DialogHeader>
                {token ? <HubMediaTab projectId={projectId} token={token} active={open} onPick={onPick} /> : null}
            </DialogContent>
        </Dialog>
    );
}
