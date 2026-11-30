"use client";

/**
 * Site data approval (D3b): a version reads data collections the project does not have yet (or
 * would widen). The owner sees each collection with its fields, chooses which fields the public
 * site may show and whether to import the version's example records, then approves; the publish
 * runs again. Nothing is created before this act.
 */
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ApproveSiteDataCollectionsInput, SiteDataApprovalRequiredDto } from "@andy-code-cat/contracts";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

type Choice = ApproveSiteDataCollectionsInput["collections"][number];

interface SiteDataApprovalDialogProps {
    required: SiteDataApprovalRequiredDto | null;
    busy: boolean;
    error: string | null;
    onClose: () => void;
    onApprove: (collections: Choice[]) => void;
}

function initialChoices(required: SiteDataApprovalRequiredDto | null): Choice[] {
    return (required?.collections ?? []).map((collection) => ({
        id: collection.id,
        publicFields: collection.fields.map((field) => field.id),
        importSeed: collection.change === "new" && collection.seedCount > 0,
    }));
}

export function SiteDataApprovalDialog({ required, busy, error, onClose, onApprove }: SiteDataApprovalDialogProps) {
    const { t } = useTranslation();
    const [choices, setChoices] = useState<Choice[]>(() => initialChoices(required));

    useEffect(() => { setChoices(initialChoices(required)); }, [required]);

    const update = (id: string, change: (choice: Choice) => Choice) =>
        setChoices((current) => current.map((choice) => (choice.id === id ? change(choice) : choice)));

    return (
        <Dialog open={required !== null} onOpenChange={(value) => !value && onClose()}>
            <DialogContent className="max-w-lg">
                <DialogHeader>
                    <DialogTitle>{t("workspace.siteData.approvalTitle")}</DialogTitle>
                    <DialogDescription>{t("workspace.siteData.approvalDescription")}</DialogDescription>
                </DialogHeader>

                <div className="space-y-3 text-sm max-h-[60vh] overflow-y-auto">
                    {(required?.collections ?? []).map((collection) => {
                        const choice = choices.find((item) => item.id === collection.id);
                        if (!choice) return null;
                        return (
                            <fieldset key={collection.id} className="rounded-md border border-border p-3 space-y-2">
                                <legend className="px-1 font-medium text-foreground">
                                    {collection.label} <span className="text-xs text-muted-foreground">({collection.id})</span>
                                </legend>
                                <p className="text-xs text-muted-foreground">{t(`workspace.siteData.change.${collection.change}`)}</p>
                                <p className="text-xs font-medium text-foreground">{t("workspace.siteData.publicFields")}</p>
                                <ul className="space-y-1">
                                    {collection.fields.map((field) => (
                                        <li key={field.id}>
                                            <label className="flex items-center gap-2 cursor-pointer">
                                                <input
                                                    type="checkbox"
                                                    checked={choice.publicFields.includes(field.id)}
                                                    onChange={(event) => update(collection.id, (current) => ({
                                                        ...current,
                                                        publicFields: event.target.checked
                                                            ? [...current.publicFields, field.id]
                                                            : current.publicFields.filter((id) => id !== field.id),
                                                    }))}
                                                />
                                                <span>{field.label}</span>
                                                <span className="text-xs text-muted-foreground">
                                                    {field.type}{field.collection ? ` → ${field.collection}` : ""}{collection.addedFields?.includes(field.id) ? ` · ${t("workspace.siteData.added")}` : ""}
                                                </span>
                                            </label>
                                        </li>
                                    ))}
                                </ul>
                                {collection.change === "new" && collection.seedCount > 0 ? (
                                    <label className="flex items-center gap-2 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={choice.importSeed}
                                            onChange={(event) => update(collection.id, (current) => ({ ...current, importSeed: event.target.checked }))}
                                        />
                                        <span>{t("workspace.siteData.importSeed", { count: collection.seedCount })}</span>
                                    </label>
                                ) : null}
                            </fieldset>
                        );
                    })}
                    {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
                </div>

                <DialogFooter>
                    <Button variant="ghost" onClick={onClose}>{t("workspace.siteData.cancel")}</Button>
                    <Button disabled={busy} onClick={() => onApprove(choices)}>{t("workspace.siteData.approveAndPublish")}</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
