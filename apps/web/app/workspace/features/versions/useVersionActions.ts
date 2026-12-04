"use client";

import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { activatePreviewSnapshot, deletePreviewSnapshot, type PreviewSnapshot } from "@/lib/api";

/**
 * What the user can do with a saved version — open it, make it active, delete it, go back to the
 * active one. One implementation for the classic history dropdown and the new Versions panel.
 */
export function useVersionActions(input: {
    token: string | null;
    projectId: string;
    snapshots: PreviewSnapshot[];
    loadSnapshots: (token: string) => Promise<unknown>;
    setEditor: (artifacts: { html: string; css: string; js: string }) => void;
    setSelectedId: (id: string) => void;
    markPreviewRefreshing: () => void;
    notifyActivated: (label: string, message: string) => void;
}) {
    const { t } = useTranslation();
    const { token, projectId, snapshots, loadSnapshots, setEditor, setSelectedId, markPreviewRefreshing, notifyActivated } = input;

    const show = useCallback((snap: PreviewSnapshot | undefined) => {
        if (!snap) return;
        if (snap.artifacts) setEditor({ html: snap.artifacts.html ?? "", css: snap.artifacts.css ?? "", js: snap.artifacts.js ?? "" });
        setSelectedId(snap.id);
        markPreviewRefreshing();
    }, [setEditor, setSelectedId, markPreviewRefreshing]);

    const select = useCallback((id: string) => {
        const snap = snapshots.find((s) => s.id === id);
        if (snap?.artifacts) setEditor({ html: snap.artifacts.html ?? "", css: snap.artifacts.css ?? "", js: snap.artifacts.js ?? "" });
        setSelectedId(id);
        markPreviewRefreshing();
    }, [snapshots, setEditor, setSelectedId, markPreviewRefreshing]);

    const activate = useCallback(async (id: string) => {
        if (!token) return;
        try {
            await activatePreviewSnapshot(token, projectId, id);
            show(snapshots.find((s) => s.id === id) ?? ({ id } as PreviewSnapshot));
            await loadSnapshots(token);
            notifyActivated(t("workspace.notifications.snapshot.activatedLabel"), t("workspace.notifications.snapshot.activated"));
        } catch { /* silent, as before */ }
    }, [token, projectId, snapshots, show, loadSnapshots, notifyActivated, t]);

    const remove = useCallback(async (id: string) => {
        if (!token) return;
        await deletePreviewSnapshot(token, projectId, id);
        await loadSnapshots(token);
    }, [token, projectId, loadSnapshots]);

    const recover = useCallback(() => {
        show(snapshots.find((s) => s.isActive) ?? snapshots[0]);
    }, [snapshots, show]);

    return { select, activate, remove, recover };
}
