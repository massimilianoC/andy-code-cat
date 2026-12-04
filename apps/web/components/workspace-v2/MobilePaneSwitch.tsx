"use client";

import { useTranslation } from "react-i18next";
import { Eye, GraduationCap, History, MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type MobilePane = "chat" | "versions" | "learn" | "preview";

const ICONS = { chat: MessageSquare, versions: History, learn: GraduationCap, preview: Eye } as const;

/** Phone only: one pane at a time — the rail's panels (Chat, Versioni, Impara) and the preview. */
export function MobilePaneSwitch({ value, onChange }: { value: MobilePane; onChange: (pane: MobilePane) => void }) {
    const { t } = useTranslation();
    return (
        <div className="flex shrink-0 gap-1 border-0 border-b border-solid border-border bg-surface p-1.5 md:hidden">
            {(["chat", "versions", "learn", "preview"] as const).map((pane) => {
                const Icon = ICONS[pane];
                return (
                    <Button
                        key={pane}
                        type="button"
                        size="bar"
                        variant="ghost"
                        className={cn("flex-1 gap-1.5 px-1", value === pane ? "bg-surface-3 text-foreground" : "bg-transparent text-muted-strong")}
                        onClick={() => onChange(pane)}
                    >
                        <Icon className="h-4 w-4 shrink-0" />
                        <span className="truncate">{t(`workspaceV2.pane.${pane}`)}</span>
                    </Button>
                );
            })}
        </div>
    );
}
