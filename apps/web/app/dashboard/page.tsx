"use client";

import { isValidProjectName } from "@/lib/projectName";
import { revealProjectCard, takeReturnProject } from "@/lib/returnToProject";
import { useRouter } from "next/navigation";
import { getProjectSessionSummary } from "@/lib/api/projects";
import { useCallback, useEffect, useRef, useState } from "react";
import { Sparkles, LayoutTemplate, Files, FileImage, Presentation, FormInput, GalleryVertical, RectangleEllipsis, Plus, BarChart3, Rocket, ChevronDown, FolderOpen, Gauge, MonitorPlay, PlayCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
    listProjects,
    createProject,
    deleteProject,
    duplicateProject,
    getLlmPromptConfig,
    getPresets,
    ApiError,
    type Project,
    type ProjectPreset,
} from "../../lib/api";
import { getToken, clearSession, isPasswordChangeRequired, getRoles } from "../../lib/token-store";
import { PasswordChangeDialog } from "../../components/PasswordChangeDialog";
import ProjectCard from "../../components/ProjectCard";
import { ProjectHubDialog } from "@/components/projectHub/ProjectHubDialog";
import type { HubLocation } from "@/components/projectHub/projectHubNav";
import { TipsFab } from "../../components/TipsPanel";
import GuideBanner from "../../components/GuideBanner";
import { GuideTab, unseenGuideNews } from "@/components/dashboard-v2/GuideTab";
import { LanguageSwitcher } from "../../components/LanguageSwitcher";
import { VersionBadge } from "@/components/VersionBadge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { VibeCoreEntry } from "@/components/dashboard/VibeCoreEntry";
import { UsageDashboard } from "@/components/dashboard/UsageDashboard";
import { PROJECTS_CHANGED_EVENT, useNotifications } from "@/lib/notifications";
import type { EntryMode } from "@/components/dashboard/ModeSelector";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { BrandAssetsManager } from "@/components/brand/BrandAssetsManager";
import { AppBar } from "@/components/shell/AppBar";
import { topTemplates, type TopTemplate } from "@/components/shell/topTemplates";
import type { SearchEntry } from "@/components/shell/searchEntries";
import { useUiBeta } from "@/lib/uiBeta";
import { AndySprite } from "@/components/brand/AndySprite";
import { ModeBar } from "@/components/dashboard-v2/ModeBar";
import { ModelChip } from "@/components/dashboard-v2/ModelChip";
import { KpiStrip } from "@/components/dashboard-v2/KpiStrip";
import { DashboardTabs } from "@/components/dashboard-v2/DashboardTabs";
import { SITE_GENERATOR } from "@/lib/generators/site";
import { ProjectCardV2 } from "@/components/dashboard-v2/ProjectCardV2";
import { ArcadeImproveSheet } from "@/components/arcade/ArcadeImproveSheet";
import type { KioskDto } from "@andy-code-cat/contracts";
import { listMyKiosks } from "@/lib/api/kiosks";
import { parseKioskHubTarget, type KioskHubTarget } from "@/lib/kiosk/kioskHub";
import { KioskCreateDialog, KioskTab } from "@/components/kiosk/KioskTab";
import { KioskHubDialog, type KioskHubSection } from "@/components/kiosk/KioskHubDialog";

type DashTab = "projects" | "templates" | "kiosks" | "usage" | "guide";

const RECENT_KEY = "pf_recent_projects";
const MAX_RECENTS = 3;
const ACCORDION_KEY = "pf_preset_accordion";
const ENTRY_MODE_KEY = "vibe_mode";

function loadMode(): EntryMode {
    try {
        const saved = localStorage.getItem(ENTRY_MODE_KEY);
        if (saved === "vibe" || saved === "guided" || saved === "project") return saved;
    } catch { /* ignore */ }
    return "vibe";
}

function saveMode(mode: EntryMode) {
    try { localStorage.setItem(ENTRY_MODE_KEY, mode); } catch { /* ignore */ }
}

function loadAccordionState(): Record<string, boolean> {
    try {
        return JSON.parse(localStorage.getItem(ACCORDION_KEY) ?? "{}");
    } catch {
        return {};
    }
}

function saveAccordionState(state: Record<string, boolean>) {
    localStorage.setItem(ACCORDION_KEY, JSON.stringify(state));
}

const PRESET_ICON_MAP = {
    Sparkles,
    LayoutTemplate,
    Files,
    FileImage,
    Presentation,
    FormInput,
    GalleryVertical,
    RectangleEllipsis,
    BarChart3,
} as const;

function getRecentIds(): string[] {
    try {
        return JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    } catch {
        return [];
    }
}

function pushRecentId(id: string) {
    const ids = getRecentIds().filter((x) => x !== id);
    localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...ids].slice(0, MAX_RECENTS)));
}

