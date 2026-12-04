"use client";

import { Bell, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { useNotifications } from "@/lib/notifications";
import { cn } from "@/lib/utils";

/**
 * The bell of the global bar. It opens the one notification panel of the app (NotificationPanel,
 * mounted in RootClientWrapper): there is no second list. A spinner replaces the bell while work
 * runs in the background; the dot counts what is running, or what finished with an error.
 */
export function NotificationBell() {
    const { t } = useTranslation();
    const { notifications, panelOpen, setPanelOpen } = useNotifications();
    const running = notifications.filter((n) => n.status === "running").length;
    const errors = notifications.filter((n) => n.status === "error").length;
    const count = running || errors || notifications.length;

    return (
        <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className={cn("relative bg-transparent text-muted-strong", running > 0 && "text-primary")}
            title={panelOpen ? t("notifications.hide") : t("notifications.show")}
            aria-label={t("notifications.title")}
            onClick={() => setPanelOpen(!panelOpen)}
        >
            {running > 0 ? <Loader2 className="h-4 w-4 animate-spin" /> : <Bell className="h-4 w-4" />}
            {count > 0 ? (
                <span
                    className={cn(
                        "absolute -right-0.5 -top-0.5 min-w-4 rounded-full px-1 text-center text-[10px] font-semibold leading-4 text-primary-foreground",
                        errors > 0 && running === 0 ? "bg-destructive" : "bg-primary",
                    )}
                >
                    {count}
                </span>
            ) : null}
        </Button>
    );
}
