"use client";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Eye, ShieldCheck } from "lucide-react";
import { getToken } from "@/lib/token-store";
import { adminGetProjectSnapshot, type AdminSnapshotSummaryDto } from "@/lib/api/admin";
import { buildPreviewDoc } from "@/lib/preview/buildPreviewDoc";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface ProjectVersionsPanelProps {
    projectId: string;
    snapshots: AdminSnapshotSummaryDto[];
    loading?: boolean;
}

type InspectStep = { snapshotId: string; stage: "reason" } | { snapshotId: string; stage: "preview" };

/**
 * A project's content as its owner sees it, for the superadmin — published or not.
 *
 * Listing versions shows dates only. Opening one shows another user's content, so it is a
 * deliberate step: the superadmin may say why (optional), and the server records who looked, at
 * what, and that reason in the admin audit log before the content is returned. The render runs in
 * a sandboxed frame without the app's origin, so the project's code cannot reach the session.
 */
export default function ProjectVersionsPanel({ projectId, snapshots, loading = false }: ProjectVersionsPanelProps) {
    const { t } = useTranslation();
    const [step, setStep] = useState<InspectStep | null>(null);
    const [reason, setReason] = useState("");
    const [previewDoc, setPreviewDoc] = useState<string | null>(null);
    const [previewError, setPreviewError] = useState<string | null>(null);
    const [previewLoading, setPreviewLoading] = useState(false);
    const active = snapshots.find((snapshot) => snapshot.isActive);

    function askReason(snapshotId: string) {
        setReason("");
        setPreviewDoc(null);
        setPreviewError(null);
        setStep({ snapshotId, stage: "reason" });
    }

    async function inspect(snapshotId: string) {
        setStep({ snapshotId, stage: "preview" });
        const token = getToken();
        if (!token) {
            setPreviewError(t("adminPages.projects.versions.notAuthenticated"));
            return;
        }
        setPreviewLoading(true);
        try {
            const { snapshot } = await adminGetProjectSnapshot(token, projectId, snapshotId, reason);
            setPreviewDoc(buildPreviewDoc(snapshot.artifacts.html, snapshot.artifacts.css, snapshot.artifacts.js).doc);
        } catch (err: unknown) {
            setPreviewError(err instanceof Error ? err.message : t("adminPages.projects.versions.loadFailed"));
        } finally {
            setPreviewLoading(false);
        }
    }

    function close() {
        setStep(null);
        setPreviewDoc(null);
        setPreviewError(null);
    }

    return (
        <>
            <Card>
                <CardHeader className="pb-2">
                    <CardTitle className="text-sm">{t("adminPages.projects.versions.title")}</CardTitle>
                    <p className="mb-0 text-xs text-muted-foreground">
                        {t("adminPages.projects.versions.hint")}
                    </p>
                </CardHeader>
                <CardContent className="space-y-3">
                    {loading ? (
                        <p className="text-sm text-muted-foreground">{t("adminPages.common.loading")}</p>
                    ) : snapshots.length === 0 ? (
                        <p className="text-sm text-muted-foreground">{t("adminPages.projects.versions.empty")}</p>
                    ) : (
                        <>
                            {active && (
                                <Button className="w-full gap-2" onClick={() => askReason(active.id)}>
                                    <Eye className="size-4" />
                                    {t("adminPages.projects.versions.inspectActive")}
                                </Button>
                            )}
                            <ol className="m-0 list-none space-y-2 p-0">
                                {snapshots.map((s) => (
                                    <li
                                        key={s.id}
                                        className="flex items-center justify-between gap-3 rounded-md border border-border bg-muted/20 p-3 text-sm"
                                    >
                                        <div className="min-w-0">
                                            <div className="flex items-center gap-2">
                                                {typeof s.versionNumber === "number" && <span className="font-mono text-xs font-semibold text-foreground">v{s.versionNumber}</span>}
                                                {s.isActive && <Badge variant="success" className="text-[10px] uppercase">{t("adminPages.projects.versions.active")}</Badge>}
                                                <span className="truncate font-mono text-xs text-muted-foreground">{s.id}</span>
                                            </div>
                                            <p className="mb-0 mt-1 text-xs text-muted-foreground">
                                                {new Date(s.createdAt).toLocaleString()}
                                                {s.activatedAt ? t("adminPages.projects.versions.activated", { date: new Date(s.activatedAt).toLocaleString() }) : ""}
                                            </p>
                                        </div>
                                        <Button variant="outline" size="sm" onClick={() => askReason(s.id)}>
                                            {t("adminPages.projects.versions.inspect")}
                                        </Button>
                                    </li>
                                ))}
                            </ol>
                        </>
                    )}
                </CardContent>
            </Card>

            <Dialog open={step?.stage === "reason"} onOpenChange={(open) => !open && close()}>
                <DialogContent className="max-w-md">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2">
                            <ShieldCheck className="size-4 text-primary" />
                            {t("adminPages.projects.versions.reasonTitle")}
                        </DialogTitle>
                        <DialogDescription>
                            {t("adminPages.projects.versions.reasonDesc")}
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-1.5">
                        <Label htmlFor="inspect-reason">{t("adminPages.projects.versions.reason")}</Label>
                        <Input
                            id="inspect-reason"
                            value={reason}
                            maxLength={500}
                            placeholder={t("adminPages.projects.versions.reasonPlaceholder")}
                            onChange={(event) => setReason(event.target.value)}
                            onKeyDown={(event) => {
                                if (event.key === "Enter" && step) void inspect(step.snapshotId);
                            }}
                            autoFocus
                        />
                        <p className="mb-0 text-xs text-muted-foreground">{t("adminPages.projects.versions.reasonHint")}</p>
                    </div>
                    <DialogFooter>
                        <Button variant="ghost" onClick={close}>{t("adminPages.common.cancel")}</Button>
                        <Button onClick={() => step && void inspect(step.snapshotId)}>{t("adminPages.projects.versions.openContent")}</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <Dialog open={step?.stage === "preview"} onOpenChange={(open) => !open && close()}>
                <DialogContent className="flex h-[85vh] max-w-5xl flex-col">
                    <DialogHeader>
                        <DialogTitle>{t("adminPages.projects.versions.previewTitle")}</DialogTitle>
                        <DialogDescription>
                            {t("adminPages.projects.versions.previewDesc")}
                            {reason.trim() ? t("adminPages.projects.versions.previewReason", { reason: reason.trim() }) : ""}.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="min-h-0 flex-1 overflow-hidden rounded-md border border-border bg-white">
                        {previewLoading ? (
                            <div className="flex h-full items-center justify-center text-sm text-muted-foreground">{t("adminPages.common.loading")}</div>
                        ) : previewError ? (
                            <div className="flex h-full items-center justify-center text-sm text-destructive">{previewError}</div>
                        ) : previewDoc ? (
                            <iframe
                                title={t("adminPages.projects.versions.previewTitle")}
                                srcDoc={previewDoc}
                                sandbox="allow-scripts"
                                className="h-full w-full border-0"
                            />
                        ) : null}
                    </div>
                </DialogContent>
            </Dialog>
        </>
    );
}
