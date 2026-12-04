"use client";

import { useTranslation } from "react-i18next";
import { Code2, Compass, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type HomeMode = "vibe" | "guided" | "expert";

const MODES: Array<{ id: HomeMode; icon: typeof Sparkles }> = [
    { id: "vibe", icon: Sparkles },
    { id: "guided", icon: Compass },
    { id: "expert", icon: Code2 },
];

/**
 * The home's mode selector (UI_DESIGN_SYSTEM.md §5 ModeBar): a quiet control under the prompt
 * box, Vibe preselected as the recommended way in. Guided opens the guided start; Expert opens a
 * blank project in the workspace. New modes join here. The hint of each mode is its tooltip.
 */
export function ModeBar({ value, onChange }: { value: HomeMode; onChange: (mode: HomeMode) => void }) {
    const { t } = useTranslation();
    return (
        <div className="mt-3 flex justify-center">
            <div role="group" aria-label={t("dashboardV2.modes.label")} className="flex items-center gap-0.5 rounded-full border border-solid border-border bg-transparent p-0.5">
                {MODES.map(({ id, icon: Icon }) => (
                    <Button
                        key={id}
                        type="button"
                        size="xs"
                        variant="ghost"
                        aria-pressed={value === id}
                        title={t(`dashboardV2.modes.${id}Hint`)}
                        className={cn(
                            "rounded-full px-2.5",
                            value === id ? "bg-surface-3 text-foreground hover:bg-surface-3" : "bg-transparent text-faint hover:text-foreground",
                        )}
                        onClick={() => onChange(id)}
                    >
                        <Icon className="h-3.5 w-3.5" />
                        {t(`dashboardV2.modes.${id}`)}
                        {id === "vibe" ? <span className="text-faint">· {t("dashboardV2.modes.recommended")}</span> : null}
                    </Button>
                ))}
            </div>
        </div>
    );
}