export default function DashboardPage() {
    const router = useRouter();
    const { t, i18n } = useTranslation();
    const { activeRunByProject } = useNotifications();
    const [token, setToken] = useState<string | null>(null);
    const [checkingAuth, setCheckingAuth] = useState(true);
    const [projects, setProjects] = useState<Project[]>([]);
    // Project Hub opened from a card (gear → INFO, data badge → DATI).
    const [hubProject, setHubProject] = useState<{ project: Project; location: HubLocation } | null>(null);
    // "Migliora questo gioco" from a game's card: the same report and background turn as in the Arcade.
    const [improveProject, setImproveProject] = useState<Project | null>(null);
    const [recentIds, setRecentIds] = useState<string[]>([]);
    const [newProjectName, setNewProjectName] = useState("");
    const [createOpen, setCreateOpen] = useState(false);
    const [creating, setCreating] = useState(false);
    const [selectedPresetId, setSelectedPresetId] = useState<string | undefined>(undefined);
    const [presetCatalog, setPresetCatalog] = useState<ProjectPreset[]>([]);
    const [accordionOpen, setAccordionOpen] = useState<Record<string, boolean>>({});
    const [createDestination, setCreateDestination] = useState<"workspace" | "launch">("workspace");
    const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null);
    const [passwordChangeRequired, setPasswordChangeRequiredState] = useState(false);
    const [canAccessSuperadmin, setCanAccessSuperadmin] = useState(false);
    const [brandOpen, setBrandOpen] = useState(false);
    // Style onboarding is optional: offered once, right after registration, never imposed.
    const [welcomePrefsOpen, setWelcomePrefsOpen] = useState(false);
    // VibeCore mode: lifted here so Guided opens dialog overlay, Project resets on return
    const [entryMode, setEntryMode] = useState<EntryMode>("vibe");
    const createInputRef = useRef<HTMLInputElement>(null);
    const [uiBeta, setUiBeta] = useUiBeta();
    const [dashTab, setDashTab] = useState<DashTab>("projects");
    // "Consigli & Novità" live in the Guide tab (new interface): its count = news not seen yet.
    const [guideNews, setGuideNews] = useState(0);
    useEffect(() => { setGuideNews(unseenGuideNews()); }, []);
    const markGuideSeen = useCallback(() => setGuideNews(0), []);
    const tabsRef = useRef<HTMLDivElement>(null);
    // Kiosk (KIOSK_MODE.md §12.1.3–4): the tab's cards, the open Kiosk Hub, the create dialog.
    const [kiosks, setKiosks] = useState<KioskDto[] | null>(null);
    const [kioskHub, setKioskHub] = useState<{ kioskId: string; section: KioskHubSection } | null>(null);
    const [kioskCreateOpen, setKioskCreateOpen] = useState(false);

    useEffect(() => {
        const tok = getToken();
        if (!tok) {
            router.replace("/login");
            setCheckingAuth(false);
            return;
        }
        setToken(tok);
        setRecentIds(getRecentIds());
        setAccordionOpen(loadAccordionState());
        setEntryMode(loadMode());
        const roles = getRoles();
        // The admin area admits superadmins only (app/admin/layout.tsx); an "admin" would be sent to /login.
        setCanAccessSuperadmin(roles.includes("superadmin"));
        setPasswordChangeRequiredState(isPasswordChangeRequired());
        if (new URLSearchParams(window.location.search).get("welcome") === "1") {
            setWelcomePrefsOpen(true);
            // One-shot: a reload or a shared link must not ask again.
            router.replace("/dashboard");
        }
        setCheckingAuth(false);
        void load(tok);
        void getPresets().then((res) => setPresetCatalog(res.presets ?? [])).catch(() => undefined);
    }, [router]);

    // A background run creates, renames and finishes projects while the home is open: reload the
    // list when the notification manager says so (no page refresh).
    useEffect(() => {
        if (!token) return;
        const reload = () => { void load(token); if (uiBeta) void loadKiosks(token); };
        window.addEventListener(PROJECTS_CHANGED_EVENT, reload);
        return () => window.removeEventListener(PROJECTS_CHANGED_EVENT, reload);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [token, uiBeta]);

    // The kiosks live in the new interface only (Kiosk tab, Arcade ▾).
    useEffect(() => {
        if (token && uiBeta) void loadKiosks(token);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [token, uiBeta]);

    // Requests from the workspace's global bar (new interface): `?create=blank|<presetId>` opens the
    // create dialog, `?tab=templates|usage` opens that tab. One-shot: the query is removed.
    useEffect(() => {
        if (checkingAuth || !token) return;
        const params = new URLSearchParams(window.location.search);
        const create = params.get("create");
        const tab = params.get("tab");
        const kioskTarget = parseKioskHubTarget(window.location.search);
        if (!create && !tab) return;
        if (create && create !== "blank" && presetCatalog.length === 0) return; // wait for the catalogue
        if (tab === "templates" || tab === "usage" || tab === "guide" || tab === "projects" || tab === "kiosks") {
            setDashTab(tab);
            setTimeout(() => tabsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 300);
        }
        if (tab === "kiosks" && kioskTarget) openKiosk(kioskTarget);
        if (create === "blank") {
            setSelectedPresetId(undefined);
            setNewProjectName("");
            setCreateDestination("workspace");
            setCreateOpen(true);
        } else if (create) {
            const preset = presetCatalog.find((item) => item.id === create);
            if (preset) {
                setSelectedPresetId(preset.id);
                setNewProjectName(preset.labelIt || preset.label);
                setCreateOpen(true);
            }
        }
        params.delete("create");
        params.delete("tab");
        params.delete("kiosk");
        const query = params.toString();
        window.history.replaceState(window.history.state, "", `/dashboard${query ? `?${query}` : ""}`);
    }, [checkingAuth, token, presetCatalog]);

    useEffect(() => {
        if (createOpen) {
            setTimeout(() => createInputRef.current?.focus(), 50);
        }
    }, [createOpen]);

    // Back from a project: its card comes into view, outlined (lib/returnToProject).
    useEffect(() => {
        if (projects.length === 0) return;
        const id = takeReturnProject();
        if (!id) return;
        const frame = window.requestAnimationFrame(() => { revealProjectCard(id); });
        return () => window.cancelAnimationFrame(frame);
    }, [projects.length]);

    async function loadKiosks(tok: string) {
        try {
            setKiosks((await listMyKiosks(tok)).kiosks);
        } catch {
            setKiosks((current) => current ?? []);
        }
    }

    /** Arcade ▾ and links: a kiosk's Hub, the create dialog, or the Kiosk tab (null). */
    function openKiosk(target: KioskHubTarget | null) {
        setDashTab("kiosks");
        if (!target) {
            setTimeout(() => tabsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
            return;
        }
        if ("create" in target) setKioskCreateOpen(true);
        else setKioskHub({ kioskId: target.kioskId, section: "info" });
    }

    async function load(tok: string) {
        try {
            const res = await listProjects(tok);
            setProjects(res.projects);
        } catch {
            showToast(t("dashboard.toast.loadError"), false);
        }
    }

    function showToast(msg: string, ok: boolean) {
        setToast({ msg, ok });
        setTimeout(() => setToast(null), 3500);
    }

    async function handleCreateProject(e: React.FormEvent) {
        e.preventDefault();
        if (!token || !isValidProjectName(newProjectName)) return;
        setCreating(true);
        try {
            const res = await createProject(token, newProjectName.trim(), selectedPresetId);
            setNewProjectName("");
            setSelectedPresetId(undefined);
            setCreateOpen(false);
            pushRecentId(res.project.id);
            setRecentIds(getRecentIds());
            router.push(createDestination === "launch" ? `/launch/${res.project.id}` : `/workspace/${res.project.id}`);
        } catch {
            showToast(t("dashboard.toast.loadError"), false);
        } finally {
            setCreating(false);
        }
    }

    function handleCreateFromPreset(presetId: string, presetLabel: string) {
        setSelectedPresetId(presetId === "neutral" ? undefined : presetId);
        setNewProjectName(presetLabel);
        setCreateOpen(true);
    }

    function handleOpenProject(project: Project) {
        pushRecentId(project.id);
        setRecentIds(getRecentIds());
        router.push(`/workspace/${project.id}`);
    }

    async function handleDuplicate(project: Project) {
        if (!token) return;
        try {
            const res = await duplicateProject(token, project.id);
            showToast(t("dashboard.toast.created", { name: res.project.name }), true);
            await load(token);
        } catch {
            showToast(t("dashboard.toast.duplicateError"), false);
        }
    }

    async function handleDelete(project: Project) {
        if (!token) return;
        if (!window.confirm(t("dashboard.confirm.delete", { name: project.name }))) return;
        try {
            await deleteProject(token, project.id);
            showToast(t("dashboard.toast.deleted", { name: project.name }), true);
            await load(token);
        } catch {
            showToast(t("dashboard.toast.deleteError"), false);
        }
    }

    /**
     * Copies what the user actually wrote, or the brief it became — not the prompt template.
     *
     * The previous implementation copied `prePromptTemplate`, which is the same text for every
     * project and therefore never what anyone meant by "copy this project's prompt". The user's own
     * words simply were not stored anywhere until the session tracing work; now they are, and this
     * reads them.
     */
    async function handleCopyPrompt(project: Project, what: "userPrompt" | "brief") {
        if (!token) return;
        try {
            const summary = await getProjectSessionSummary(token, project.id);
            const text = what === "brief" ? summary.brief : summary.userPrompt;
            if (!text) {
                showToast(t("dashboard.toast.noPrompt"), false);
                return;
            }
            await navigator.clipboard.writeText(text);
            showToast(t("dashboard.toast.promptCopied"), true);
        } catch {
            showToast(t("dashboard.toast.noPrompt"), false);
        }
    }

    function toggleAccordion(key: string) {
        setAccordionOpen((prev) => {
            const next = { ...prev, [key]: !prev[key] };
            saveAccordionState(next);
            return next;
        });
    }

    function handleLogout() {
        clearSession();
        router.replace("/login");
    }

    function handleEntryModeChange(next: EntryMode) {
        if (next === "guided") {
            // Guided: open the Guided Mode dialog as an overlay — VibeCore stays visible behind
            setEntryMode("guided");
            setCreateDestination("launch");
            setCreateOpen(true);
            return;
        }
        // Vibe: save to storage
        setEntryMode(next);
        saveMode(next);
        // Project Mode is handled internally by VibeCoreEntry (navigates to workspace)
    }

    if (checkingAuth) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-background">
                <div className="w-8 h-8 border-4 border-primary/20 border-t-primary rounded-full animate-spin" />
            </div>
        );
    }

    if (!token) return null;

    const sortedProjects = [...projects].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );

    const selectedPresetLabel = presetCatalog.find((preset) => preset.id === selectedPresetId)?.labelIt;
    const blankPreset = presetCatalog.find((preset) => preset.id === "neutral");
    const activePresets = presetCatalog
        .filter((preset) => preset.id !== "neutral" && preset.isActive !== false)
        .sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999));

    const seenCategories = new Map<string, { key: string; label: string; hint: string }>();
    for (const preset of activePresets) {
        const key = preset.category ?? "custom";
        if (!seenCategories.has(key)) {
            seenCategories.set(key, {
                key,
                label: preset.categoryLabel ?? "Custom",
                hint: preset.categoryHint ?? "",
            });
        }
    }
    const presetCategories = [...seenCategories.values()];

    const presetLabel = (preset: ProjectPreset) => preset.labelIt || preset.label;
    const expertTemplates = topTemplates(
        activePresets.map((preset) => ({ ...preset, label: presetLabel(preset) })),
        projects,
    );
    const searchIndex: SearchEntry[] = [
        ...sortedProjects.map((project) => ({ kind: "project" as const, id: project.id, label: project.name })),
        ...activePresets.map((preset) => ({ kind: "template" as const, id: preset.id, label: presetLabel(preset) })),
    ];
    const scrollTo = (ref: React.RefObject<HTMLElement>) => ref.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    const openBlankProject = () => {
        setSelectedPresetId(undefined);
        setNewProjectName("");
        setCreateDestination("workspace");
        setCreateOpen(true);
    };

    const groupedPresets = presetCategories
        .map((category) => ({
            ...category,
            presets: activePresets.filter((preset) => (preset.category ?? "custom") === category.key),
        }))
        .filter((group) => group.presets.length > 0);

    // The template catalogue, shared by the classic page and the new interface's "Template" tab.
    const presetCatalogView = (
        <>
                    {blankPreset ? (
                        <Button
                            variant="outline"
                            className="w-full h-auto min-h-16 p-4 flex flex-col items-start justify-start gap-2 text-left border-dashed"
                            onClick={() => handleCreateFromPreset(blankPreset.id, blankPreset.labelIt || blankPreset.label)}
                        >
                            <div className="flex items-center gap-2">
                                <div className="w-7 h-7 rounded-md bg-primary/10 flex items-center justify-center">
                                    <Sparkles className="h-3.5 w-3.5 text-primary" />
                                </div>
                                <div>
                                    <div className="text-sm font-semibold text-foreground leading-tight">{blankPreset.labelIt || blankPreset.label}</div>
                                    <div className="text-xs text-muted-foreground mt-0.5 leading-snug">{blankPreset.hint}</div>
                                </div>
                            </div>
                        </Button>
                    ) : null}

                    <div className="space-y-2">
                        {groupedPresets.map((group) => {
                            const isOpen = !!accordionOpen[group.key];
                            return (
                                <div key={group.key} className="border border-border rounded-lg overflow-hidden">
                                    {/* Accordion header */}
                                    <button
                                        type="button"
                                        className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-muted/40 transition-colors"
                                        onClick={() => toggleAccordion(group.key)}
                                    >
                                        <div className="flex items-center gap-3">
                                            <h3 className="text-sm font-semibold text-foreground">{group.label}</h3>
                                            {group.hint ? <span className="text-xs text-muted-foreground">{group.hint}</span> : null}
                                            <span className="text-xs text-muted-foreground/60">({group.presets.length})</span>
                                        </div>
                                        <ChevronDown
                                            className={`h-4 w-4 text-muted-foreground transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`}
                                        />
                                    </button>
                                    {/* Accordion body */}
                                    {isOpen && (
                                        <div className="px-4 pb-4 pt-1">
                                            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                                                {group.presets.map((preset) => {
                                                    const Icon = PRESET_ICON_MAP[preset.icon as keyof typeof PRESET_ICON_MAP] ?? Sparkles;
                                                    return (
                                                        <Button
                                                            key={preset.id}
                                                            variant="outline"
                                                            className="h-auto min-h-24 p-4 flex flex-col items-start justify-start gap-2 text-left"
                                                            onClick={() => handleCreateFromPreset(preset.id, preset.labelIt || preset.label)}
                                                        >
                                                            <div className="flex items-start justify-between w-full gap-2">
                                                                <div className="w-8 h-8 rounded-md bg-primary/10 flex items-center justify-center shrink-0">
                                                                    <Icon className="h-4 w-4 text-primary" />
                                                                </div>
                                                                {preset.recommendedModel?.label ? (
                                                                    <Badge variant="secondary" className="text-[10px] leading-tight">
                                                                        {preset.recommendedModel.label}
                                                                    </Badge>
                                                                ) : null}
                                                            </div>
                                                            <div>
                                                                <div className="text-sm font-semibold text-foreground leading-tight">{preset.labelIt || preset.label}</div>
                                                                <div className="text-xs text-muted-foreground mt-1 leading-snug line-clamp-2">{preset.hint}</div>
                                                            </div>
                                                            {preset.tags?.length ? (
                                                                <div className="flex flex-wrap gap-1">
                                                                    {preset.tags.slice(0, 3).map((tag) => (
                                                                        <Badge key={tag} variant="outline" className="text-[10px] px-1.5 py-0">{tag}</Badge>
                                                                    ))}
                                                                </div>
                                                            ) : null}
                                                        </Button>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
        </>
    );

    const projectHandlers = {
        onOpen: handleOpenProject,
        onDuplicate: handleDuplicate,
        onDelete: handleDelete,
        onCopyPrompt: handleCopyPrompt,
        onOpenSettings: (project: Project) => setHubProject({ project, location: { tab: "info" } }),
        onOpenData: (project: Project) => setHubProject({ project, location: { tab: "dati" } }),
        onImprove: (project: Project) => setImproveProject(project),
    };
    const templateOf = (p: Project) => {
        const preset = presetCatalog.find((item) => item.id === p.presetId);
        return preset ? { label: preset.labelIt || preset.label, category: preset.categoryLabel } : undefined;
    };

    return (
        <div className="min-h-screen bg-background">
            {token ? (
                <PasswordChangeDialog
                    open={passwordChangeRequired}
                    token={token}
                    onCompleted={() => setPasswordChangeRequiredState(false)}
                />
            ) : null}
            {token ? (
                <Dialog open={brandOpen} onOpenChange={setBrandOpen}>
                    <DialogContent className="max-w-lg w-full">
                        <DialogHeader>
                            <DialogTitle>My Brand Identity</DialogTitle>
                            <DialogDescription className="text-xs">
                                User-scoped brand assets are injected into all your projects, after platform-level assets and before project-specific ones.
                            </DialogDescription>
                        </DialogHeader>
                        <BrandAssetsManager scope="user" token={token} allowFileUpload={true} />
                    </DialogContent>
                </Dialog>
            ) : null}
            <Dialog open={welcomePrefsOpen && !passwordChangeRequired} onOpenChange={setWelcomePrefsOpen}>
                <DialogContent className="max-w-md w-full">
                    <DialogHeader>
                        <DialogTitle>{t("dashboard.welcomePrefs.title")}</DialogTitle>
                        <DialogDescription>{t("dashboard.welcomePrefs.description")}</DialogDescription>
                    </DialogHeader>
                    {/* "Not now" is the primary action on purpose: starting to build is the default path. */}
                    <DialogFooter className="flex-row justify-between gap-2 sm:justify-between sm:space-x-0">
                        <Button variant="outline" onClick={() => router.push("/onboarding")}>
                            {t("dashboard.welcomePrefs.yes")}
                        </Button>
                        <Button autoFocus onClick={() => setWelcomePrefsOpen(false)}>
                            {t("dashboard.welcomePrefs.notNow")}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {uiBeta ? (
                <AppBar
                    canAccessSuperadmin={canAccessSuperadmin}
                    searchEntries={searchIndex}
                    templates={expertTemplates}
                    onSearchPick={(entry) => {
                        if (entry.kind === "project") {
                            const project = projects.find((item) => item.id === entry.id);
                            if (project) handleOpenProject(project);
                        } else {
                            handleCreateFromPreset(entry.id, entry.label);
                        }
                    }}
                    onNewBlankProject={openBlankProject}
                    onCreateFromTemplate={(template: TopTemplate) => handleCreateFromPreset(template.id, template.label)}
                    onShowAllTemplates={() => { setDashTab("templates"); scrollTo(tabsRef); }}
                    onOpenBrand={() => setBrandOpen(true)}
                    onOpenUsage={() => { setDashTab("usage"); scrollTo(tabsRef); }}
                    onOpenKiosk={openKiosk}
                    onLogout={handleLogout}
                />
            ) : (
            /* Fixed header — always above everything (z-50) */
            <header className="fixed top-0 left-0 right-0 z-50 h-[56px] bg-card border-b border-border px-6 flex items-center justify-between">
                <div className="flex items-center gap-2">
                    <span className="text-xl leading-none">🐱</span>
                    <span className="font-bold text-foreground text-sm tracking-tight">{t("brand.name")}</span>
                    <VersionBadge className="ml-1" />
                </div>
                <div className="flex items-center gap-2">
                    <LanguageSwitcher className="mr-1" />
                    {token ? (
                        <Button variant="ghost" size="sm" onClick={() => setBrandOpen(true)}>Brand</Button>
                    ) : null}
                    <Button variant="ghost" size="sm" onClick={() => router.push("/onboarding?edit=1")}>
                        {t("dashboard.stylePrefs")}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => router.push("/arcade")}>
                        🎮 {t("dashboard.arcade")}
                    </Button>
                    {canAccessSuperadmin ? (
                        <Button variant="outline" size="sm" onClick={() => router.push("/admin")}>{t("dashboard.superadmin")}</Button>
                    ) : null}
                    <Button
                        variant="outline"
                        size="sm"
                        className="gap-1"
                        onClick={() => {
                            setCreateDestination("launch");
                            setCreateOpen(true);
                        }}
                    >
                        <Rocket className="h-3.5 w-3.5" />
                        {t("dashboard.guidedMode")}
                    </Button>
                    <Button
                        size="sm"
                        className="gap-1"
                        onClick={() => {
                            setCreateDestination("workspace");
                            setCreateOpen(true);
                        }}
                    >
                        <Plus className="h-3.5 w-3.5" />
                        {t("dashboard.newProject")}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={handleLogout}>
                        {t("dashboard.logout")}
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => setUiBeta(true)}>
                        {t("shell.beta.try")}
                    </Button>
                </div>
            </header>
            )}

            {/* Page body — push below fixed header */}
            <div className="pt-[56px]">
                {/* VibeCore — sticky: stays pinned as legacy dashboard scrolls over it */}
                {token ? (
                    <div
                        className="sticky top-[56px] overflow-hidden"
                        style={{ height: "calc(100dvh - 56px)", zIndex: 0 }}
                    >
                        <VibeCoreEntry
                            token={token}
                            mode={entryMode}
                            onModeChange={handleEntryModeChange}
                            staticBackground={uiBeta}
                            cmdKFocus={!uiBeta}
                            modelSlot={uiBeta ? (control) => <ModelChip control={control} /> : undefined}
                            composerGenerator={uiBeta ? SITE_GENERATOR : undefined}
                            heroSlot={uiBeta ? (busy) => (
                                <div className="mb-3 flex justify-center">
                                    <AndySprite state={busy ? "typing" : "idle"} />
                                </div>
                            ) : undefined}
                            belowComposerSlot={uiBeta ? (
                                <ModeBar
                                    value={entryMode === "guided" ? "guided" : "vibe"}
                                    onChange={(next) => {
                                        if (next === "guided") handleEntryModeChange("guided");
                                        else if (next === "expert") openBlankProject();
                                        else handleEntryModeChange("vibe");
                                    }}
                                />
                            ) : undefined}
                        />
                    </div>
                ) : null}

                {uiBeta && token ? (
                    <main className="relative z-10 mx-auto min-h-[calc(100dvh-56px)] w-full max-w-screen-2xl bg-background px-10 pb-24 pt-10">
                        <KpiStrip token={token} onOpen={() => { setDashTab("usage"); scrollTo(tabsRef); }} />
                        <div ref={tabsRef} className="scroll-mt-16">
                            <DashboardTabs<DashTab>
                                value={dashTab}
                                onChange={setDashTab}
                                tabs={[
                                    { id: "projects", label: t("dashboard.projects.title"), icon: <FolderOpen className="h-4 w-4" />, count: projects.length },
                                    { id: "templates", label: t("dashboardV2.tabs.templates"), icon: <LayoutTemplate className="h-4 w-4" /> },
                                    { id: "kiosks", label: t("kioskHub.tab.title"), icon: <MonitorPlay className="h-4 w-4" />, count: kiosks?.length },
                                    { id: "usage", label: t("dashboardV2.tabs.usage"), icon: <Gauge className="h-4 w-4" /> },
                                    { id: "guide", label: t("dashboardV2.tabs.guide"), icon: <PlayCircle className="h-4 w-4" />, count: guideNews > 0 ? guideNews : undefined },
                                ]}
                            />
                        </div>
                        {dashTab === "projects" ? (
                            sortedProjects.length === 0 ? (
                                <div className="rounded-xl border border-dashed border-border-strong py-24 text-center">
                                    <p className="mb-4 text-body text-muted-strong">{t("dashboard.projects.empty")}</p>
                                    <Button onClick={openBlankProject}>{t("dashboard.projects.createFirst")}</Button>
                                </div>
                            ) : (
                                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                                    {sortedProjects.map((p) => (
                                        <ProjectCardV2 key={p.id} project={p} template={templateOf(p)} activeRun={activeRunByProject.get(p.id)} {...projectHandlers} />
                                    ))}
                                </div>
                            )
                        ) : null}
                        {dashTab === "templates" ? <div className="space-y-4">{presetCatalogView}</div> : null}
                        {dashTab === "kiosks" ? (
                            <KioskTab kiosks={kiosks} projects={projects}
                                onOpen={(kiosk) => setKioskHub({ kioskId: kiosk.id, section: "info" })}
                                onCreate={() => setKioskCreateOpen(true)} />
                        ) : null}
                        {dashTab === "usage" ? <UsageDashboard token={token} /> : null}
                        {dashTab === "guide" ? (
                            <GuideTab onSeen={markGuideSeen} />
                        ) : null}
                    </main>
                ) : (
                /* Legacy dashboard — slides over the VibeCore as user scrolls */
                <main
                    className="relative bg-background px-10 py-12 pb-24 w-full max-w-screen-2xl mx-auto"
                    style={{ zIndex: 10, minHeight: "calc(100dvh - 56px)" }}
                >
                {/* Hero */}
                <section className="mb-12">
                    <h1 className="text-3xl font-bold text-foreground mb-2">{t("dashboard.hero.title")}</h1>
                    <p className="text-muted-foreground">
                        {projects.length === 0
                            ? t("dashboard.hero.empty")
                            : t("dashboard.hero.count_other", { count: projects.length })}
                    </p>
                </section>

                {/* The user's own consumption: before the templates, below the full-screen Vibe entry */}
                {token ? (
                    <section className="mb-12">
                        <UsageDashboard token={token} />
                    </section>
                ) : null}

                {/* Guide banner */}
                <section className="mb-12">
                    <GuideBanner
                        videoUrl="https://youtu.be/TQqWJOub7gQ"
                        title={t("guide.title")}
                        subtitle={t("guide.subtitle")}
                        ctaLabel={t("guide.cta")}
                    />
                </section>

                {/* Preset section */}
                <section className="mb-16 space-y-4">
                    <div>
                        <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                            {t("dashboard.presets.title")}
                        </h2>
                    </div>

                    {presetCatalogView}
                </section>

                {/* Projects grid */}
                <section>
                    <h2 className="text-lg font-semibold text-foreground mb-8 flex items-center gap-3">
                        {t("dashboard.projects.title")}
                        {projects.length > 0 && (
                            <span className="text-sm font-normal text-muted-foreground">({projects.length})</span>
                        )}
                    </h2>
                    {sortedProjects.length === 0 ? (
                        <div className="text-center py-28 border border-dashed border-border rounded-2xl">
                            <p className="text-muted-foreground mb-4">{t("dashboard.projects.empty")}</p>
                            <Button onClick={() => setCreateOpen(true)}>{t("dashboard.projects.createFirst")}</Button>
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-8">
                            {sortedProjects.map((p) => (
                                <ProjectCard
                                    key={p.id}
                                    project={p}
                                    onOpen={handleOpenProject}
                                    onDuplicate={handleDuplicate}
                                    onDelete={handleDelete}
                                    onCopyPrompt={handleCopyPrompt}
                                    onOpenSettings={(project) => setHubProject({ project, location: { tab: "info" } })}
                                    template={(() => {
                                        const preset = presetCatalog.find((item) => item.id === p.presetId);
                                        return preset ? { label: preset.labelIt || preset.label, category: preset.categoryLabel } : undefined;
                                    })()}
                                    onOpenData={(project) => setHubProject({ project, location: { tab: "dati" } })}
                                />
                            ))}
                        </div>
                    )}
                </section>
            </main>
                )}
            </div>{/* end pt-[56px] */}

            {hubProject ? (
                <ProjectHubDialog
                    open
                    layout={uiBeta ? "sidebar" : "tabs"}
                    projectId={hubProject.project.id}
                    projectName={hubProject.project.name}
                    location={hubProject.location}
                    onNavigate={(location) => setHubProject((current) => (current ? { ...current, location } : current))}
                    onClose={() => setHubProject(null)}
                    onRename={(name) => {
                        const id = hubProject.project.id;
                        setProjects((list) => list.map((p) => (p.id === id ? { ...p, name } : p)));
                        setHubProject((current) => (current ? { ...current, project: { ...current.project, name } } : current));
                    }}
                    onCoverChanged={(coverAssetId) => {
                        const id = hubProject.project.id;
                        setProjects((list) => list.map((p) => (p.id === id ? { ...p, coverAssetId } : p)));
                    }}
                    facts={{
                        publishedUrl: hubProject.project.publishedUrl,
                        totalCostEur: hubProject.project.totalCostEur,
                        thumbnailSnapshotId: hubProject.project.activeThumbnailSnapshotId,
                    }}
                />
            ) : null}

            {uiBeta && token ? (
                <KioskCreateDialog open={kioskCreateOpen} token={token} onOpenChange={setKioskCreateOpen}
                    onCreated={(kiosk) => {
                        setKiosks((list) => [...(list ?? []), kiosk]);
                        setKioskCreateOpen(false);
                        setKioskHub({ kioskId: kiosk.id, section: "info" });
                    }} />
            ) : null}
            {(() => {
                const kiosk = kioskHub ? kiosks?.find((item) => item.id === kioskHub.kioskId) : undefined;
                return uiBeta && token && kioskHub && kiosk ? (
                    <KioskHubDialog
                        token={token}
                        kiosk={kiosk}
                        projects={projects}
                        section={kioskHub.section}
                        onSection={(section) => setKioskHub((current) => (current ? { ...current, section } : current))}
                        onClose={() => setKioskHub(null)}
                        onChanged={(updated) => setKiosks((list) => list?.map((item) => (item.id === updated.id ? updated : item)) ?? list)}
                        onDeleted={(id) => {
                            setKioskHub(null);
                            setKiosks((list) => list?.filter((item) => item.id !== id) ?? list);
                        }}
                    />
                ) : null;
            })()}

            {/* Footer bar (classic only: the new interface shows the count on the Progetti tab) */}
            {uiBeta ? null : (
            <footer className="fixed bottom-0 left-0 right-0 z-30 bg-card/90 backdrop-blur-sm border-t border-border h-12 flex items-center px-8 gap-4">
                {projects.length > 0 && (
                    <span className="ml-auto text-xs text-muted-foreground">
                        {t("dashboard.footer.count_other", { count: projects.length })}
                    </span>
                )}
            </footer>
            )}

            {/* Tips FAB — rendered outside the footer to avoid backdrop-filter containment */}
            {uiBeta ? null : <TipsFab />}

            {/* Create project modal */}
            <Dialog open={createOpen} onOpenChange={(open) => {
                setCreateOpen(open);
                if (!open) {
                    // If Guided mode dialog was dismissed, return to Vibe
                    if (createDestination === "launch") {
                        setEntryMode("vibe");
                        saveMode("vibe");
                    }
                    setSelectedPresetId(undefined);
                    setCreateDestination("workspace");
                }
            }}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>{t("dashboard.modal.title")}</DialogTitle>
                        <DialogDescription>
                            {selectedPresetId
                                ? t("dashboard.modal.descPreset", { preset: selectedPresetLabel ?? selectedPresetId })
                                : t("dashboard.modal.descBlank")}
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={handleCreateProject} className="space-y-4">
                        <Input
                            ref={createInputRef}
                            type="text"
                            placeholder={t("dashboard.modal.placeholder")}
                            value={newProjectName}
                            onChange={(e) => setNewProjectName(e.target.value)}
                            onInput={(e) => setNewProjectName((e.target as HTMLInputElement).value)}
                            minLength={3}
                            maxLength={80}
                            required
                        />
                        {newProjectName.trim().length > 0 && !isValidProjectName(newProjectName) ? (
                            <p role="status" className="m-0 text-xs text-muted-foreground">{t("dashboard.modal.nameTooShort", { min: 3 })}</p>
                        ) : null}
                        <DialogFooter>
                            <Button type="button" variant="ghost" onClick={() => setCreateOpen(false)}>
                                {t("dashboard.modal.cancel")}
                            </Button>
                            <Button type="submit" variant="outline" disabled={creating || !isValidProjectName(newProjectName)} onClick={() => setCreateDestination("launch")}>
                                {creating ? t("dashboard.modal.creating") : t("dashboard.modal.startGuided")}
                            </Button>
                            <Button type="submit" disabled={creating || !isValidProjectName(newProjectName)} onClick={() => setCreateDestination("workspace")}>
                                {creating ? t("dashboard.modal.creating") : t("dashboard.modal.create")}
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>

            {/* Toast notifications */}
            {improveProject && token ? (
                <ArcadeImproveSheet
                    token={token}
                    projectId={improveProject.id}
                    gameName={improveProject.name}
                    lang={i18n.language?.startsWith("en") ? "en" : "it"}
                    issues={[]}
                    hung={false}
                    onClose={() => setImproveProject(null)}
                    onSent={() => {
                        showToast(t("arcade.improve.started", { name: improveProject.name }), true);
                        setImproveProject(null);
                    }}
                />
            ) : null}
            {toast && (
                <div
                    className={`fixed bottom-16 right-5 z-50 flex items-center gap-2 px-4 py-3 rounded-xl shadow-lg text-sm font-medium transition-all ${
                        toast.ok
                            ? "bg-success text-white"
                            : "bg-destructive text-destructive-foreground"
                    }`}
                >
                    <span>{toast.ok ? "✓" : "✗"}</span>
                    <span>{toast.msg}</span>
                </div>
            )}
        </div>
    );
}
