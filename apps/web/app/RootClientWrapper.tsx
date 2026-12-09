"use client";

import { usePathname } from "next/navigation";
import { SessionProvider } from "../lib/SessionContext";
import { SessionRefreshModal } from "../lib/SessionRefreshModal";
import { NotificationsProvider } from "../lib/notifications";
import { NotificationPanel } from "../components/NotificationPanel";
import { I18nProvider } from "../components/I18nProvider";
import type { ReactNode } from "react";

export function RootClientWrapper({ children }: { children: ReactNode }) {
    const pathname = usePathname();
    const isWorkspace = pathname?.startsWith("/workspace/") ?? false;
    // The Arcade is full-screen: the floating trigger would cover the game's HUD. Runs that land
    // while playing are announced by the Arcade itself.
    const isArcade = pathname === "/arcade" || (pathname?.startsWith("/arcade/") ?? false);
    // A cost report is a page to read and print: nothing floats over it.
    const isReport = pathname?.startsWith("/dashboard/reports/") ?? false;

    // The new interface puts the bell in its global bar (components/shell), on the home and in the
    // Superadmin frame: no floating trigger there (it covered the admin header actions).
    const hasBarBell = (pathname === "/dashboard" || pathname === "/admin" || (pathname?.startsWith("/admin/") ?? false));

    return (
        <I18nProvider>
            <SessionProvider>
                <NotificationsProvider>
                    <SessionRefreshModal />
                    {children}
                    <NotificationPanel hideTrigger={isWorkspace || isArcade || hasBarBell || isReport} />
                </NotificationsProvider>
            </SessionProvider>
        </I18nProvider>
    );
}
