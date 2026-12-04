"use client";

import { useTranslation } from "react-i18next";
import { Monitor, Smartphone, Tablet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { viewportDimensions, type PreviewViewport } from "@/components/workspace/PreviewViewportSelector";

const ICONS = { desktop: Monitor, tablet: Tablet, mobile: Smartphone } as const;

/** Device width of the preview as three icons (same values as the classic selector). */
export function ViewportSwitch({ value, onChange }: { value: PreviewViewport; onChange: (v: PreviewViewport) => void }) {
    const { t } = useTranslation();
    return (
        <div className="inline-flex rounded-md border border-solid border-border p-0.5">
            {(["desktop", "tablet", "mobile"] as const).map((key) => {
                const Icon = ICONS[key];
                const dims = viewportDimensions(key);
                return (
                    <Button
                        key={key}
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        className={cn("h-6 w-7", value === key ? "bg-surface-3 text-foreground" : "bg-transparent text-muted-strong")}
                        title={`${t(`workspaceV2.toolbar.device.${key}`)}${dims ? ` · ${dims.w}×${dims.h}` : ""}`}
                        onClick={() => onChange(key)}
                    >
                        <Icon className="h-3.5 w-3.5" />
                    </Button>
                );
            })}
        </div>
    );
}
