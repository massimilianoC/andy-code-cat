"use client";

import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, Cpu } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AnchoredPanel } from "./AnchoredPanel";

/**
 * The session model as a chip inside the composer (mockup). The picker inside is the existing
 * ProviderModelPicker with its own handler: the chip only moves where it is shown.
 */
export function ComposerModelChip({ label, picker, disabled }: { label: string; picker: ReactNode; disabled?: boolean }) {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    return (
        <AnchoredPanel
            open={open}
            onClose={() => setOpen(false)}
            side="top"
            align="start"
            className="w-[min(420px,80vw)]"
            trigger={
                <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    disabled={disabled}
                    className="h-8 max-w-[200px] gap-1.5 bg-transparent px-2 text-muted-strong hover:text-foreground"
                    title={t("workspaceV2.composer.modelTitle")}
                    onClick={() => setOpen((v) => !v)}
                >
                    <Cpu className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{label}</span>
                    <ChevronDown className="h-3 w-3 shrink-0" />
                </Button>
            }
        >
            <p className="m-0 mb-2 text-caption text-faint">{t("workspaceV2.composer.modelHint")}</p>
            {picker}
        </AnchoredPanel>
    );
}
