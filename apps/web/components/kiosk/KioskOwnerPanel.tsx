"use client";

/**
 * The owner's kiosk screens (docs/specs/KIOSK_MODE.md §5.1, §5.6), kept minimal: create a kiosk and
 * set its address, pick the shelf from the owner's projects, set the guide project, pause it, show
 * the link as a QR code; and the editors, added by the e-mail of an existing account with their
 * monthly counts (one list for all the owner's kiosks).
 *
 * Every change is saved at once through the API, which re-checks it (ownership, publication, guide).
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { KIOSK_EDITOR_MONTHLY_MAX, KIOSK_MAX_ITEMS, kioskPath, type KioskDto, type KioskEditorDto } from "@andy-code-cat/contracts";
import { ArrowUp, Check, ChevronDown, ExternalLink, Pause, Play, Plus, Trash2, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
    DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { guideCandidates } from "@/lib/projectGuide";
import type { Project } from "@/lib/api/projects";
import {
    addKioskEditor, createKiosk, deleteKiosk, listKioskEditors, listMyKiosks, removeKioskEditor, updateKiosk, updateKioskEditor,
} from "@/lib/api/kiosks";
import { moveItemUp, toggleItem } from "@/lib/kiosk/kioskUi";
import { KioskQrCode } from "./KioskQrCode";

function errorText(error: unknown): string {
    if (error && typeof error === "object" && "userMessage" in error && typeof (error as { userMessage?: unknown }).userMessage === "string") {
        return (error as { userMessage: string }).userMessage;
    }
    return error instanceof Error ? error.message : String(error);
}

export function KioskOwnerPanel({ token, projects }: { token: string; projects: Project[] }) {
    const { t } = useTranslation();
    const [kiosks, setKiosks] = useState<KioskDto[] | null>(null);
    const [editors, setEditors] = useState<KioskEditorDto[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [slug, setSlug] = useState("");
    const [title, setTitle] = useState("");

    const load = useCallback(async () => {
        try {
            const [mine, granted] = await Promise.all([listMyKiosks(token), listKioskEditors(token)]);
            setKiosks(mine.kiosks);
            setEditors(granted.editors);
            setError(null);
        } catch (e) {
            setError(errorText(e));
        }
    }, [token]);

    useEffect(() => { void load(); }, [load]);

    const run = useCallback(async (action: () => Promise<unknown>): Promise<boolean> => {
        try {
            await action();
            setError(null);
            await load();
            return true;
        } catch (e) {
            setError(errorText(e));
            return false;
        }
    }, [load]);

    return (
        <div className="flex flex-col gap-8">
            {error ? <p className="rounded-md border border-solid border-destructive bg-surface px-3 py-2 text-label text-destructive" role="alert">{error}</p> : null}

            <section className="flex flex-col gap-3">
                <h2 className="text-title font-semibold">{t("kiosk.owner.newTitle")}</h2>
                <form
                    className="flex flex-wrap items-end gap-3"
                    onSubmit={(event) => {
                        event.preventDefault();
                        void run(async () => {
                            await createKiosk(token, { slug: slug.trim(), title: title.trim() });
                            setSlug("");
                            setTitle("");
                        });
                    }}
                >
                    <div className="flex min-w-[12rem] flex-1 flex-col gap-1.5">
                        <Label htmlFor="kiosk-title">{t("kiosk.owner.title")}</Label>
                        <Input id="kiosk-title" value={title} maxLength={80} onChange={(event) => setTitle(event.target.value)} placeholder={t("kiosk.owner.titlePlaceholder")} />
                    </div>
                    <div className="flex min-w-[12rem] flex-1 flex-col gap-1.5">
                        <Label htmlFor="kiosk-slug">{t("kiosk.owner.address")}</Label>
                        <Input id="kiosk-slug" value={slug} maxLength={63} onChange={(event) => setSlug(event.target.value.toLowerCase())} placeholder="fiera-2026" />
                    </div>
                    <Button type="submit" disabled={!slug.trim() || !title.trim()} className="gap-1.5">
                        <Plus className="h-4 w-4" />
                        {t("kiosk.owner.create")}
                    </Button>
                </form>
                <p className="text-caption text-faint">{t("kiosk.owner.addressHint")}</p>
            </section>

            {kiosks === null ? <p className="text-body text-muted-strong">{t("kiosk.loading")}</p> : null}
            {kiosks?.map((kiosk) => (
                <KioskCard key={kiosk.id} kiosk={kiosk} projects={projects} onChange={(input) => run(() => updateKiosk(token, kiosk.id, input))}
                    onDelete={() => {
                        if (window.confirm(t("kiosk.owner.deleteConfirm", { title: kiosk.title }))) void run(() => deleteKiosk(token, kiosk.id));
                    }} />
            ))}

            <EditorsSection editors={editors}
                onAdd={(input) => run(() => addKioskEditor(token, input))}
                onUpdate={(editor, input) => run(() => updateKioskEditor(token, editor.userId, input))}
                onRemove={(editor) => {
                    if (window.confirm(t("kiosk.owner.removeEditorConfirm", { email: editor.email }))) void run(() => removeKioskEditor(token, editor.userId));
                }} />
        </div>
    );
}

function KioskCard(props: {
    kiosk: KioskDto;
    projects: Project[];
    onChange: (input: { title?: string; itemIds?: string[]; guideProjectId?: string | null; status?: "active" | "paused" }) => void;
    onDelete: () => void;
}) {
    const { t } = useTranslation();
    const { kiosk, projects, onChange, onDelete } = props;
    const [origin, setOrigin] = useState("");
    useEffect(() => { setOrigin(window.location.origin); }, []);
    const link = origin ? `${origin}${kioskPath(kiosk.slug)}` : kioskPath(kiosk.slug);
    const byId = useMemo(() => new Map(projects.map((project) => [project.id, project])), [projects]);
    const guides = useMemo(() => guideCandidates(projects), [projects]);
    const guide = kiosk.guideProjectId ? byId.get(kiosk.guideProjectId) : undefined;
    const offShelf = projects.filter((project) => !kiosk.itemIds.includes(project.id));

    return (
        <section className="flex flex-col gap-4 rounded-2xl border border-solid border-border bg-surface p-5">
            <header className="flex flex-wrap items-start gap-4">
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex items-center gap-2">
                        <h2 className="truncate text-title font-semibold">{kiosk.title}</h2>
                        <Badge variant={kiosk.status === "active" ? "default" : "secondary"}>{t(`kiosk.status.${kiosk.status}`)}</Badge>
                    </div>
                    <a href={kioskPath(kiosk.slug)} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 truncate text-label text-primary">
                        {link}
                        <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                    </a>
                    <div className="mt-2 flex flex-wrap gap-2">
                        <Button type="button" size="sm" variant="outline" className="gap-1.5"
                            onClick={() => onChange({ status: kiosk.status === "active" ? "paused" : "active" })}>
                            {kiosk.status === "active" ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                            {kiosk.status === "active" ? t("kiosk.owner.pause") : t("kiosk.owner.resume")}
                        </Button>
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button type="button" size="sm" variant="outline" className="gap-1.5">
                                    {t("kiosk.owner.guide")}: {guide?.name ?? t("kiosk.owner.noGuide")}
                                    <ChevronDown className="h-3.5 w-3.5" />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="start" className="max-h-72 w-64 overflow-y-auto">
                                <DropdownMenuItem onSelect={() => onChange({ guideProjectId: null })}>{t("kiosk.owner.noGuide")}</DropdownMenuItem>
                                {guides.map((candidate) => (
                                    <DropdownMenuItem key={candidate.id} className="gap-2" onSelect={() => onChange({ guideProjectId: candidate.id })}>
                                        <span className="flex-1 truncate">{candidate.name}</span>
                                        {candidate.id === kiosk.guideProjectId ? <Check className="h-4 w-4 text-primary" /> : null}
                                    </DropdownMenuItem>
                                ))}
                            </DropdownMenuContent>
                        </DropdownMenu>
                        <Button type="button" size="sm" variant="ghost" className="gap-1.5 text-destructive" onClick={onDelete}>
                            <Trash2 className="h-3.5 w-3.5" />
                            {t("kiosk.owner.delete")}
                        </Button>
                    </div>
                    <p className="mt-1 text-caption text-faint">{t("kiosk.owner.guideHint")}</p>
                </div>
                <KioskQrCode link={link} fileName={`kiosk-${kiosk.slug}`} />
            </header>

            <div className="flex flex-col gap-2">
                <h3 className="text-title-sm font-semibold">{t("kiosk.owner.shelf", { count: kiosk.itemIds.length, max: KIOSK_MAX_ITEMS })}</h3>
                <p className="text-caption text-faint">{t("kiosk.owner.shelfHint")}</p>
                <ol className="flex flex-col gap-1">
                    {kiosk.itemIds.map((id, index) => {
                        const project = byId.get(id);
                        return (
                            <li key={id} className="flex items-center gap-2 rounded-md bg-surface-2 px-3 py-1.5 text-label">
                                <span className="w-6 text-faint">{index + 1}</span>
                                <span className="flex-1 truncate">{project?.name ?? t("kiosk.owner.missingProject")}</span>
                                {project && !project.publishedUrl ? <Badge variant="secondary">{t("kiosk.owner.notPublished")}</Badge> : null}
                                <Button type="button" size="icon-sm" variant="ghost" aria-label={t("kiosk.owner.moveUp")} disabled={index === 0}
                                    onClick={() => onChange({ itemIds: moveItemUp(kiosk.itemIds, index) })}>
                                    <ArrowUp className="h-3.5 w-3.5" />
                                </Button>
                                <Button type="button" size="icon-sm" variant="ghost" aria-label={t("kiosk.owner.removeItem")}
                                    onClick={() => onChange({ itemIds: toggleItem(kiosk.itemIds, id) })}>
                                    <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                            </li>
                        );
                    })}
                </ol>
                {offShelf.length && kiosk.itemIds.length < KIOSK_MAX_ITEMS ? (
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button type="button" size="sm" variant="outline" className="gap-1.5 self-start">
                                <Plus className="h-3.5 w-3.5" />
                                {t("kiosk.owner.addItem")}
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" className="max-h-80 w-72 overflow-y-auto">
                            {offShelf.map((project) => (
                                <DropdownMenuItem key={project.id} className="gap-2" onSelect={() => onChange({ itemIds: toggleItem(kiosk.itemIds, project.id) })}>
                                    <span className="flex-1 truncate">{project.name}</span>
                                    {!project.publishedUrl ? <span className="text-caption text-faint">{t("kiosk.owner.notPublished")}</span> : null}
                                </DropdownMenuItem>
                            ))}
                        </DropdownMenuContent>
                    </DropdownMenu>
                ) : null}
            </div>
        </section>
    );
}

function EditorsSection(props: {
    editors: KioskEditorDto[];
    onAdd: (input: { email: string; monthlyCreations: number; monthlyImprovements: number }) => Promise<boolean>;
    onUpdate: (editor: KioskEditorDto, input: { monthlyCreations: number; monthlyImprovements: number }) => void;
    onRemove: (editor: KioskEditorDto) => void;
}) {
    const { t } = useTranslation();
    const { editors, onAdd, onUpdate, onRemove } = props;
    const [email, setEmail] = useState("");
    const [creations, setCreations] = useState(5);
    const clamp = (value: number) => Math.max(0, Math.min(KIOSK_EDITOR_MONTHLY_MAX, Math.round(Number.isFinite(value) ? value : 0)));

    return (
        <section className="flex flex-col gap-3">
            <h2 className="text-title font-semibold">{t("kiosk.owner.editorsTitle")}</h2>
            <p className="text-caption text-faint">{t("kiosk.owner.editorsHint")}</p>
            <form
                className="flex flex-wrap items-end gap-3"
                onSubmit={(event) => {
                    event.preventDefault();
                    // "Migliora" is not offered yet: the improvement count stays 0 (KIOSK_MODE.md §11).
                    void onAdd({ email: email.trim(), monthlyCreations: clamp(creations), monthlyImprovements: 0 }).then((ok) => { if (ok) setEmail(""); });
                }}
            >
                <div className="flex min-w-[14rem] flex-1 flex-col gap-1.5">
                    <Label htmlFor="kiosk-editor-email">{t("kiosk.owner.editorEmail")}</Label>
                    <Input id="kiosk-editor-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="nome@esempio.it" />
                </div>
                <div className="flex w-36 flex-col gap-1.5">
                    <Label htmlFor="kiosk-editor-creations">{t("kiosk.owner.monthlyCreations")}</Label>
                    <Input id="kiosk-editor-creations" type="number" min={0} max={KIOSK_EDITOR_MONTHLY_MAX} value={creations}
                        onChange={(event) => setCreations(clamp(Number(event.target.value)))} />
                </div>
                <Button type="submit" disabled={!email.includes("@")} className="gap-1.5">
                    <UserPlus className="h-4 w-4" />
                    {t("kiosk.owner.addEditor")}
                </Button>
            </form>
            {editors.length ? (
                <ul className="flex flex-col gap-1">
                    {editors.map((editor) => (
                        <li key={editor.userId} className={cn("flex flex-wrap items-center gap-3 rounded-md bg-surface-2 px-3 py-2 text-label")}>
                            <span className="min-w-0 flex-1 truncate">{editor.email}</span>
                            <span className="text-muted-strong">{t("kiosk.owner.usage", { used: editor.usage.creations, limit: editor.monthlyCreations })}</span>
                            <Input aria-label={t("kiosk.owner.monthlyCreations")} type="number" min={0} max={KIOSK_EDITOR_MONTHLY_MAX} defaultValue={editor.monthlyCreations}
                                className="h-8 w-20"
                                onBlur={(event) => {
                                    const value = clamp(Number(event.target.value));
                                    if (value !== editor.monthlyCreations) onUpdate(editor, { monthlyCreations: value, monthlyImprovements: editor.monthlyImprovements });
                                }} />
                            <Button type="button" size="icon-sm" variant="ghost" aria-label={t("kiosk.owner.removeEditor")} onClick={() => onRemove(editor)}>
                                <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                        </li>
                    ))}
                </ul>
            ) : <p className="text-label text-muted-strong">{t("kiosk.owner.noEditors")}</p>}
        </section>
    );
}
