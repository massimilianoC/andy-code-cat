"use client";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Plus } from "lucide-react";
import { KIOSK_MAX_PER_OWNER, KIOSK_TITLE_MAX_CHARS, SLUG_MAX_CHARS, type KioskDto } from "@andy-code-cat/contracts";
import type { Project } from "@/lib/api/projects";
import { createKiosk } from "@/lib/api/kiosks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { KioskCard, NewKioskCard } from "./KioskCard";
import { kioskErrorText } from "./kioskErrors";

/**
 * The dashboard's Kiosk tab (KIOSK_MODE.md §12.1.3): Arcade first, then the other kiosks, and the
 * "Nuovo kiosk" placeholder card. One height for every card (grid rows of equal size).
 */
export function KioskTab({ kiosks, projects, onOpen, onCreate }: { kiosks: KioskDto[] | null; projects: Project[]; onOpen: (kiosk: KioskDto) => void; onCreate: () => void }) {
    const { t } = useTranslation();
    return (
        <div className="flex flex-col gap-5">
            <p className="m-0 max-w-3xl text-body text-muted-strong">{t("kioskHub.tab.lead")}</p>
            {kiosks === null ? (
                <p className="text-body text-muted-strong">{t("kioskHub.loading")}</p>
            ) : (
                <div className="grid auto-rows-fr grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {kiosks.map((kiosk) => <KioskCard key={kiosk.id} kiosk={kiosk} projects={projects} onOpen={onOpen} />)}
                    <NewKioskCard onCreate={onCreate} disabled={kiosks.length >= KIOSK_MAX_PER_OWNER} />
                </div>
            )}
        </div>
    );
}

/** "Nuovo kiosk": a title and an address, as before; the rest is set in its Kiosk Hub. */
export function KioskCreateDialog({ open, token, onOpenChange, onCreated }: { open: boolean; token: string; onOpenChange: (open: boolean) => void; onCreated: (kiosk: KioskDto) => void }) {
    const { t } = useTranslation();
    const [title, setTitle] = useState("");
    const [slug, setSlug] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    useEffect(() => {
        if (!open) return;
        setTitle("");
        setSlug("");
        setError(null);
    }, [open]);

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-md">
                <DialogHeader>
                    <DialogTitle>{t("kioskHub.new.title")}</DialogTitle>
                    <DialogDescription>{t("kioskHub.new.hint")}</DialogDescription>
                </DialogHeader>
                <form
                    className="flex flex-col gap-3"
                    onSubmit={(event) => {
                        event.preventDefault();
                        setBusy(true);
                        setError(null);
                        createKiosk(token, { title: title.trim(), slug: slug.trim() })
                            .then(({ kiosk }) => onCreated(kiosk))
                            .catch((e: unknown) => setError(kioskErrorText(e, t)))
                            .finally(() => setBusy(false));
                    }}
                >
                    <div className="flex flex-col gap-1.5">
                        <Label htmlFor="kiosk-new-title">{t("kioskHub.info.name")}</Label>
                        <Input id="kiosk-new-title" autoFocus value={title} maxLength={KIOSK_TITLE_MAX_CHARS} placeholder={t("kioskHub.new.titlePlaceholder")} onChange={(event) => setTitle(event.target.value)} />
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <Label htmlFor="kiosk-new-slug">{t("kioskHub.info.address")}</Label>
                        <div className="flex items-center gap-1.5">
                            <span className="text-label text-faint">/k/</span>
                            <Input id="kiosk-new-slug" value={slug} maxLength={SLUG_MAX_CHARS} placeholder="fiera-2026" onChange={(event) => setSlug(event.target.value.toLowerCase())} />
                        </div>
                        <p className="m-0 text-caption text-faint">{t("kioskHub.info.addressHint")}</p>
                    </div>
                    {error ? <p role="alert" className="m-0 text-label text-destructive">{error}</p> : null}
                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>{t("kioskHub.cancel")}</Button>
                        <Button type="submit" disabled={busy || !title.trim() || !slug.trim()} className="gap-1.5">
                            <Plus className="h-4 w-4" />
                            {t("kioskHub.new.create")}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
