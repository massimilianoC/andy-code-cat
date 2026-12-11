"use client";

import Link from "next/link";
import { AdminTabs, NotEnforcedNotice } from "@/components/admin/AdminUi";
import { AdminHeader } from "@/components/admin-v2/AdminHeader";
import { useAdminV2 } from "@/components/admin-v2/AdminV2Context";
import { useCloseOnEscape } from "@/components/admin-v2/useCloseOnEscape";
import UserAnalyticsPanel from "@/components/admin/UserAnalyticsPanel";
import { UserCreditsPanel } from "@/components/admin-v2/UserCreditsPanel";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { getToken } from "@/lib/token-store";
import {
    listAdminUsers,
    getAdminUser,
    adminBlockUser,
    adminCreateUser,
    adminDeleteUser,
    adminResetUserPassword,
    adminSetUserLimits,
    adminSetUserPasswordResetRequired,
    adminSetUserRoles,
    adminUpdateUserProfile,
    type AdminUserDto,
    type AdminUserDetailDto,
    type ListUsersResult,
    type UserLimitsDto,
} from "@/lib/api/admin";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import { accountHubHref } from "@/lib/account/accountHub";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";

const PAGE_SIZE = 20;

type ConfirmAction =
    | "block-toggle"
    | "save-profile"
    | "save-roles"
    | "save-limits"
    | "reset-password"
    | "toggle-password-reset"
    | "delete-user";

type SidebarTab = "identity" | "permissions" | "resources" | "analytics" | "credits";

const SIDEBAR_TABS: { id: SidebarTab; label: string }[] = [
    { id: "identity", label: "Identity" },
    { id: "permissions", label: "Permissions" },
    { id: "resources", label: "Projects & usage" },
    { id: "analytics", label: "Analytics" },
    { id: "credits", label: "Credits" },
];

