"use client";

import { useTranslation } from "react-i18next";
import { GraduationCap, History, MessageSquare, PanelLeftClose, PanelLeftOpen, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type SidePanel = "chat" | "versions" | "learn";

/**
 * The rail (mockup): which panel the side shows — Chat, Versioni, Impara — plus the Project Hub
 * and collapsing the side panel. Impara is the didactic mode of the classic Build/Didact switch.
 */
export function WorkspaceRail({
    value,
    onChange,
    versionCount,
    collapsed,
    onToggleCollapsed,
    onOpenProject,
}: {
    value: SidePanel;
    onChange: (panel: SidePanel) => void;
    versionCount: number;
    collapsed: boolean;
    onToggleCollapsed: () => void;
    onOpenProject: () => void;
}) {
    const { t } = useTranslation();
    const items: Array<{ key: SidePanel; icon: typeof MessageSquare }> = [
        { key: "chat", icon: MessageSquare },
        { key: "versions", icon: History },
        { key: "learn", icon: GraduationCap },
    ];
    const itemClass = (on: boolean) =>
        cn("relative flex h-auto w-14 flex-col gap-1 px-0 py-2 text-caption font-normal", on && !collapsed ? "bg-surface-3 text-foreground" : "bg-transparent text-muted-strong hover:text-foreground");
    return (
        <nav className="hidden w-16 shrink-0 flex-col items-center gap-1 border-0 border-r border-solid border-border bg-surface py-2 md:flex" aria-label={t("workspaceV2.rail.label")}>
            {items.map(({ key, icon: Icon }) => (
                <Button
                    key={key}
                    type="button"
                    variant="ghost"
                    className={itemClass(value === key)}
                    title={t(`workspaceV2.rail.${key}Title`)}
                    onClick={() => onChange(key)}
                >
                    <Icon className="h-5 w-5" />
                    {t(`workspaceV2.rail.${key}`)}
                    {key === "versions" && versionCount > 0 ? (
                        <span className="absolute right-1.5 top-1 rounded-full bg-primary px-1 text-caption leading-4 text-primary-foreground">{versionCount}</span>
                    ) : null}
                </Button>
            ))}
            <span className="my-1 h-px w-8 bg-border" />
            <Button type="button" variant="ghost" className={itemClass(false)} title={t("workspaceV2.rail.projectTitle")} onClick={onOpenProject}>
                <SlidersHorizontal className="h-5 w-5" />
                {t("workspaceV2.rail.project")}
            </Button>
            <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="mt-auto bg-transparent text-muted-strong"
                title={collapsed ? t("workspaceV2.rail.expand") : t("workspaceV2.rail.collapse")}
                onClick={onToggleCollapsed}
            >
                {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </Button>
        </nav>
    );
}
