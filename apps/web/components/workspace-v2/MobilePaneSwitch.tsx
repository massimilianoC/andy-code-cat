"use client";

import { useTranslation } from "react-i18next";
import { Eye, MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Phone only: chat or preview, one at a time (the two-column workspace does not fit). */
export function MobilePaneSwitch({ value, onChange }: { value: "chat" | "preview"; onChange: (pane: "chat" | "preview") => void }) {
    const { t } = useTranslation();
    return (
        <div className="flex shrink-0 gap-1 border-0 border-b border-solid border-border bg-surface p-1.5 md:hidden">
            {(["chat", "preview"] as const).map((pane) => (
                <Button
                    key={pane}
                    type="button"
                    size="bar"
                    variant="ghost"
                    className={cn("flex-1", value === pane ? "bg-surface-3 text-foreground" : "bg-transparent text-muted-strong")}
                    onClick={() => onChange(pane)}
                >
                    {pane === "chat" ? <MessageSquare className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    {t(`workspaceV2.pane.${pane}`)}
                </Button>
            ))}
        </div>
    );
}
