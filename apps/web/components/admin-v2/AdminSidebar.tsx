"use client";

import Link from "next/link";
import { useTranslation } from "react-i18next";
import { ArrowLeft, PanelLeftClose, PanelLeftOpen, Shield } from "lucide-react";
import { Button } from "@/components/ui/button";
import { matches } from "@/components/hub-v2/findInPage";
import { cn } from "@/lib/utils";
import { ADMIN_GROUPS, ADMIN_SECTIONS, isSectionActive, type AdminSection } from "./adminSections";
import { AdminFind } from "./AdminFind";

export interface AdminSidebarProps {
    pathname: string;
    tab: string | null;
    /** Counters next to the items (sections without one show nothing). */
    counts: Partial<Record<AdminSection["key"], number>>;
    collapsed: boolean;
    onToggleCollapsed?: () => void;
    findQuery: string;
    onFindChange: (query: string) => void;
    panelId: string;
    /** Called after a click on an item (the mobile drawer closes). */
    onNavigate?: () => void;
}

/**
 * Sidebar of the Superadmin console in the new interface: same look as the Project Hub sidebar
 * (reference style, UI_DESIGN_SYSTEM.md §5 SidebarNav) — coloured tile per section, group labels,
 * pill counters, primary tile + left bar on the active item. ⇤ reduces it to the tiles.
 */
export function AdminSidebar(props: AdminSidebarProps) {
    const { t } = useTranslation();
    const { collapsed, findQuery } = props;
    const searching = !collapsed && findQuery.trim().length >= 2;

    return (
        <aside
            className={cn(
                "flex min-h-0 shrink-0 flex-col gap-1 border-0 border-r border-solid border-border bg-card py-3 transition-[width]",
                collapsed ? "w-16 px-2" : "w-60 px-2.5",
            )}
        >
            <div className={cn("mb-2 flex items-center gap-2", collapsed ? "justify-center" : "px-1.5")}>
                {collapsed ? null : (
                    <>
                        <Shield className="h-4 w-4 shrink-0 text-primary" />
                        <span className="flex-1 truncate text-label font-semibold uppercase tracking-wide text-muted-strong">
                            {t("adminV2.title")}
                        </span>
                    </>
                )}
                {props.onToggleCollapsed ? (
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        className="h-7 w-7 bg-transparent text-faint hover:text-foreground"
                        aria-label={collapsed ? t("adminV2.sidebar.expand") : t("adminV2.sidebar.collapse")}
                        title={collapsed ? t("adminV2.sidebar.expand") : t("adminV2.sidebar.collapse")}
                        onClick={props.onToggleCollapsed}
                    >
                        {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
                    </Button>
                ) : null}
            </div>

            {collapsed ? null : (
                <div className="mb-2 px-0.5">
                    <AdminFind
                        panelId={props.panelId}
                        sectionKey={`${props.pathname}?${props.tab ?? ""}`}
                        query={findQuery}
                        onQueryChange={props.onFindChange}
                    />
                </div>
            )}

            <div role="navigation" aria-label={t("adminV2.title")} className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
                {ADMIN_GROUPS.map((group) => {
                    const items = ADMIN_SECTIONS.filter((section) => section.group === group);
                    return (
                        <div key={group} className="flex flex-col gap-0.5">
                            {group === "overview" || collapsed ? (
                                group === "overview" ? null : <div className="mx-2 my-2 h-px bg-border" aria-hidden />
                            ) : (
                                <div className="mt-3 px-2 pb-1 text-caption font-semibold uppercase tracking-wide text-faint">
                                    {t(`adminV2.groups.${group}`)}
                                </div>
                            )}
                            {items.map((section) => {
                                const active = isSectionActive(section, props.pathname, props.tab);
                                const label = t(`adminV2.sections.${section.key}.nav`);
                                const hit = searching && matches(`${label} ${t(`adminV2.sections.${section.key}.keywords`)}`, findQuery);
                                const count = props.counts[section.key];
                                const Icon = section.icon;
                                return (
                                    <Link
                                        key={section.key}
                                        href={section.href}
                                        onClick={props.onNavigate}
                                        aria-current={active ? "page" : undefined}
                                        aria-label={collapsed ? label : undefined}
                                        title={collapsed ? label : undefined}
                                        className={cn(
                                            "relative flex h-9 items-center gap-2.5 rounded-md text-body no-underline transition-colors",
                                            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                            collapsed ? "justify-center px-0" : "px-1.5",
                                            active ? "bg-primary/15 text-foreground hover:bg-primary/20" : "text-muted-strong hover:bg-surface-2 hover:text-foreground",
                                            searching && !hit && !active && "opacity-40",
                                            hit && !active && "bg-warning/10 ring-1 ring-warning/50",
                                        )}
                                    >
                                        {active ? <span className="absolute -left-2.5 top-1.5 h-6 w-0.5 rounded-full bg-primary" /> : null}
                                        <span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-md", active ? "bg-primary text-primary-foreground" : section.tile)}>
                                            <Icon className="h-4 w-4" />
                                        </span>
                                        {collapsed ? null : (
                                            <>
                                                <span className="flex-1 truncate font-medium">{label}</span>
                                                {count !== undefined && count > 0 ? (
                                                    <span className={cn("rounded-full px-1.5 text-caption tabular-nums", active ? "bg-primary text-primary-foreground" : "bg-surface-3 text-muted-strong")}>
                                                        {count.toLocaleString()}
                                                    </span>
                                                ) : null}
                                            </>
                                        )}
                                    </Link>
                                );
                            })}
                        </div>
                    );
                })}
            </div>

            <div className="mt-2 border-0 border-t border-solid border-border pt-2">
                <Link
                    href="/dashboard"
                    aria-label={collapsed ? t("adminV2.backToApp") : undefined}
                    title={collapsed ? t("adminV2.backToApp") : undefined}
                    className={cn(
                        "flex h-9 items-center gap-2.5 rounded-md text-label text-muted-strong no-underline hover:bg-surface-2 hover:text-foreground",
                        collapsed ? "justify-center" : "px-2",
                    )}
                >
                    <ArrowLeft className="h-4 w-4" />
                    {collapsed ? null : t("adminV2.backToApp")}
                </Link>
            </div>
        </aside>
    );
}
