"use client";

import { Suspense, useEffect, useCallback, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslation } from "react-i18next";
import { getToken } from "@/lib/token-store";
import { resolvePublicSiteAddress } from "@/app/workspace/features/header/publishUrl";
import {
    adminListProjects,
    adminDeleteProject,
    adminBlockDeployment,
    getAdminProjectAiAnalytics,
    adminListProjectSnapshots,
    type AdminProjectDto,
    type AdminSnapshotSummaryDto,
} from "@/lib/api/admin";
import type { AiUsageAnalyticsDto } from "@/lib/api/assets";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
    DialogFooter,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import AiUsageSummaryPanel from "@/components/AiUsageSummaryPanel";
import ProjectVersionsPanel from "@/components/admin/ProjectVersionsPanel";
import { AdminTabs } from "@/components/admin/AdminUi";
import { AdminHeader } from "@/components/admin-v2/AdminHeader";
import { useAdminV2 } from "@/components/admin-v2/AdminV2Context";
import { useCloseOnEscape } from "@/components/admin-v2/useCloseOnEscape";

type ConfirmAction = "delete-project" | "block-deployment" | "unblock-deployment";

interface ConfirmState {
    action: ConfirmAction;
    projectId: string;
    publishId?: string;
}

type SidebarTab = "overview" | "ai" | "deployment" | "versions" | "danger";

const SIDEBAR_TABS: { id: SidebarTab; label: string }[] = [
    { id: "overview", label: "Overview" },
    { id: "versions", label: "Content" },
    { id: "ai", label: "AI usage" },
    { id: "deployment", label: "Site" },
    { id: "danger", label: "Danger zone" },
];

export default function AdminProjectsPage() {
    return (
        <Suspense fallback={null}>
            <AdminProjectsContent />
        </Suspense>
    );
}

