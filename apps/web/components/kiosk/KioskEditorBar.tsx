"use client";

/**
 * The editor's bar on a kiosk (docs/specs/KIOSK_MODE.md §4, §5.5): "Nuovo gioco" for the owner and
 * the editors the owner added, with the editor's monthly count and the progress of their runs.
 *
 * The prompt is the Arcade's own (kioskGamePrompt): the same text an Arcade player would send,
 * through the same background Vibe run on the server (no prompt is assembled anywhere else).
 */

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { BACKGROUND_RUN_TERMINAL_STATUSES, type KioskViewerDto } from "@andy-code-cat/contracts";
import { Dice5, Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { KIOSK_IDEA_MAX_CHARS as IDEA_MAX_CHARS, kioskGamePrompt, runStatusKey } from "@/lib/kiosk/kioskUi";

export function KioskEditorBar(props: {
    viewer: KioskViewerDto;
    busy: boolean;
    error: string | null;
    onCreate: (prompt: string) => void;
}) {
    const { t } = useTranslation();
    const { viewer, busy, error, onCreate } = props;
    const [idea, setIdea] = useState("");
    const quota = viewer.quota?.creations;
    const exhausted = quota ? quota.used >= quota.limit : false;
    const running = viewer.runs.filter((run) => !(BACKGROUND_RUN_TERMINAL_STATUSES as readonly string[]).includes(run.status));

    return (
        <section className="rounded-2xl border border-solid border-border bg-surface p-4" aria-label={t("kiosk.editor.title")}>
            <div className="flex flex-wrap items-end gap-3">
                <div className="flex min-w-[16rem] flex-1 flex-col gap-1.5">
                    <Label htmlFor="kiosk-idea" className="text-label text-muted-strong">{t("kiosk.editor.idea")}</Label>
                    <Input
                        id="kiosk-idea"
                        value={idea}
                        maxLength={IDEA_MAX_CHARS}
                        placeholder={t("kiosk.editor.ideaPlaceholder")}
                        onChange={(event) => setIdea(event.target.value)}
                        disabled={busy || exhausted}
                    />
                </div>
                <Button type="button" disabled={busy || exhausted} onClick={() => onCreate(kioskGamePrompt(idea))} className="gap-2">
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : idea.trim() ? <Sparkles className="h-4 w-4" /> : <Dice5 className="h-4 w-4" />}
                    {t("kiosk.editor.create")}
                </Button>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-label text-muted-strong">
                {quota ? <span>{t("kiosk.editor.quota", { used: quota.used, limit: quota.limit })}</span> : <span>{t("kiosk.editor.ownerNoLimit")}</span>}
                {running.length ? <span>{t("kiosk.editor.running", { count: running.length })}</span> : null}
                {exhausted ? <span className="text-warning">{t("kiosk.editor.exhausted")}</span> : null}
            </div>
            {error ? <p className="mt-2 text-label text-destructive" role="alert">{error}</p> : null}
            {viewer.runs.length ? (
                <ul className="mt-3 flex flex-col gap-1 text-label">
                    {viewer.runs.slice(0, 5).map((run) => (
                        <li key={run.id} className="flex items-center gap-2">
                            <span className="flex-1 truncate text-foreground">{run.projectName ?? t("kiosk.editor.untitled")}</span>
                            <span className={run.status === "failed" ? "text-destructive" : run.status === "done" ? "text-success" : "text-muted-strong"}>
                                {t(`kiosk.runStatus.${runStatusKey(run.status)}`)}
                            </span>
                        </li>
                    ))}
                </ul>
            ) : null}
            <p className="mt-3 text-caption text-faint">{t("kiosk.editor.hint")}</p>
        </section>
    );
}
