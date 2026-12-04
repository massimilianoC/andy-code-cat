"use client";

import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, ChevronDown, LayoutGrid, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { VibeModelControl } from "@/components/dashboard/VibeCoreEntry";
import { cn } from "@/lib/utils";
import { findModel, loadRecentModels, modelLabel, platformDefaultModel, rememberModel, type ModelRef } from "./modelChoice";

/**
 * The composer's model chip (UI_DESIGN_SYSTEM.md §5 ModelChip, §7.3): "Automatico" — the models the
 * administrator configured — or the model chosen. The menu offers Automatico, the recently used
 * models and "Tutti i modelli…" (the full picker). Every choice goes through the composer's own
 * override (`control.setOverride`), the same one its ⚙ panel used.
 */
export function ModelChip({ control }: { control: VibeModelControl }) {
    const { t } = useTranslation();
    const { override, setOverride, openPicker, providers, activeProvider, disabled } = control;
    const [recent, setRecent] = useState<ModelRef[]>([]);

    useEffect(() => { setRecent(loadRecentModels()); }, []);
    // A model chosen anywhere (here or in the full picker) joins the recent list.
    useEffect(() => {
        if (override) setRecent(rememberModel(override));
    }, [override]);

    const automatic = useMemo(() => platformDefaultModel(providers, activeProvider), [providers, activeProvider]);
    const automaticName = automatic ? modelLabel(providers, automatic) : null;
    // Only models still active in the catalog: the server refuses an inactive one.
    const recentActive = recent.filter((ref) => {
        const found = findModel(providers, ref);
        return found ? found.provider.isActive && found.model.isActive : false;
    });
    const chatModels = providers
        .filter((provider) => provider.isActive)
        .reduce((sum, provider) => sum + provider.models.filter((model) => model.isActive && model.capabilities.includes("chat")).length, 0);

    const isCurrent = (ref: ModelRef) => override?.provider === ref.provider && override.model === ref.model;
    const chipLabel = override ? modelLabel(providers, override) : t("dashboardV2.model.automatic");
    const chipTitle = override
        ? t("dashboardV2.model.chosenTitle", { provider: override.provider, model: override.model })
        : automaticName
            ? t("dashboardV2.model.automaticTitle", { model: automaticName })
            : t("dashboardV2.model.automaticHint");

    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    disabled={disabled}
                    title={chipTitle}
                    aria-label={`${t("dashboardV2.model.label")}: ${chipLabel}`}
                    className="h-9 min-w-0 max-w-[180px] shrink gap-1 whitespace-nowrap rounded-lg bg-transparent px-2 text-xs font-normal text-muted-foreground hover:bg-surface-3 hover:text-foreground"
                >
                    <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{chipLabel}</span>
                    <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" align="start" className="w-72 p-1 text-label">
                <DropdownMenuItem className="items-start gap-2 text-label" onSelect={() => setOverride(null)}>
                    {override ? <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-faint" /> : <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />}
                    <span className="min-w-0">
                        <span className="block">
                            {t("dashboardV2.model.automatic")} <span className="text-faint">· {t("dashboardV2.model.recommended")}</span>
                        </span>
                        <span className="block text-caption text-faint">
                            {automaticName ? t("dashboardV2.model.automaticSubtitle", { model: automaticName }) : t("dashboardV2.model.automaticHint")}
                        </span>
                    </span>
                </DropdownMenuItem>
                {recentActive.length > 0 ? (
                    <>
                        <DropdownMenuSeparator />
                        <DropdownMenuLabel className="text-caption font-medium uppercase tracking-wide text-faint">{t("dashboardV2.model.recent")}</DropdownMenuLabel>
                        {recentActive.map((ref) => {
                            const found = findModel(providers, ref);
                            return (
                                <DropdownMenuItem key={`${ref.provider}/${ref.model}`} className="gap-2 text-label" onSelect={() => setOverride(ref)}>
                                    <Check className={cn("h-4 w-4 shrink-0", isCurrent(ref) ? "text-primary" : "invisible")} />
                                    <span className="min-w-0 flex-1 truncate" title={ref.model}>{modelLabel(providers, ref)}</span>
                                    <span className="shrink-0 text-caption text-faint">
                                        {ref.provider}{found?.model.priceTier ? ` · ${found.model.priceTier}` : ""}
                                    </span>
                                </DropdownMenuItem>
                            );
                        })}
                    </>
                ) : null}
                <DropdownMenuSeparator />
                <DropdownMenuItem className="gap-2 text-label" disabled={providers.length === 0} onSelect={openPicker}>
                    <LayoutGrid className="h-4 w-4 shrink-0 text-faint" />
                    <span className="flex-1">{t("dashboardV2.model.all")}</span>
                    {chatModels > 0 ? <span className="text-caption text-faint">{chatModels}</span> : null}
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
