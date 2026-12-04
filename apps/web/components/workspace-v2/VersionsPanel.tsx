"use client";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Eye, Globe, Loader2, RotateCcw, Trash2, Zap } from "lucide-react";
import type { PreviewSnapshot } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface VersionsPanelProps {
    snapshots: PreviewSnapshot[];
    /** Version number of each snapshot (buildVersionIndex), shared with the rest of the workspace. */
    numbers: Map<string, number>;
    selectedId: string | null;
    liveSnapshotId: string | null;
    loading: boolean;
    onSelect: (id: string) => void;
    onActivate: (id: string) => Promise<void>;
    onDelete: (id: string) => Promise<void>;
    onRecover: () => void;
}

/**
 * The version history as a side panel (mockup: rail → Versioni): every saved version with its
 * number, time and badges (attiva, online, in visione); open, make active, delete with confirm.
 */
export function VersionsPanel(props: VersionsPanelProps) {
    const { t, i18n } = useTranslation();
    const [confirmId, setConfirmId] = useState<string | null>(null);
    const [busyId, setBusyId] = useState<string | null>(null);
    const active = props.snapshots.find((s) => s.isActive) ?? null;
    const viewingOther = Boolean(active && props.selectedId && props.selectedId !== active.id);
    const fmt = (iso: string) => new Date(iso).toLocaleString(i18n.language || undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    const vOf = (id: string) => props.numbers.get(id);

    return (
        <div className="ws-versions flex min-h-0 flex-1 flex-col gap-2">
            <div className="flex items-center gap-2 px-1">
                <span className="text-label font-semibold uppercase tracking-wide text-muted-strong">
                    {t("workspaceV2.versions.title")} · {props.snapshots.length}
                </span>
                {viewingOther ? (
                    <Button type="button" size="xs" variant="ghost" className="ml-auto bg-transparent" onClick={props.onRecover}>
                        <RotateCcw className="h-3.5 w-3.5" />
                        {t("workspaceV2.versions.backToActive")}
                    </Button>
                ) : null}
            </div>
            {props.liveSnapshotId ? (
                <p className="m-0 flex items-center gap-1.5 px-1 text-caption text-muted-strong">
                    <Globe className="h-3.5 w-3.5 text-success" />
                    {t("workspaceV2.versions.liveLine", { live: vOf(props.liveSnapshotId) ?? "?", current: active ? vOf(active.id) ?? "?" : "?" })}
                </p>
            ) : null}
            <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1">
                {props.loading && props.snapshots.length === 0 ? (
                    <p className="flex items-center gap-2 p-3 text-label text-faint"><Loader2 className="h-4 w-4 animate-spin" />{t("workspaceV2.versions.loading")}</p>
                ) : null}
                {!props.loading && props.snapshots.length === 0 ? (
                    <p className="m-0 p-3 text-label text-faint">{t("workspaceV2.versions.empty")}</p>
                ) : null}
                {props.snapshots.map((snap) => {
                    const n = vOf(snap.id);
                    const isSelected = props.selectedId === snap.id;
                    const isLive = props.liveSnapshotId === snap.id;
                    const empty = !snap.artifacts?.html;
                    return (
                        <div
                            key={snap.id}
                            className={cn(
                                "group rounded-lg border border-solid p-2.5 transition-colors",
                                isSelected ? "border-primary/60 bg-primary/10" : "border-border bg-surface hover:border-border-strong",
                            )}
                        >
                            <div className="flex items-center gap-2.5">
                                <span className="flex h-9 w-12 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-section-media/40 to-section-arcade/40 text-label font-semibold">
                                    v{n ?? "?"}
                                </span>
                                <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-1">
                                        {snap.isActive ? <span className="rounded-full bg-primary/20 px-1.5 text-caption text-primary">{t("workspaceV2.versions.active")}</span> : null}
                                        {isLive ? <span className="rounded-full bg-success/15 px-1.5 text-caption text-success">{t("workspaceV2.versions.online")}</span> : null}
                                        {isSelected && !snap.isActive ? <span className="rounded-full bg-surface-3 px-1.5 text-caption text-muted-strong">{t("workspaceV2.versions.viewing")}</span> : null}
                                        {empty ? <span className="rounded-full bg-warning/15 px-1.5 text-caption text-warning">{t("workspaceV2.versions.empty1")}</span> : null}
                                    </div>
                                    <div className="mt-0.5 text-caption text-faint">{fmt(snap.createdAt)}</div>
                                </div>
                            </div>
                            {confirmId === snap.id ? (
                                <div className="mt-2 flex items-center gap-1.5 rounded-md bg-destructive/10 p-2 text-caption">
                                    <span className="flex-1 text-destructive">{t("workspaceV2.versions.confirmDelete", { v: n ?? "?" })}</span>
                                    <Button type="button" size="xs" variant="ghost" className="bg-transparent" onClick={() => setConfirmId(null)}>{t("workspaceV2.versions.cancel")}</Button>
                                    <Button
                                        type="button"
                                        size="xs"
                                        variant="destructive"
                                        disabled={busyId === snap.id}
                                        onClick={async () => { setBusyId(snap.id); await props.onDelete(snap.id); setBusyId(null); setConfirmId(null); }}
                                    >
                                        {t("workspaceV2.versions.delete")}
                                    </Button>
                                </div>
                            ) : (
                                <div className="mt-2 flex items-center gap-1">
                                    <Button type="button" size="xs" variant="ghost" className="bg-transparent" disabled={isSelected} onClick={() => props.onSelect(snap.id)}>
                                        <Eye className="h-3.5 w-3.5" />{t("workspaceV2.versions.open")}
                                    </Button>
                                    {!snap.isActive ? (
                                        <Button
                                            type="button"
                                            size="xs"
                                            variant="ghost"
                                            className="bg-transparent"
                                            disabled={busyId === snap.id}
                                            onClick={async () => { setBusyId(snap.id); await props.onActivate(snap.id); setBusyId(null); }}
                                        >
                                            <Zap className="h-3.5 w-3.5" />{t("workspaceV2.versions.activate")}
                                        </Button>
                                    ) : null}
                                    {!snap.isActive && !isLive ? (
                                        <Button type="button" size="icon-sm" variant="ghost" className="ml-auto h-7 w-7 bg-transparent text-faint hover:text-destructive" title={t("workspaceV2.versions.delete")} onClick={() => setConfirmId(snap.id)}>
                                            <Trash2 className="h-3.5 w-3.5" />
                                        </Button>
                                    ) : null}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
        </div>
    );
}