export default function AdminUsersPage() {
    const { t } = useTranslation();
    const [result, setResult] = useState<ListUsersResult | null>(null);
    const [page, setPage] = useState(1);
    const [search, setSearch] = useState("");
    const [roleFilter, setRoleFilter] = useState("");
    const [blockedFilter, setBlockedFilter] = useState<"" | "true" | "false">("");
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // Create user dialog
    const [showCreate, setShowCreate] = useState(false);
    const [createForm, setCreateForm] = useState({ email: "", password: "", firstName: "", lastName: "" });
    const [createError, setCreateError] = useState<string | null>(null);
    const [creating, setCreating] = useState(false);

    // Sidebar state
    const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
    const [selectedUser, setSelectedUser] = useState<AdminUserDetailDto | null>(null);
    const [detailLoading, setDetailLoading] = useState(false);
    const [detailError, setDetailError] = useState<string | null>(null);
    const [actionLoading, setActionLoading] = useState(false);
    const [actionMessage, setActionMessage] = useState<string | null>(null);
    const [sidebarTab, setSidebarTab] = useState<SidebarTab>("identity");

    // Form state per tab
    const [profileForm, setProfileForm] = useState({ email: "", firstName: "", lastName: "", emailVerified: false });
    const [selectedRoles, setSelectedRoles] = useState<string[]>([]);
    const [limitsForm, setLimitsForm] = useState<Partial<UserLimitsDto>>({});
    const [passwordResetForm, setPasswordResetForm] = useState({ newPassword: "", requireChangeOnNextLogin: true });
    const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);

    async function fetchUsers() {
        const token = getToken();
        if (!token) return;
        setLoading(true);
        setError(null);
        try {
            const next = await listAdminUsers(token, {
                page,
                limit: PAGE_SIZE,
                search: search || undefined,
                role: roleFilter || undefined,
                isBlocked: blockedFilter === "" ? undefined : blockedFilter === "true",
            });
            setResult(next);
        } catch (e: unknown) {
            setError(e instanceof Error ? e.message : t("adminPages.common.loadFailed"));
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => {
        void fetchUsers();
    }, [page, search, roleFilter, blockedFilter]);

    // "View owner in Users" on /admin/projects links here with ?highlight=<userId>: open that
    // user's detail directly instead of leaving the superadmin to search for them.
    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        const highlighted = params.get("highlight")?.trim();
        if (highlighted && /^[A-Za-z0-9_-]{1,64}$/.test(highlighted)) void loadUserDetail(highlighted);
        // The overview's "Bloccati" tile (new interface) opens the list filtered on blocked users.
        if (params.get("blocked") === "true") setBlockedFilter("true");
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    async function loadUserDetail(userId: string) {
        const token = getToken();
        if (!token) return;

        setSelectedUserId(userId);
        setDetailLoading(true);
        setDetailError(null);
        setActionMessage(null);
        setSidebarTab("identity");

        try {
            const detail = await getAdminUser(token, userId);
            setSelectedUser(detail);
            setProfileForm({
                email: detail.email,
                firstName: detail.firstName ?? "",
                lastName: detail.lastName ?? "",
                emailVerified: detail.emailVerified,
            });
            setSelectedRoles(detail.roles);
            setLimitsForm(detail.limits ?? {});
            setPasswordResetForm({ newPassword: "", requireChangeOnNextLogin: true });
        } catch (e: unknown) {
            setDetailError(e instanceof Error ? e.message : t("adminPages.users.loadDetailFailed"));
        } finally {
            setDetailLoading(false);
        }
    }

    async function handleCreate() {
        const token = getToken();
        if (!token) return;
        setCreateError(null);
        setCreating(true);
        try {
            await adminCreateUser(token, createForm);
            setShowCreate(false);
            setCreateForm({ email: "", password: "", firstName: "", lastName: "" });
            fetchUsers();
        } catch (e: unknown) {
            setCreateError(e instanceof Error ? e.message : t("adminPages.users.createFailed"));
        } finally {
            setCreating(false);
        }
    }

    function closeSidebar() {
        setSelectedUserId(null);
        setSelectedUser(null);
        setDetailError(null);
        setActionMessage(null);
        setConfirmAction(null);
    }

    function toggleRole(role: string) {
        setSelectedRoles((prev) =>
            prev.includes(role) ? prev.filter((item) => item !== role) : [...prev, role]
        );
    }

    function getConfirmCopy(action: ConfirmAction): { title: string; description: string } {
        if (!selectedUser) return { title: t("adminPages.users.confirm.title"), description: t("adminPages.users.confirm.description") };
        const email = selectedUser.email;

        switch (action) {
            case "block-toggle":
                return {
                    title: selectedUser.isBlocked ? t("adminPages.users.confirm.unblockTitle") : t("adminPages.users.confirm.blockTitle"),
                    description: selectedUser.isBlocked
                        ? t("adminPages.users.confirm.unblockDesc", { email })
                        : t("adminPages.users.confirm.blockDesc", { email }),
                };
            case "save-profile":
                return {
                    title: t("adminPages.users.confirm.profileTitle"),
                    description: t("adminPages.users.confirm.profileDesc", { email }),
                };
            case "save-roles":
                return { title: t("adminPages.users.confirm.rolesTitle"), description: t("adminPages.users.confirm.rolesDesc", { email }) };
            case "save-limits":
                return { title: t("adminPages.users.confirm.limitsTitle"), description: t("adminPages.users.confirm.limitsDesc", { email }) };
            case "reset-password":
                return { title: t("adminPages.users.confirm.resetTitle"), description: t("adminPages.users.confirm.resetDesc", { email }) };
            case "toggle-password-reset":
                return {
                    title: selectedUser.requiresPasswordChange ? t("adminPages.users.confirm.clearForceTitle") : t("adminPages.users.confirm.forceTitle"),
                    description: selectedUser.requiresPasswordChange
                        ? t("adminPages.users.confirm.clearForceDesc", { email })
                        : t("adminPages.users.confirm.forceDesc", { email }),
                };
            case "delete-user":
                return { title: t("adminPages.users.confirm.deleteTitle"), description: t("adminPages.users.confirm.deleteDesc", { email }) };
        }
    }

    async function executeConfirmedAction() {
        if (!confirmAction || !selectedUser) return;
        const token = getToken();
        if (!token) return;

        setActionLoading(true);
        setDetailError(null);
        setActionMessage(null);

        try {
            switch (confirmAction) {
                case "block-toggle":
                    await adminBlockUser(token, selectedUser.id, !selectedUser.isBlocked);
                    setActionMessage(selectedUser.isBlocked ? t("adminPages.users.msg.restored") : t("adminPages.users.msg.blocked"));
                    break;
                case "save-profile":
                    await adminUpdateUserProfile(token, selectedUser.id, {
                        email: profileForm.email.trim(),
                        firstName: profileForm.firstName.trim() || null,
                        lastName: profileForm.lastName.trim() || null,
                        emailVerified: profileForm.emailVerified,
                    });
                    setActionMessage(t("adminPages.users.msg.profile"));
                    break;
                case "save-roles":
                    await adminSetUserRoles(token, selectedUser.id, selectedRoles);
                    setActionMessage(t("adminPages.users.msg.roles"));
                    break;
                case "save-limits":
                    await adminSetUserLimits(token, selectedUser.id, limitsForm);
                    setActionMessage(t("adminPages.users.msg.limits"));
                    break;
                case "reset-password":
                    await adminResetUserPassword(token, selectedUser.id, {
                        newPassword: passwordResetForm.newPassword,
                        requireChangeOnNextLogin: passwordResetForm.requireChangeOnNextLogin,
                    });
                    setPasswordResetForm({ newPassword: "", requireChangeOnNextLogin: true });
                    setActionMessage(t("adminPages.users.msg.reset"));
                    break;
                case "toggle-password-reset":
                    await adminSetUserPasswordResetRequired(token, selectedUser.id, !selectedUser.requiresPasswordChange);
                    setActionMessage(selectedUser.requiresPasswordChange ? t("adminPages.users.msg.forceRemoved") : t("adminPages.users.msg.forceSet"));
                    break;
                case "delete-user":
                    await adminDeleteUser(token, selectedUser.id);
                    closeSidebar();
                    await fetchUsers();
                    return;
            }

            await fetchUsers();
            await loadUserDetail(selectedUser.id);
        } catch (e: unknown) {
            setDetailError(e instanceof Error ? e.message : t("adminPages.common.actionFailed"));
        } finally {
            setConfirmAction(null);
            setActionLoading(false);
        }
    }

    // New interface: the panel sits below the global bar and Esc closes it (manual §7).
    const { beta } = useAdminV2();
    useCloseOnEscape(beta && selectedUserId !== null, closeSidebar);

    const totalPages = result ? Math.ceil(result.total / PAGE_SIZE) : 1;
    const confirmCopy = confirmAction ? getConfirmCopy(confirmAction) : null;
    const sidebarTabs = SIDEBAR_TABS.map((tab) => ({ ...tab, label: t(`adminPages.users.tabs.${tab.id}`) }));

    return (
        <div className={cn("relative space-y-6", selectedUserId && (beta ? "xl:pr-[33rem]" : "xl:pr-[42rem]"))}>
            <AdminHeader
                eyebrow={t("adminPages.common.manage")}
                title={t("adminV2.sections.users.title")}
                description={t("adminPages.users.description")}
                actions={<Button onClick={() => setShowCreate(true)}>{t("adminPages.users.create")}</Button>}
            />

            {/* Filters */}
            <div className="flex flex-wrap gap-3 items-end">
                <div className="flex flex-col gap-1">
                    <Label className="text-xs">{t("adminPages.common.search")}</Label>
                    <Input
                        placeholder={t("adminPages.users.searchPlaceholder")}
                        value={search}
                        onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                        className="w-52"
                    />
                </div>
                <div className="flex flex-col gap-1">
                    <Label className="text-xs">{t("adminPages.users.role")}</Label>
                    <select
                        value={roleFilter}
                        onChange={(e) => { setRoleFilter(e.target.value); setPage(1); }}
                        className="h-10 rounded-md border border-input bg-background px-3 text-sm text-foreground"
                    >
                        <option value="">{t("adminPages.users.allRoles")}</option>
                        <option value="user">user</option>
                        <option value="admin">admin</option>
                        <option value="superadmin">superadmin</option>
                    </select>
                </div>
                <div className="flex flex-col gap-1">
                    <Label className="text-xs">{t("adminPages.common.status")}</Label>
                    <select
                        value={blockedFilter}
                        onChange={(e) => { setBlockedFilter(e.target.value as "" | "true" | "false"); setPage(1); }}
                        className="h-10 rounded-md border border-input bg-background px-3 text-sm text-foreground"
                    >
                        <option value="">{t("adminPages.common.all")}</option>
                        <option value="false">{t("adminPages.users.active")}</option>
                        <option value="true">{t("adminPages.users.blocked")}</option>
                    </select>
                </div>
            </div>

            {/* Table */}
            {loading && <p className="text-muted-foreground text-sm">{t("adminPages.common.loading")}</p>}
            {error && <p className="text-destructive text-sm">{error}</p>}
            {!loading && result && (
                <>
                    <div className={cn("rounded-md border border-border", beta ? "overflow-x-auto" : "overflow-hidden")}>
                        <table className="w-full text-sm">
                            <thead className="bg-card text-muted-foreground">
                                <tr>
                                    <th className="px-4 py-2 text-left font-medium">{t("adminPages.common.email")}</th>
                                    <th className="px-4 py-2 text-left font-medium">{t("adminPages.common.name")}</th>
                                    <th className="px-4 py-2 text-left font-medium">{t("adminPages.users.roles")}</th>
                                    <th className="px-4 py-2 text-left font-medium">{t("adminPages.common.status")}</th>
                                    <th className="px-4 py-2 text-left font-medium">{t("adminPages.users.verifiedCol")}</th>
                                    <th className="px-4 py-2 text-right font-medium">{t("adminPages.common.actions")}</th>
                                </tr>
                            </thead>
                            <tbody>
                                {result.users.map((u) => (
                                    <tr
                                        key={u.id}
                                        className={`border-t border-border transition-colors cursor-pointer ${selectedUserId === u.id ? "bg-card" : "hover:bg-card/50"}`}
                                        onClick={() => loadUserDetail(u.id)}
                                    >
                                        <td className="px-4 py-2 font-mono text-xs">{u.email}</td>
                                        <td className="px-4 py-2 text-muted-foreground">
                                            {[u.firstName, u.lastName].filter(Boolean).join(" ") || "—"}
                                        </td>
                                        <td className="px-4 py-2">
                                            <div className="flex gap-1 flex-wrap">
                                                {u.roles.map((r) => (
                                                    <Badge key={r} variant="secondary" className="text-xs">{r}</Badge>
                                                ))}
                                            </div>
                                        </td>
                                        <td className="px-4 py-2">
                                            {u.isBlocked
                                                ? <Badge variant="destructive" className="text-xs">{t("adminPages.users.blocked")}</Badge>
                                                : <Badge variant="outline" className="text-xs text-green-400 border-green-400">{t("adminPages.users.active")}</Badge>
                                            }
                                        </td>
                                        <td className="px-4 py-2 text-muted-foreground text-xs">
                                            {u.emailVerified ? "✓" : "✗"}
                                        </td>
                                        <td className="px-4 py-2 text-right">
                                            <div className="flex gap-2 justify-end">
                                                <Button
                                                    variant={u.isBlocked ? "outline" : "destructive"}
                                                    size="sm"
                                                    onClick={async (event) => {
                                                        event.stopPropagation();
                                                        await loadUserDetail(u.id);
                                                        setConfirmAction("block-toggle");
                                                    }}
                                                >
                                                    {u.isBlocked ? t("adminPages.users.unblock") : t("adminPages.users.block")}
                                                </Button>
                                                <Button
                                                    variant="ghost"
                                                    size="sm"
                                                    onClick={(event) => {
                                                        event.stopPropagation();
                                                        loadUserDetail(u.id);
                                                    }}
                                                >
                                                    {t("adminPages.common.open")}
                                                </Button>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                                {result.users.length === 0 && (
                                    <tr>
                                        <td colSpan={6} className="px-4 py-6 text-center text-muted-foreground">
                                            {t("adminPages.users.none")}
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>

                    {totalPages > 1 && (
                        <div className="flex items-center gap-3 text-sm">
                            <Button variant="outline" size="sm" onClick={() => setPage((p) => p - 1)} disabled={page <= 1}>{t("adminPages.common.previous")}</Button>
                            <span className="text-muted-foreground">{t("adminPages.common.pageOf", { page, total: totalPages })}</span>
                            <Button variant="outline" size="sm" onClick={() => setPage((p) => p + 1)} disabled={page >= totalPages}>{t("adminPages.common.next")}</Button>
                        </div>
                    )}
                    <p className="text-xs text-muted-foreground">{t("adminPages.users.total", { count: result.total })}</p>
                </>
            )}

            {/* ── Wide user sidebar ─────────────────────────────────────────────── */}
            {selectedUserId && (
                <>
                    <div className={cn("fixed inset-0 z-30 bg-background/60 backdrop-blur-sm xl:hidden", beta && "top-14")} onClick={closeSidebar} />
                    <aside className={cn("fixed right-0 top-0 z-40 h-full w-full max-w-xl border-l border-border bg-background shadow-2xl xl:w-[40rem]", beta && "!mt-0 bottom-0 top-14 h-auto border-0 border-l border-solid border-border-strong xl:w-[32rem]")}>
                        <div className="flex h-full flex-col">

                            {/* Sidebar header */}
                            <div className="shrink-0 border-b border-border px-5 py-4">
                                <div className="flex items-start justify-between gap-3">
                                    <div className="min-w-0">
                                        <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">{t("adminPages.users.panel.eyebrow")}</p>
                                        <h2 className="text-base font-semibold truncate">{selectedUser?.email ?? t("adminPages.common.loading")}</h2>
                                        {selectedUser && (
                                            <div className="flex flex-wrap gap-1.5 mt-1.5">
                                                <Badge variant={selectedUser.isBlocked ? "destructive" : "outline"} className="text-xs">
                                                    {selectedUser.isBlocked ? t("adminPages.users.blocked") : t("adminPages.users.active")}
                                                </Badge>
                                                <Badge variant={selectedUser.emailVerified ? "outline" : "secondary"} className="text-xs">
                                                    {selectedUser.emailVerified ? t("adminPages.users.panel.verified") : t("adminPages.users.panel.unverified")}
                                                </Badge>
                                                {selectedUser.requiresPasswordChange && (
                                                    <Badge variant="secondary" className="text-xs">{t("adminPages.users.panel.resetRequired")}</Badge>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                    <div className="flex shrink-0 items-center gap-1">
                                        {/* The account's Hub, as the superadmin sees it (ACCOUNT_HUB_AND_PROJECT_TREE.md AH1). */}
                                        {selectedUser ? (
                                            <Button asChild variant="outline" size="sm">
                                                <Link href={accountHubHref({ section: "info", userId: selectedUser.id })}>{t("adminPages.users.panel.openAccountHub")}</Link>
                                            </Button>
                                        ) : null}
                                        <Button variant="ghost" size="sm" onClick={closeSidebar} className="shrink-0">{t("adminPages.common.close")}</Button>
                                    </div>
                                </div>
                            </div>

                            {/* Tab bar */}
                            {selectedUser && !detailLoading && (
                                <div className="shrink-0 px-5 pt-2">
                                    <AdminTabs<SidebarTab> tabs={sidebarTabs} value={sidebarTab} onChange={setSidebarTab} className="mb-0" />
                                </div>
                            )}

                            <ScrollArea className="flex-1">
                                <div className="p-5 space-y-4">
                                    {detailLoading && <p className="text-sm text-muted-foreground">{t("adminPages.users.panel.loadingDetail")}</p>}
                                    {detailError && <p className="text-sm text-destructive">{detailError}</p>}
                                    {actionMessage && (
                                        <div className="rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground">
                                            {actionMessage}
                                        </div>
                                    )}

                                    {selectedUser && !detailLoading && (
                                        <>
                                            {/* ── Tab: Identity ── */}
                                            {sidebarTab === "identity" && (
                                                <div className="space-y-4">
                                                    {/* Status controls */}
                                                    <Card>
                                                        <CardHeader className="pb-2">
                                                            <CardTitle className="text-sm">{t("adminPages.users.panel.accountStatus")}</CardTitle>
                                                        </CardHeader>
                                                        <CardContent className="space-y-3">
                                                            <p className="text-xs text-muted-foreground">
                                                                {t("adminPages.common.createdAt", { date: new Date(selectedUser.createdAt).toLocaleString() })}
                                                            </p>
                                                            <div className="grid grid-cols-2 gap-2">
                                                                <Button
                                                                    variant={selectedUser.isBlocked ? "outline" : "destructive"}
                                                                    size="sm"
                                                                    onClick={() => setConfirmAction("block-toggle")}
                                                                    disabled={actionLoading}
                                                                >
                                                                    {selectedUser.isBlocked ? t("adminPages.users.confirm.unblockTitle") : t("adminPages.users.confirm.blockTitle")}
                                                                </Button>
                                                                <Button
                                                                    variant="outline"
                                                                    size="sm"
                                                                    onClick={() => setConfirmAction("toggle-password-reset")}
                                                                    disabled={actionLoading}
                                                                >
                                                                    {selectedUser.requiresPasswordChange ? t("adminPages.users.panel.clearReset") : t("adminPages.users.panel.forceReset")}
                                                                </Button>
                                                            </div>
                                                        </CardContent>
                                                    </Card>

                                                    {/* Profile form */}
                                                    <Card>
                                                        <CardHeader className="pb-2">
                                                            <CardTitle className="text-sm">{t("adminPages.users.panel.profile")}</CardTitle>
                                                        </CardHeader>
                                                        <CardContent className="space-y-3">
                                                            <div className="space-y-1">
                                                                <Label htmlFor="au-email">{t("adminPages.common.email")}</Label>
                                                                <Input
                                                                    id="au-email"
                                                                    type="email"
                                                                    value={profileForm.email}
                                                                    onChange={(e) => setProfileForm((f) => ({ ...f, email: e.target.value }))}
                                                                />
                                                            </div>
                                                            <div className="grid grid-cols-2 gap-3">
                                                                <div className="space-y-1">
                                                                    <Label htmlFor="au-first">{t("adminPages.users.panel.firstName")}</Label>
                                                                    <Input
                                                                        id="au-first"
                                                                        value={profileForm.firstName}
                                                                        onChange={(e) => setProfileForm((f) => ({ ...f, firstName: e.target.value }))}
                                                                    />
                                                                </div>
                                                                <div className="space-y-1">
                                                                    <Label htmlFor="au-last">{t("adminPages.users.panel.lastName")}</Label>
                                                                    <Input
                                                                        id="au-last"
                                                                        value={profileForm.lastName}
                                                                        onChange={(e) => setProfileForm((f) => ({ ...f, lastName: e.target.value }))}
                                                                    />
                                                                </div>
                                                            </div>
                                                            <div className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-sm">
                                                                <div>
                                                                    <p className="font-medium">{t("adminPages.users.panel.emailVerified")}</p>
                                                                    <p className="text-xs text-muted-foreground">{t("adminPages.users.panel.emailVerifiedHint")}</p>
                                                                </div>
                                                                <Button
                                                                    type="button"
                                                                    variant={profileForm.emailVerified ? "default" : "outline"}
                                                                    size="sm"
                                                                    onClick={() => setProfileForm((f) => ({ ...f, emailVerified: !f.emailVerified }))}
                                                                >
                                                                    {profileForm.emailVerified ? t("adminPages.users.panel.verifiedF") : t("adminPages.users.panel.notVerified")}
                                                                </Button>
                                                            </div>
                                                            <Button
                                                                size="sm"
                                                                onClick={() => setConfirmAction("save-profile")}
                                                                disabled={actionLoading || !profileForm.email.trim()}
                                                            >
                                                                {t("adminPages.users.panel.saveProfile")}
                                                            </Button>
                                                        </CardContent>
                                                    </Card>
                                                </div>
                                            )}

                                            {/* ── Tab: Permissions ── */}
                                            {sidebarTab === "permissions" && (
                                                <div className="space-y-4">
                                                    <Card>
                                                        <CardHeader className="pb-2">
                                                            <CardTitle className="text-sm">{t("adminPages.users.roles")}</CardTitle>
                                                        </CardHeader>
                                                        <CardContent className="space-y-3">
                                                            <div className="flex flex-wrap gap-2">
                                                                {["user", "admin", "superadmin"].map((role) => (
                                                                    <Button
                                                                        key={role}
                                                                        type="button"
                                                                        variant={selectedRoles.includes(role) ? "default" : "outline"}
                                                                        size="sm"
                                                                        onClick={() => toggleRole(role)}
                                                                    >
                                                                        {role}
                                                                    </Button>
                                                                ))}
                                                            </div>
                                                            <Button
                                                                size="sm"
                                                                onClick={() => setConfirmAction("save-roles")}
                                                                disabled={actionLoading || selectedRoles.length === 0}
                                                            >
                                                                {t("adminPages.users.panel.saveRoles")}
                                                            </Button>
                                                        </CardContent>
                                                    </Card>

                                                    <Card>
                                                        <CardHeader className="pb-2">
                                                            <CardTitle className="text-sm">{t("adminPages.users.panel.password")}</CardTitle>
                                                        </CardHeader>
                                                        <CardContent className="space-y-3">
                                                            <div className="space-y-1">
                                                                <Label htmlFor="pw-reset">{t("adminPages.users.panel.tempPassword")}</Label>
                                                                <Input
                                                                    id="pw-reset"
                                                                    type="password"
                                                                    value={passwordResetForm.newPassword}
                                                                    onChange={(e) => setPasswordResetForm((f) => ({ ...f, newPassword: e.target.value }))}
                                                                />
                                                            </div>
                                                            <div className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-sm">
                                                                <div>
                                                                    <p className="font-medium">{t("adminPages.users.panel.forceChange")}</p>
                                                                    <p className="text-xs text-muted-foreground">{t("adminPages.users.panel.forceChangeHint")}</p>
                                                                </div>
                                                                <Button
                                                                    type="button"
                                                                    variant={passwordResetForm.requireChangeOnNextLogin ? "default" : "outline"}
                                                                    size="sm"
                                                                    onClick={() => setPasswordResetForm((f) => ({ ...f, requireChangeOnNextLogin: !f.requireChangeOnNextLogin }))}
                                                                >
                                                                    {passwordResetForm.requireChangeOnNextLogin ? t("adminPages.users.panel.required") : t("adminPages.users.panel.optional")}
                                                                </Button>
                                                            </div>
                                                            <Button
                                                                size="sm"
                                                                onClick={() => setConfirmAction("reset-password")}
                                                                disabled={actionLoading || passwordResetForm.newPassword.length < 8}
                                                            >
                                                                {t("adminPages.users.panel.resetPassword")}
                                                            </Button>
                                                        </CardContent>
                                                    </Card>
                                                </div>
                                            )}

                                            {/* ── Tab: Analytics ── */}
                                            {sidebarTab === "analytics" && <UserAnalyticsPanel userId={selectedUser.id} />}

                                            {/* ── Tab: Spend mode and service credits ── */}
                                            {sidebarTab === "credits" && <UserCreditsPanel userId={selectedUser.id} />}

                                            {/* ── Tab: Resources ── */}
                                            {sidebarTab === "resources" && (
                                                <div className="space-y-4">
                                                    {/* Usage */}
                                                    <Card>
                                                        <CardHeader className="pb-2">
                                                            <CardTitle className="text-sm">{t("adminPages.users.panel.usage")}</CardTitle>
                                                        </CardHeader>
                                                        <CardContent className="text-sm">
                                                            <div className="flex items-center justify-between">
                                                                <span className="text-muted-foreground">{t("adminPages.users.panel.lifetimeTokens")}</span>
                                                                <span className="font-mono font-medium">
                                                                    {(selectedUser.tokensConsumedLifetime ?? 0).toLocaleString()}
                                                                </span>
                                                            </div>
                                                        </CardContent>
                                                    </Card>

                                                    {/* Limits */}
                                                    <Card>
                                                        <CardHeader className="pb-2">
                                                            <CardTitle className="text-sm">{t("adminPages.users.panel.planLimits")}</CardTitle>
                                                        </CardHeader>
                                                        <CardContent className="space-y-3">
                                                            <NotEnforcedNotice label={t("adminPages.common.notEnforced")}>
                                                                {t("adminPages.users.panel.limitsNotice")}
                                                            </NotEnforcedNotice>
                                                            <fieldset disabled className="m-0 grid grid-cols-2 gap-3 border-0 p-0 opacity-60">
                                                                <div className="space-y-1">
                                                                    <Label htmlFor="lu-plan">{t("adminPages.users.panel.plan")}</Label>
                                                                    <Input
                                                                        id="lu-plan"
                                                                        value={limitsForm.plan ?? ""}
                                                                        onChange={(e) => setLimitsForm((f) => ({ ...f, plan: e.target.value }))}
                                                                    />
                                                                </div>
                                                                <div className="space-y-1">
                                                                    <Label htmlFor="lu-projects">{t("adminPages.users.panel.maxProjects")}</Label>
                                                                    <Input
                                                                        id="lu-projects"
                                                                        type="number"
                                                                        value={limitsForm.maxProjects ?? ""}
                                                                        onChange={(e) => setLimitsForm((f) => ({ ...f, maxProjects: Number(e.target.value) }))}
                                                                    />
                                                                </div>
                                                                <div className="space-y-1">
                                                                    <Label htmlFor="lu-tokens">{t("adminPages.config.limits.maxTokens")}</Label>
                                                                    <Input
                                                                        id="lu-tokens"
                                                                        type="number"
                                                                        value={limitsForm.maxMonthlyTokensK ?? ""}
                                                                        onChange={(e) => setLimitsForm((f) => ({ ...f, maxMonthlyTokensK: Number(e.target.value) }))}
                                                                    />
                                                                </div>
                                                                <div className="space-y-1">
                                                                    <Label htmlFor="lu-storage">{t("adminPages.config.limits.maxStorage")}</Label>
                                                                    <Input
                                                                        id="lu-storage"
                                                                        type="number"
                                                                        value={limitsForm.maxStorageMb ?? ""}
                                                                        onChange={(e) => setLimitsForm((f) => ({ ...f, maxStorageMb: Number(e.target.value) }))}
                                                                    />
                                                                </div>
                                                                <div className="space-y-1">
                                                                    <Label htmlFor="lu-sites">{t("adminPages.config.limits.maxSites")}</Label>
                                                                    <Input
                                                                        id="lu-sites"
                                                                        type="number"
                                                                        value={limitsForm.maxPublishedSites ?? ""}
                                                                        onChange={(e) => setLimitsForm((f) => ({ ...f, maxPublishedSites: Number(e.target.value) }))}
                                                                    />
                                                                </div>
                                                            </fieldset>
                                                        </CardContent>
                                                    </Card>

                                                    {/* Projects */}
                                                    <Card>
                                                        <CardHeader className="pb-2">
                                                            <div className="flex items-center justify-between gap-2">
                                                                <CardTitle className="text-sm">{t("adminPages.users.panel.projects", { count: selectedUser.projects.length })}</CardTitle>
                                                                {selectedUser.projects.length > 0 && (
                                                                    <Button asChild variant="outline" size="sm" className="h-7 text-xs">
                                                                        <Link href={`/admin/projects?ownerId=${encodeURIComponent(selectedUser.id)}&ownerEmail=${encodeURIComponent(selectedUser.email)}`}>
                                                                            {t("adminPages.users.panel.openInProjects")}
                                                                        </Link>
                                                                    </Button>
                                                                )}
                                                            </div>
                                                        </CardHeader>
                                                        <CardContent className="space-y-2 text-sm">
                                                            {selectedUser.projects.length === 0 && (
                                                                <p className="text-muted-foreground">{t("adminPages.common.noProjects")}</p>
                                                            )}
                                                            {selectedUser.projects.map((project) => (
                                                                <div
                                                                    key={project.id}
                                                                    className="flex items-center justify-between rounded-lg border border-border px-3 py-2"
                                                                >
                                                                    <div>
                                                                        <p className="font-medium">{project.name}</p>
                                                                        <p className="text-xs text-muted-foreground">
                                                                            {t("adminPages.common.createdAt", { date: new Date(project.createdAt).toLocaleDateString() })}
                                                                        </p>
                                                                    </div>
                                                                    <Badge variant="secondary">{project.presetId ?? t("adminPages.users.panel.custom")}</Badge>
                                                                </div>
                                                            ))}
                                                        </CardContent>
                                                    </Card>
                                                </div>
                                            )}

                                            {/* ── Danger zone (always shown at bottom of scroll) ── */}
                                            <Card className="border-destructive/40">
                                                <CardHeader className="pb-2">
                                                    <CardTitle className="text-sm text-destructive">{t("adminPages.common.dangerZone")}</CardTitle>
                                                </CardHeader>
                                                <CardContent>
                                                    <p className="text-xs text-muted-foreground mb-3">
                                                        {t("adminPages.users.panel.deleteHint")}
                                                    </p>
                                                    <Button
                                                        variant="destructive"
                                                        size="sm"
                                                        onClick={() => setConfirmAction("delete-user")}
                                                        disabled={actionLoading}
                                                    >
                                                        {t("adminPages.users.panel.delete")}
                                                    </Button>
                                                </CardContent>
                                            </Card>
                                        </>
                                    )}
                                </div>
                            </ScrollArea>
                        </div>
                    </aside>
                </>
            )}

            {/* Create User Dialog */}
            <Dialog open={showCreate} onOpenChange={setShowCreate}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{t("adminPages.users.dialog.title")}</DialogTitle>
                        <DialogDescription>
                            {t("adminPages.users.dialog.desc")}
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-3">
                        <div className="flex flex-col gap-1">
                            <Label htmlFor="cu-email">{t("adminPages.common.email")} *</Label>
                            <Input id="cu-email" type="email" value={createForm.email} onChange={(e) => setCreateForm((f) => ({ ...f, email: e.target.value }))} />
                        </div>
                        <div className="flex flex-col gap-1">
                            <Label htmlFor="cu-password">Password *</Label>
                            <Input id="cu-password" type="password" value={createForm.password} onChange={(e) => setCreateForm((f) => ({ ...f, password: e.target.value }))} />
                        </div>
                        <div className="flex gap-3">
                            <div className="flex flex-col gap-1 flex-1">
                                <Label htmlFor="cu-first">{t("adminPages.users.panel.firstName")}</Label>
                                <Input id="cu-first" value={createForm.firstName} onChange={(e) => setCreateForm((f) => ({ ...f, firstName: e.target.value }))} />
                            </div>
                            <div className="flex flex-col gap-1 flex-1">
                                <Label htmlFor="cu-last">{t("adminPages.users.panel.lastName")}</Label>
                                <Input id="cu-last" value={createForm.lastName} onChange={(e) => setCreateForm((f) => ({ ...f, lastName: e.target.value }))} />
                            </div>
                        </div>
                        {createError && <p className="text-destructive text-sm">{createError}</p>}
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setShowCreate(false)}>{t("adminPages.common.cancel")}</Button>
                        <Button onClick={handleCreate} disabled={creating || !createForm.email || !createForm.password}>
                            {creating ? t("adminPages.users.dialog.creating") : t("adminPages.users.dialog.create")}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <Dialog open={confirmAction !== null} onOpenChange={(open) => { if (!open && !actionLoading) setConfirmAction(null); }}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{confirmCopy?.title ?? t("adminPages.users.confirm.title")}</DialogTitle>
                        <DialogDescription>{confirmCopy?.description ?? t("adminPages.users.confirm.description")}</DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setConfirmAction(null)} disabled={actionLoading}>{t("adminPages.common.cancel")}</Button>
                        <Button
                            onClick={executeConfirmedAction}
                            disabled={actionLoading}
                            variant={confirmAction === "delete-user" || confirmAction === "block-toggle" ? "destructive" : "default"}
                        >
                            {actionLoading ? t("adminPages.common.applying") : t("adminPages.common.confirm")}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
