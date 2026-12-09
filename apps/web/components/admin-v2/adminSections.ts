import type { ComponentType } from "react";
import type { SearchEntry } from "@/components/shell/searchEntries";
import {
    Cpu,
    Download,
    Euro,
    FolderKanban,
    KeyRound,
    LayoutDashboard,
    LayoutTemplate,
    Mail,
    MessageSquareCode,
    Palette,
    ReceiptText,
    Send,
    Server,
    Users,
} from "lucide-react";

/**
 * Sections of the Superadmin console in the new interface (UI_DESIGN_SYSTEM.md §2, mockup
 * `docs/design/ui-review-2026-12/admin.html`): five groups instead of Manage / AI / Advanced, every
 * item always visible. Each section points at an existing admin route; two of them (Email in
 * uscita, Esportazioni dati) are the two tabs of /admin/records.
 */

export type AdminGroupKey = "overview" | "people" | "ai" | "platform" | "records";

export type AdminSectionKey =
    | "overview"
    | "users"
    | "projects"
    | "models"
    | "prompts"
    | "presets"
    | "settings"
    | "costs"
    | "costReports"
    | "publishing"
    | "media"
    | "brand"
    | "emails"
    | "exports";

export interface AdminSection {
    key: AdminSectionKey;
    group: AdminGroupKey;
    href: string;
    /** Value of `?tab=` that selects this section on a shared route (records). */
    tab?: string;
    /** The section matches only its exact path (the overview would otherwise match every page). */
    exact?: boolean;
    /** Older routes that now live inside this section (kept as redirects). */
    aliases?: string[];
    icon: ComponentType<{ className?: string }>;
    /** Icon tile: one accent per section (UI_DESIGN_SYSTEM.md §4.1b). */
    tile: string;
}

const TILE = {
    blue: "bg-section-analytics/15 text-section-analytics",
    sky: "bg-section-info/15 text-section-info",
    emerald: "bg-section-data/15 text-section-data",
    violet: "bg-section-record/15 text-section-record",
    pink: "bg-section-arcade/15 text-section-arcade",
    orange: "bg-section-media/15 text-section-media",
    slate: "bg-section-settings/15 text-section-settings",
    amber: "bg-section-brief/15 text-section-brief",
};

export const ADMIN_SECTIONS: AdminSection[] = [
    { key: "overview", group: "overview", href: "/admin", exact: true, icon: LayoutDashboard, tile: TILE.blue },
    { key: "users", group: "people", href: "/admin/users", icon: Users, tile: TILE.sky },
    { key: "projects", group: "people", href: "/admin/projects", icon: FolderKanban, tile: TILE.emerald },
    { key: "models", group: "ai", href: "/admin/models", icon: Cpu, tile: TILE.violet },
    { key: "prompts", group: "ai", href: "/admin/prompts", icon: MessageSquareCode, tile: TILE.pink, aliases: ["/admin/guided-mode", "/admin/governance"] },
    { key: "presets", group: "ai", href: "/admin/presets", icon: LayoutTemplate, tile: TILE.orange },
    { key: "settings", group: "platform", href: "/admin/config", icon: Server, tile: TILE.slate },
    { key: "costs", group: "platform", href: "/admin/costs", icon: Euro, tile: TILE.amber },
    { key: "costReports", group: "platform", href: "/admin/cost-reports", icon: ReceiptText, tile: TILE.amber },
    { key: "publishing", group: "platform", href: "/admin/publishing", icon: Send, tile: TILE.blue },
    { key: "media", group: "platform", href: "/admin/integrations", icon: KeyRound, tile: TILE.orange },
    { key: "brand", group: "platform", href: "/admin/brand", icon: Palette, tile: TILE.pink },
    { key: "emails", group: "records", href: "/admin/records", tab: "emails", icon: Mail, tile: TILE.sky },
    { key: "exports", group: "records", href: "/admin/records?tab=exports", tab: "exports", icon: Download, tile: TILE.slate },
];

export const ADMIN_GROUPS: AdminGroupKey[] = ["overview", "people", "ai", "platform", "records"];

function pathOf(href: string): string {
    return href.split("?")[0] ?? href;
}

/** True when the section is the one shown at `pathname` (+ `?tab=`). */
export function isSectionActive(section: AdminSection, pathname: string, tab: string | null): boolean {
    const base = pathOf(section.href);
    if (section.exact) return pathname === base;
    const onRoute = [base, ...(section.aliases ?? [])].some((href) => pathname === href || pathname.startsWith(`${href}/`));
    if (!onRoute) return false;
    if (section.tab === undefined) return true;
    // The first tab of a shared route is its default: no `?tab=` selects it.
    const first = ADMIN_SECTIONS.find((other) => pathOf(other.href) === base && other.tab !== undefined);
    return (tab ?? first?.tab) === section.tab;
}

export function activeSection(pathname: string, tab: string | null): AdminSection | undefined {
    return ADMIN_SECTIONS.find((section) => isSectionActive(section, pathname, tab));
}

/** The sections as entries of the global search (⌘K), for superadmins. */
export function adminSearchEntries(label: (key: AdminSectionKey) => string, keywords?: (key: AdminSectionKey) => string): SearchEntry[] {
    return ADMIN_SECTIONS.map((section) => ({ kind: "admin" as const, id: section.href, label: label(section.key), keywords: keywords?.(section.key) }));
}
