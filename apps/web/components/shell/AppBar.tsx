"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { VersionBadge } from "@/components/VersionBadge";
import { adminSearchEntries } from "@/components/admin-v2/adminSections";
import { kioskHubHref, type KioskHubTarget } from "@/lib/kiosk/kioskHub";
import type { AccountHubSection } from "@/lib/account/accountHub";
import { AccountMenu } from "./AccountMenu";
import { ArcadeMenu } from "./ArcadeMenu";
import { AppSearch } from "./AppSearch";
import { ExpertMenu } from "./ExpertMenu";
import { NotificationBell } from "./NotificationBell";
import type { SearchEntry } from "./searchEntries";
import type { TopTemplate } from "./topTemplates";

export interface AppBarProps {
    canAccessSuperadmin: boolean;
    searchEntries: SearchEntry[];
    templates: TopTemplate[];
    insideProject?: boolean;
    onSearchPick: (entry: SearchEntry) => void;
    onNewBlankProject: () => void;
    onCreateFromTemplate: (template: TopTemplate) => void;
    onShowAllTemplates: () => void;
    /**
     * The account menu's one entry: open the Account Hub (ACCOUNT_HUB_AND_PROJECT_TREE.md AH1). The
     * dashboard opens it in place; elsewhere the menu goes to the dashboard's (`?account=`).
     */
    onOpenAccount?: (section?: AccountHubSection) => void;
    onLogout: () => void;
    /** Inside a project: every link of the bar goes through the leave guard (unsaved changes). */
    guardNavigation?: (go: () => void) => void;
    /**
     * Arcade ▾: open a kiosk's Hub, the create dialog, or every kiosk (null). The dashboard opens
     * them in place; elsewhere the bar goes to the dashboard's Kiosk tab.
     */
    onOpenKiosk?: (target: KioskHubTarget | null) => void;
}

/**
 * Global bar of the new interface (UI_DESIGN_SYSTEM.md §5 AppBar): brand and version, wide
 * search, Arcade ▾ (a split button: Arcade, and the kiosks), Esperto, notifications, account. At
 * most six controls.
 */
export function AppBar(props: AppBarProps) {
    const { t } = useTranslation();
    const router = useRouter();
    const guard = props.guardNavigation;
    const guarded = (href: string) => (event: MouseEvent) => {
        if (!guard) return;
        event.preventDefault();
        guard(() => router.push(href));
    };
    // Superadmins also find the console sections; picking one navigates here (through the guard).
    const entries = useMemo(
        () =>
            props.canAccessSuperadmin
                ? [
                      ...props.searchEntries,
                      ...adminSearchEntries(
                          (key) => t(`adminV2.sections.${key}.nav`),
                          (key) => t(`adminV2.sections.${key}.keywords`, { defaultValue: "" }),
                      ),
                  ]
                : props.searchEntries,
        [props.canAccessSuperadmin, props.searchEntries, t],
    );
    const onPick = (entry: SearchEntry) => {
        if (entry.kind !== "admin") return props.onSearchPick(entry);
        if (guard) guard(() => router.push(entry.id));
        else router.push(entry.id);
    };
    return (
        <header className="fixed inset-x-0 top-0 z-50 flex h-14 items-center gap-2 border-0 border-b border-solid border-border bg-card px-3 sm:gap-4 sm:px-4">
            <Link href="/dashboard" onClick={guarded("/dashboard")} className="flex shrink-0 items-center gap-2 whitespace-nowrap text-foreground no-underline">
                <span className="text-lg leading-none" aria-hidden>🐱</span>
                <span className="hidden text-title-sm font-semibold tracking-tight sm:inline">{t("brand.name")}</span>
                <span className="hidden md:inline-flex"><VersionBadge /></span>
            </Link>
            <div className="flex min-w-0 flex-1 justify-center">
                <AppSearch entries={entries} onPick={onPick} />
            </div>
            <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
                <ArcadeMenu
                    onArcadeClick={guarded("/arcade")}
                    onOpenKiosk={(target) => {
                        if (props.onOpenKiosk) return props.onOpenKiosk(target);
                        const href = kioskHubHref(target);
                        if (guard) guard(() => router.push(href));
                        else router.push(href);
                    }}
                />
                <ExpertMenu
                    templates={props.templates}
                    insideProject={props.insideProject}
                    onNewBlankProject={props.onNewBlankProject}
                    onCreateFromTemplate={props.onCreateFromTemplate}
                    onShowAllTemplates={props.onShowAllTemplates}
                />
                <span className="mx-1 hidden h-5 w-px bg-border sm:block" aria-hidden />
                <NotificationBell />
                <AccountMenu
                    canAccessSuperadmin={props.canAccessSuperadmin}
                    onOpenAccount={props.onOpenAccount}
                    onLogout={props.onLogout}
                    guardNavigation={guard}
                />
            </div>
        </header>
    );
}
