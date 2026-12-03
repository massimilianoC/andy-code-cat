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
 * The home's mode bar (UI_DESIGN_SYSTEM.md §5 ModeBar). Vibe is the recommended way in; Guided
 * opens the guided start; Expert opens a blank project in the workspace. New modes join here.
 */
export function ModeBar({ value, onChange }: { value: HomeMode; onChange: (mode: HomeMode) => void }) {
    const { t } = useTranslation();
    return (
        <div className="mb-5 flex flex-col items-center gap-2">
            <div role="group" aria-label={t("dashboardV2.modes.label")} className="flex items-center gap-1 rounded-full border border-border-strong bg-card/80 p-1 border-solid">
                {MODES.map(({ id, icon: Icon }) => (
                    <Button
                        key={id}
                        type="button"
                        size="bar"
                        variant="ghost"
                        aria-pressed={value === id}
                        className={cn(
                            "rounded-full",
                            value === id ? "bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground" : "bg-transparent text-muted-strong",
                        )}
                        onClick={() => onChange(id)}
                    >
                        <Icon className="h-4 w-4" />
                        {t(`dashboardV2.modes.${id}`)}
                        {id === "vibe" ? <span className="text-caption opacity-80">· {t("dashboardV2.modes.recommended")}</span> : null}
                    </Button>
                ))}
            </div>
            <p className="text-label text-muted-strong">{t(`dashboardV2.modes.${value}Hint`)}</p>
        </div>
    );
}
