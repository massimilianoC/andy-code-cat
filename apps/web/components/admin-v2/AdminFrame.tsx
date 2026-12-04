"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslation } from "react-i18next";
import { ChevronRight, Menu, X } from "lucide-react";
import { AppBar } from "@/components/shell/AppBar";
import type { SearchEntry } from "@/components/shell/searchEntries";
import { topTemplates } from "@/components/shell/topTemplates";
import { Button } from "@/components/ui/button";
import { getAdminStats } from "@/lib/api/admin";
import { getPresets, listProjects, type Project, type ProjectPreset } from "@/lib/api/projects";
import { clearSession, getToken } from "@/lib/token-store";
import { activeSection, type AdminSection } from "./adminSections";
import { AdminSidebar } from "./AdminSidebar";
import { AdminV2Provider } from "./AdminV2Context";

const COLLAPSED_KEY = "andy_admin_sidebar_collapsed";
export const ADMIN_PANEL_ID = "admin-v2-panel";

/** Admin counters change rarely: refreshed when the console opens and every few minutes. */
const COUNTS_REFRESH_MS = 5 * 60 * 1000;

/**
 * Console template of the new interface (UI_DESIGN_SYSTEM.md §6.4): global app bar, sidebar with
 * the sections, a section header (breadcrumb, hint, the page's actions) and one scrolling content
 * area. The admin pages render inside it unchanged; they put their actions in the header through
 * `AdminHeader`.
 */
export function AdminFrame({ children }: { children: ReactNode }) {
    const { t } = useTranslation();
    const router = useRouter();
    const pathname = usePathname() ?? "/admin";
    const searchParams = useSearchParams();
    const tab = searchParams?.get("tab") ?? null;
    const section = activeSection(pathname, tab);

    const [actionsSlot, setActionsSlot] = useState<HTMLElement | null>(null);
    const [collapsed, setCollapsed] = useState(false);
    const [drawerOpen, setDrawerOpen] = useState(false);
    const [findQuery, setFindQuery] = useState("");
    const [counts, setCounts] = useState<Partial<Record<AdminSection["key"], number>>>({});
    const [projects, setProjects] = useState<Project[]>([]);
    const [presets, setPresets] = useState<ProjectPreset[]>([]);

    useEffect(() => {
        try {
            setCollapsed(localStorage.getItem(COLLAPSED_KEY) === "1");
        } catch {
            /* private mode */
        }
    }, []);

    const toggleCollapsed = useCallback(() => {
        setCollapsed((current) => {
            try {
                if (current) localStorage.removeItem(COLLAPSED_KEY);
                else localStorage.setItem(COLLAPSED_KEY, "1");
            } catch {
                /* private mode */
            }
            return !current;
        });
    }, []);

    useEffect(() => {
        setDrawerOpen(false);
    }, [pathname, tab]);

    // Counters of the sidebar + the global bar's data (the admin's own projects, the templates).
    useEffect(() => {
        const token = getToken();
        if (!token) return;
        let live = true;
        const loadCounts = () =>
            getAdminStats(token)
                .then((stats) => { if (live) setCounts({ users: stats.totalUsers, projects: stats.totalProjects }); })
                .catch(() => undefined);
        void loadCounts();
        const timer = window.setInterval(loadCounts, COUNTS_REFRESH_MS);
        listProjects(token).then((res) => { if (live) setProjects(res.projects); }).catch(() => undefined);
        getPresets().then((res) => { if (live) setPresets(res.presets); }).catch(() => undefined);
        return () => {
            live = false;
            window.clearInterval(timer);
        };
    }, []);

    const presetLabel = (preset: ProjectPreset) => preset.labelIt || preset.label;
    const searchEntries: SearchEntry[] = [
        ...projects.map((p) => ({ kind: "project" as const, id: p.id, label: p.name })),
        ...presets.filter((p) => p.id !== "neutral" && p.isActive !== false).map((p) => ({ kind: "template" as const, id: p.id, label: presetLabel(p) })),
    ];

    const sidebarProps = {
        pathname,
        tab,
        counts,
        findQuery,
        onFindChange: setFindQuery,
        panelId: ADMIN_PANEL_ID,
    };

    return (
        <AdminV2Provider value={{ beta: true, actionsSlot }}>
            <AppBar
                canAccessSuperadmin
                searchEntries={searchEntries}
                templates={topTemplates(presets.map((p) => ({ ...p, label: presetLabel(p) })), projects)}
                onSearchPick={(entry) => router.push(entry.kind === "project" ? `/workspace/${entry.id}` : `/dashboard?create=${entry.id}`)}
                onNewBlankProject={() => router.push("/dashboard?create=blank")}
                onCreateFromTemplate={(template) => router.push(`/dashboard?create=${template.id}`)}
                onShowAllTemplates={() => router.push("/dashboard?tab=templates")}
                onOpenUsage={() => router.push("/dashboard?tab=usage")}
                onLogout={() => { clearSession(); router.replace("/login"); }}
            />
            <div className="flex h-screen overflow-hidden bg-background pt-14">
                <div className="hidden lg:flex">
                    <AdminSidebar {...sidebarProps} collapsed={collapsed} onToggleCollapsed={toggleCollapsed} />
                </div>

                {drawerOpen ? (
                    <div className="fixed inset-x-0 bottom-0 top-14 z-40 flex lg:hidden" role="dialog" aria-modal="true" aria-label={t("adminV2.title")}>
                        <AdminSidebar {...sidebarProps} collapsed={false} onNavigate={() => setDrawerOpen(false)} />
                        <div className="flex-1 bg-background/70" onClick={() => setDrawerOpen(false)} aria-hidden />
                    </div>
                ) : null}

                <div className="flex min-w-0 flex-1 flex-col">
                    <header className="flex min-h-14 shrink-0 items-center gap-3 border-0 border-b border-solid border-border bg-background px-4 py-2 lg:px-6">
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            className="bg-transparent lg:hidden"
                            aria-label={drawerOpen ? t("adminV2.sidebar.closeMenu") : t("adminV2.sidebar.openMenu")}
                            aria-expanded={drawerOpen}
                            onClick={() => setDrawerOpen((open) => !open)}
                        >
                            {drawerOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
                        </Button>
                        <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 text-caption text-faint">
                                <span>{t("adminV2.title")}</span>
                                {section && section.group !== "overview" ? (
                                    <>
                                        <ChevronRight className="h-3 w-3" />
                                        <span>{t(`adminV2.groups.${section.group}`)}</span>
                                    </>
                                ) : null}
                            </div>
                            <h1 className="m-0 truncate text-title font-semibold text-foreground">
                                {section ? t(`adminV2.sections.${section.key}.title`) : t("adminV2.title")}
                            </h1>
                            {section ? (
                                <p className="m-0 mt-0.5 line-clamp-2 max-w-4xl text-label text-muted-foreground">
                                    {t(`adminV2.sections.${section.key}.hint`)}
                                </p>
                            ) : null}
                        </div>
                        <div ref={setActionsSlot} className="flex shrink-0 flex-wrap items-center justify-end gap-2" />
                    </header>
                    <main id={ADMIN_PANEL_ID} className="relative m-0 min-h-0 w-full max-w-none flex-1 overflow-y-auto px-4 py-5 lg:px-6">
                        {children}
                    </main>
                </div>
            </div>
        </AdminV2Provider>
    );
}