function AdminProjectsContent() {
    const { t } = useTranslation();
    const router = useRouter();
    const searchParams = useSearchParams();
    // Linked from a user in the Users section: the projects of that owner only.
    const ownerId = searchParams?.get("ownerId") ?? undefined;
    const ownerEmail = searchParams?.get("ownerEmail") ?? undefined;
    const [projects, setProjects] = useState<AdminProjectDto[]>([]);
    const [total, setTotal] = useState(0);
    const [page, setPage] = useState(1);
    const [search, setSearch] = useState("");
    const [draftSearch, setDraftSearch] = useState("");
    const [loading, setLoading] = useState(false);
    const [fetchError, setFetchError] = useState<string | null>(null);
    const [selectedProject, setSelectedProject] = useState<AdminProjectDto | null>(null);
    const [sidebarTab, setSidebarTab] = useState<SidebarTab>("overview");
    const [actionMessage, setActionMessage] = useState<string | null>(null);
    const [projectAiAnalytics, setProjectAiAnalytics] = useState<AiUsageAnalyticsDto | null>(null);
    const [loadingProjectAiAnalytics, setLoadingProjectAiAnalytics] = useState(false);
    const [projectSnapshots, setProjectSnapshots] = useState<AdminSnapshotSummaryDto[]>([]);
    const [loadingProjectSnapshots, setLoadingProjectSnapshots] = useState(false);
    const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
    const [actionInFlight, setActionInFlight] = useState(false);

    const limit = 20;

    const fetchProjects = useCallback(
        async (p: number, s: string) => {
            const token = getToken();
            if (!token) { router.replace("/login"); return; }
            setLoading(true);
            setFetchError(null);
            try {
                const result = await adminListProjects(token, { page: p, limit, search: s || undefined, ownerId });
                setProjects(result.projects);
                setTotal(result.total);
            } catch (err: unknown) {
                setFetchError(err instanceof Error ? err.message : t("adminPages.projects.loadFailed"));
            } finally {
                setLoading(false);
            }
        },
        [router, ownerId],
    );

    useEffect(() => {
        fetchProjects(page, search);
    }, [page, search, fetchProjects]);

    function applySearch() {
        setPage(1);
        setSearch(draftSearch);
    }

    function openConfirm(state: ConfirmState) {
        setConfirmState(state);
        setActionMessage(null);
    }

    function selectProject(p: AdminProjectDto) {
        setSelectedProject(p);
        setActionMessage(null);
        setSidebarTab("overview");
    }

    async function executeConfirmedAction() {
        if (!confirmState) return;
        const token = getToken();
        if (!token) return;
        setActionInFlight(true);
        try {
            if (confirmState.action === "delete-project") {
                await adminDeleteProject(token, confirmState.projectId);
                setActionMessage(t("adminPages.projects.msg.deleted"));
                setSelectedProject(null);
            } else if (confirmState.action === "block-deployment" && confirmState.publishId) {
                await adminBlockDeployment(token, confirmState.publishId, true);
                setActionMessage(t("adminPages.projects.msg.blocked"));
            } else if (confirmState.action === "unblock-deployment" && confirmState.publishId) {
                await adminBlockDeployment(token, confirmState.publishId, false);
                setActionMessage(t("adminPages.projects.msg.unblocked"));
            }
            await fetchProjects(page, search);
        } catch (err: unknown) {
            setActionMessage(err instanceof Error ? err.message : t("adminPages.projects.actionFailed"));
        } finally {
            setActionInFlight(false);
            setConfirmState(null);
        }
    }

    // Sync selectedProject after list refresh
    useEffect(() => {
        if (!selectedProject) return;
        const updated = projects.find((p) => p.id === selectedProject.id);
        if (updated) setSelectedProject(updated);
    }, [projects, selectedProject?.id]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        const token = getToken();
        if (!token || !selectedProject) {
            setProjectAiAnalytics(null);
            return;
        }
        setLoadingProjectAiAnalytics(true);
        getAdminProjectAiAnalytics(token, selectedProject.id)
            .then((result) => setProjectAiAnalytics(result))
            .catch(() => setProjectAiAnalytics(null))
            .finally(() => setLoadingProjectAiAnalytics(false));
    }, [selectedProject?.id]);

    useEffect(() => {
        const token = getToken();
        if (!token || !selectedProject) {
            setProjectSnapshots([]);
            return;
        }
        setLoadingProjectSnapshots(true);
        adminListProjectSnapshots(token, selectedProject.id)
            .then((result) => setProjectSnapshots(result.snapshots))
            .catch(() => setProjectSnapshots([]))
            .finally(() => setLoadingProjectSnapshots(false));
    }, [selectedProject?.id]);

    function getConfirmCopy(state: ConfirmState): { title: string; description: string } {
        if (state.action === "delete-project")
            return {
                title: t("adminPages.projects.confirm.deleteTitle"),
                description: t("adminPages.projects.confirm.deleteDesc"),
            };
        if (state.action === "block-deployment")
            return { title: t("adminPages.projects.confirm.blockTitle"), description: t("adminPages.projects.confirm.blockDesc") };
        return { title: t("adminPages.projects.confirm.unblockTitle"), description: t("adminPages.projects.confirm.unblockDesc") };
    }

    const totalPages = Math.max(1, Math.ceil(total / limit));
    const sidebarTabs = SIDEBAR_TABS.map((tab) => ({ ...tab, label: t(`adminPages.projects.tabs.${tab.id}`) }));
    // New interface: the panel sits below the global bar and Esc closes it (manual §7).
    const { beta } = useAdminV2();
    useCloseOnEscape(beta && selectedProject !== null, () => setSelectedProject(null));

    return (
        <div className={cn("", selectedProject && (beta ? "xl:pr-[33rem]" : "xl:pr-[42rem]"))}>
            <AdminHeader
                eyebrow={t("adminPages.common.manage")}
                title={t("adminV2.sections.projects.title")}
                description={loading
                    ? t("adminPages.common.loading")
                    : ownerEmail
                        ? t("adminPages.projects.summaryOwner", { count: total, email: ownerEmail })
                        : t("adminPages.projects.summaryAll", { count: total })}
                actions={(
                    <Button variant="outline" size="sm" onClick={() => fetchProjects(page, search)}>
                        {t("adminPages.common.refresh")}
                    </Button>
                )}
            />

            {/* Search */}
            <div className="flex gap-2 mb-4">
                <Input
                    placeholder={t("adminPages.projects.searchPlaceholder")}
                    value={draftSearch}
                    onChange={(e) => setDraftSearch(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && applySearch()}
                    className="max-w-sm"
                />
                <Button variant="outline" onClick={applySearch}>{t("adminPages.common.search")}</Button>
                {search && (
                    <Button variant="ghost" onClick={() => { setDraftSearch(""); setSearch(""); setPage(1); }}>
                        {t("adminPages.common.clear")}
                    </Button>
                )}
                {ownerId && (
                    <Button variant="outline" size="sm" className="ml-auto gap-1.5 self-center" onClick={() => router.replace("/admin/projects")}>
                        {t("adminPages.projects.ownerFilter")} <span className="font-mono text-xs">{ownerEmail ?? ownerId}</span> ✕
                    </Button>
                )}
            </div>

            {/* Error state */}
            {fetchError && (
                <div className="mb-4 rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
                    {fetchError}
                </div>
            )}

            {/* Project table */}
            {loading ? (
                <p className="text-muted-foreground text-sm">{t("adminPages.common.loading")}</p>
            ) : (
                <Card>
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="border-b border-border text-muted-foreground">
                                    <th className="py-3 px-4 text-left font-medium">{t("adminPages.projects.col.project")}</th>
                                    <th className="py-3 px-4 text-left font-medium">{t("adminPages.projects.owner")}</th>
                                    <th className="py-3 px-4 text-left font-medium">{t("adminPages.projects.col.preset")}</th>
                                    <th className="py-3 px-4 text-left font-medium">{t("adminPages.projects.col.site")}</th>
                                    <th className="py-3 px-4 text-left font-medium">{t("adminPages.projects.col.created")}</th>
                                </tr>
                            </thead>
                            <tbody>
                                {projects.map((p) => (
                                    <tr
                                        key={p.id}
                                        onClick={() => selectProject(p)}
                                        className={cn(
                                            "border-b border-border cursor-pointer hover:bg-muted/30 transition-colors",
                                            selectedProject?.id === p.id && "bg-muted/50",
                                        )}
                                    >
                                        <td className="py-3 px-4 font-medium">
                                            <span className={cn(p.deletedAt && "text-muted-foreground line-through")}>{p.name}</span>
                                            {p.deletedAt ? (
                                                <Badge variant="outline" className="ml-2 text-xs text-muted-foreground" title={new Date(p.deletedAt).toLocaleString()}>
                                                    {t("adminPages.projects.deleted")}
                                                </Badge>
                                            ) : null}
                                        </td>
                                        <td className="py-3 px-4 text-muted-foreground">
                                            <span className="block font-mono text-xs">{p.ownerEmail}</span>
                                            {p.ownerIsBlocked && (
                                                <Badge variant="destructive" className="text-xs mt-1">{t("adminPages.projects.blocked")}</Badge>
                                            )}
                                        </td>
                                        <td className="py-3 px-4 text-muted-foreground">
                                            {p.presetId
                                                ? <Badge variant="outline" className="text-xs">{p.presetId}</Badge>
                                                : <span className="text-xs text-muted-foreground">—</span>
                                            }
                                        </td>
                                        <td className="py-3 px-4">
                                            {p.activeDeployment
                                                ? <Badge variant={p.activeDeployment.isAdminBlocked ? "destructive" : "success"} className="text-xs">
                                                    {p.activeDeployment.isAdminBlocked ? t("adminPages.projects.blocked") : t("adminPages.projects.published")}
                                                </Badge>
                                                : <Badge variant="outline" className="text-xs text-muted-foreground">{t("adminPages.projects.notPublished")}</Badge>
                                            }
                                        </td>
                                        <td className="py-3 px-4 text-muted-foreground text-xs">
                                            {new Date(p.createdAt).toLocaleDateString()}
                                        </td>
                                    </tr>
                                ))}
                                {projects.length === 0 && !loading && (
                                    <tr>
                                        <td colSpan={5} className="py-10 text-center text-muted-foreground">
                                            {search
                                                ? t("adminPages.projects.noMatch")
                                                : t("adminPages.projects.empty")}
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </Card>
            )}

            {/* Pagination */}
            {totalPages > 1 && (
                <div className="flex items-center gap-2 mt-4 justify-end">
                    <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>{t("adminPages.common.previous")}</Button>
                    <span className="text-sm text-muted-foreground">{page} / {totalPages}</span>
                    <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>{t("adminPages.common.next")}</Button>
                </div>
            )}

            {/* ── Wide project sidebar ─────────────────────────────────────────── */}
            {selectedProject && (
                <>
                    <div className={cn("fixed inset-0 bg-black/40 z-30 xl:hidden", beta && "top-14")} onClick={() => setSelectedProject(null)} />
                    <aside className={cn("fixed top-0 right-0 h-full w-full max-w-xl bg-background border-l border-border z-40 shadow-xl xl:w-[40rem] flex flex-col", beta && "bottom-0 top-14 h-auto border-0 border-l border-solid border-border-strong xl:w-[32rem]")}>

                        {/* Sidebar header */}
                        <div className="shrink-0 px-5 py-4 border-b border-border">
                            <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                    <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">{t("adminPages.projects.panel.eyebrow")}</p>
                                    <h2 className="font-semibold text-base truncate">{selectedProject.name}</h2>
                                    <div className="flex flex-wrap gap-1.5 mt-1">
                                        {selectedProject.presetId && (
                                            <Badge variant="outline" className="text-xs">{selectedProject.presetId}</Badge>
                                        )}
                                        {selectedProject.activeDeployment && (
                                            <Badge
                                                variant={selectedProject.activeDeployment.isAdminBlocked ? "destructive" : "success"}
                                                className="text-xs"
                                            >
                                                {selectedProject.activeDeployment.isAdminBlocked ? t("adminPages.projects.panel.deploymentBlocked") : t("adminPages.projects.panel.live")}
                                            </Badge>
                                        )}
                                    </div>
                                </div>
                                <div className="flex shrink-0 gap-2">
                                    <Button variant="outline" size="sm" onClick={() => setSidebarTab("versions")}>
                                        {t("adminPages.projects.panel.inspect")}
                                    </Button>
                                    <Button variant="ghost" size="sm" onClick={() => setSelectedProject(null)}>{t("adminPages.common.close")}</Button>
                                </div>
                            </div>
                        </div>

                        {/* Tab bar */}
                        <div className="shrink-0 px-5 pt-2">
                            <AdminTabs<SidebarTab> tabs={sidebarTabs} value={sidebarTab} onChange={setSidebarTab} className="mb-0" />
                        </div>

                        <ScrollArea className="flex-1">
                            <div className="p-5 space-y-4">
                                {actionMessage && (
                                    <div className="text-sm text-muted-foreground bg-muted px-3 py-2 rounded">
                                        {actionMessage}
                                    </div>
                                )}

                                {/* ── Tab: Overview ── */}
                                {sidebarTab === "overview" && (
                                    <div className="space-y-4">
                                        {/* Owner */}
                                        <Card>
                                            <CardHeader className="pb-2">
                                                <CardTitle className="text-sm">{t("adminPages.projects.owner")}</CardTitle>
                                            </CardHeader>
                                            <CardContent className="space-y-2 text-sm">
                                                <div className="flex items-center gap-2">
                                                    <span className="text-muted-foreground">{t("adminPages.projects.panel.emailLabel")}</span>
                                                    <span className="font-mono text-xs">{selectedProject.ownerEmail}</span>
                                                    {selectedProject.ownerIsBlocked && (
                                                        <Badge variant="destructive" className="text-xs">{t("adminPages.projects.blocked")}</Badge>
                                                    )}
                                                </div>
                                                {(selectedProject.ownerFirstName || selectedProject.ownerLastName) && (
                                                    <div className="flex gap-2">
                                                        <span className="text-muted-foreground">{t("adminPages.projects.panel.nameLabel")}</span>
                                                        <span>{[selectedProject.ownerFirstName, selectedProject.ownerLastName].filter(Boolean).join(" ")}</span>
                                                    </div>
                                                )}
                                                <div className="flex gap-2">
                                                    <span className="text-muted-foreground">{t("adminPages.projects.panel.userIdLabel")}</span>
                                                    <span className="font-mono text-xs text-muted-foreground">{selectedProject.ownerUserId}</span>
                                                </div>
                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    onClick={() => router.push(`/admin/users?highlight=${selectedProject.ownerUserId}`)}
                                                >
                                                    {t("adminPages.projects.panel.viewOwner")}
                                                </Button>
                                            </CardContent>
                                        </Card>

                                        {/* Project metadata */}
                                        <Card>
                                            <CardHeader className="pb-2">
                                                <CardTitle className="text-sm">{t("adminPages.projects.panel.metadata")}</CardTitle>
                                            </CardHeader>
                                            <CardContent className="space-y-2 text-sm">
                                                <div className="grid grid-cols-[6rem_1fr] gap-y-1.5">
                                                    <span className="text-muted-foreground">{t("adminPages.projects.panel.projectId")}</span>
                                                    <span className="font-mono text-xs break-all">{selectedProject.id}</span>
                                                    <span className="text-muted-foreground">{t("adminPages.projects.col.preset")}</span>
                                                    <span>{selectedProject.presetId ?? <span className="text-muted-foreground">{t("adminPages.projects.panel.none")}</span>}</span>
                                                    <span className="text-muted-foreground">{t("adminPages.projects.col.created")}</span>
                                                    <span>{new Date(selectedProject.createdAt).toLocaleString()}</span>
                                                    {selectedProject.activeDeployment && (
                                                        <>
                                                            <span className="text-muted-foreground">{t("adminPages.projects.panel.liveUrl")}</span>
                                                            <a
                                                                href={resolvePublicSiteAddress(selectedProject.activeDeployment.publicUrl)}
                                                                target="_blank"
                                                                rel="noopener noreferrer"
                                                                className="text-primary hover:underline text-xs break-all"
                                                            >
                                                                {resolvePublicSiteAddress(selectedProject.activeDeployment.publicUrl)}
                                                            </a>
                                                        </>
                                                    )}
                                                </div>
                                            </CardContent>
                                        </Card>
                                    </div>
                                )}

                                {sidebarTab === "ai" && (
                                    <AiUsageSummaryPanel
                                        title={t("adminPages.projects.panel.aiTitle")}
                                        subtitle={t("adminPages.projects.panel.aiSubtitle")}
                                        analytics={projectAiAnalytics}
                                        loading={loadingProjectAiAnalytics}
                                    />
                                )}

                                {/* ── Tab: Deployment ── */}
                                {sidebarTab === "deployment" && (
                                    <div className="space-y-4">
                                        {selectedProject.activeDeployment ? (
                                            <Card>
                                                <CardHeader className="pb-2">
                                                    <CardTitle className="text-sm">{t("adminPages.projects.panel.activeDeployment")}</CardTitle>
                                                </CardHeader>
                                                <CardContent className="space-y-3 text-sm">
                                                    <div className="flex items-center gap-2">
                                                        <Badge variant={selectedProject.activeDeployment.isAdminBlocked ? "destructive" : "success"}>
                                                            {selectedProject.activeDeployment.isAdminBlocked ? t("adminPages.projects.blocked") : t("adminPages.projects.panel.live")}
                                                        </Badge>
                                                        <span className="font-mono text-xs text-muted-foreground">
                                                            {selectedProject.activeDeployment.publishId}
                                                        </span>
                                                    </div>
                                                    {selectedProject.activeDeployment.customSlug && (
                                                        <div className="flex gap-2">
                                                            <span className="text-muted-foreground">{t("adminPages.projects.panel.slug")}</span>
                                                            <span>{selectedProject.activeDeployment.customSlug}</span>
                                                        </div>
                                                    )}
                                                    <div className="flex gap-2">
                                                        <span className="text-muted-foreground">{t("adminPages.projects.panel.url")}</span>
                                                        <a
                                                            href={resolvePublicSiteAddress(selectedProject.activeDeployment.publicUrl)}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className="text-primary hover:underline text-xs break-all"
                                                        >
                                                            {resolvePublicSiteAddress(selectedProject.activeDeployment.publicUrl)}
                                                        </a>
                                                    </div>
                                                    <div className="pt-1">
                                                        {selectedProject.activeDeployment.isAdminBlocked ? (
                                                            <Button
                                                                variant="outline"
                                                                size="sm"
                                                                onClick={() => openConfirm({
                                                                    action: "unblock-deployment",
                                                                    projectId: selectedProject.id,
                                                                    publishId: selectedProject.activeDeployment!.publishId,
                                                                })}
                                                            >
                                                                {t("adminPages.projects.panel.unblockSite")}
                                                            </Button>
                                                        ) : (
                                                            <Button
                                                                variant="outline"
                                                                size="sm"
                                                                onClick={() => openConfirm({
                                                                    action: "block-deployment",
                                                                    projectId: selectedProject.id,
                                                                    publishId: selectedProject.activeDeployment!.publishId,
                                                                })}
                                                            >
                                                                {t("adminPages.projects.panel.blockSite")}
                                                            </Button>
                                                        )}
                                                    </div>
                                                </CardContent>
                                            </Card>
                                        ) : (
                                            <div className="rounded-md border border-border px-4 py-6 text-center text-sm text-muted-foreground">
                                                {t("adminPages.projects.panel.noDeployment")}
                                            </div>
                                        )}
                                    </div>
                                )}

                                {/* ── Tab: Versions ── */}
                                {sidebarTab === "versions" && (
                                    <ProjectVersionsPanel
                                        projectId={selectedProject.id}
                                        snapshots={projectSnapshots}
                                        loading={loadingProjectSnapshots}
                                    />
                                )}

                                {/* ── Tab: Danger ── */}
                                {sidebarTab === "danger" && (
                                    <Card className="border-destructive/40">
                                        <CardHeader className="pb-2">
                                            <CardTitle className="text-sm text-destructive">{t("adminPages.common.dangerZone")}</CardTitle>
                                        </CardHeader>
                                        <CardContent>
                                            {selectedProject.deletedAt ? (
                                                <p className="text-xs text-muted-foreground">
                                                    {t("adminPages.projects.panel.deletedOn", { date: new Date(selectedProject.deletedAt).toLocaleString() })}
                                                </p>
                                            ) : (
                                                <>
                                                    <p className="text-xs text-muted-foreground mb-4">
                                                        {t("adminPages.projects.panel.deleteHint")}
                                                    </p>
                                                    <Button
                                                        variant="destructive"
                                                        size="sm"
                                                        onClick={() => openConfirm({ action: "delete-project", projectId: selectedProject.id })}
                                                    >
                                                        {t("adminPages.projects.panel.delete")}
                                                    </Button>
                                                </>
                                            )}
                                        </CardContent>
                                    </Card>
                                )}
                            </div>
                        </ScrollArea>
                    </aside>
                </>
            )}

            {/* Confirmation dialog */}
            <Dialog open={!!confirmState} onOpenChange={(open) => { if (!open) setConfirmState(null); }}>
                <DialogContent>
                    {confirmState && (
                        <>
                            <DialogHeader>
                                <DialogTitle>{getConfirmCopy(confirmState).title}</DialogTitle>
                                <DialogDescription>{getConfirmCopy(confirmState).description}</DialogDescription>
                            </DialogHeader>
                            <Separator />
                            <DialogFooter>
                                <Button variant="outline" onClick={() => setConfirmState(null)} disabled={actionInFlight}>{t("adminPages.common.cancel")}</Button>
                                <Button
                                    variant={confirmState.action === "delete-project" ? "destructive" : "default"}
                                    onClick={executeConfirmedAction}
                                    disabled={actionInFlight}
                                >
                                    {actionInFlight ? t("adminPages.common.working") : t("adminPages.common.confirm")}
                                </Button>
                            </DialogFooter>
                        </>
                    )}
                </DialogContent>
            </Dialog>
        </div>
    );
}
