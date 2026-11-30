"use client";

import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { LlmProviderCatalogDto } from "@/lib/api/llm";
import { formatTokens, modelsThatFit, type ContextTooLarge } from "@/lib/workspace/contextFit";

interface ContextTooLargeDialogProps {
    refusal: ContextTooLarge | null;
    providers: LlmProviderCatalogDto[];
    onPick: (provider: string, model: string) => void;
    onClose: () => void;
}

/**
 * Shown when a follow-up was refused because the whole current version does not fit the selected
 * model's context. Lists the active models it fits in; picking one resends the same message with it.
 */
export default function ContextTooLargeDialog({ refusal, providers, onPick, onClose }: ContextTooLargeDialogProps) {
    const { t } = useTranslation();
    const fitting = refusal ? modelsThatFit(providers, refusal.requiredTokens) : [];

    return (
        <Dialog open={Boolean(refusal)} onOpenChange={(open) => { if (!open) onClose(); }}>
            <DialogContent className="max-w-lg">
                <DialogHeader>
                    <DialogTitle>{t("workspace.contextTooLarge.title")}</DialogTitle>
                    <DialogDescription>
                        {refusal
                            ? t("workspace.contextTooLarge.description", {
                                required: formatTokens(refusal.requiredTokens),
                                available: formatTokens(refusal.availableTokens),
                                model: refusal.model ?? "",
                            })
                            : null}
                    </DialogDescription>
                </DialogHeader>
                {fitting.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t("workspace.contextTooLarge.none")}</p>
                ) : (
                    <ul className="max-h-72 space-y-2 overflow-y-auto" aria-label={t("workspace.contextTooLarge.listLabel")}>
                        {fitting.map((candidate) => (
                            <li key={`${candidate.provider}/${candidate.model}`} className="flex items-center justify-between gap-3 rounded-md border p-2">
                                <div className="min-w-0">
                                    <div className="truncate text-sm font-medium">{candidate.label}</div>
                                    <div className="text-xs text-muted-foreground">
                                        {candidate.provider} · {t("workspace.contextTooLarge.window", { tokens: formatTokens(candidate.contextWindowTokens) })}
                                        {candidate.priceTier ? ` · ${candidate.priceTier}` : ""}
                                    </div>
                                </div>
                                <Button size="sm" onClick={() => onPick(candidate.provider, candidate.model)}>
                                    {t("workspace.contextTooLarge.resend")}
                                </Button>
                            </li>
                        ))}
                    </ul>
                )}
                <div className="flex justify-end">
                    <Button variant="outline" size="sm" onClick={onClose}>{t("workspace.contextTooLarge.cancel")}</Button>
                </div>
            </DialogContent>
        </Dialog>
    );
}
