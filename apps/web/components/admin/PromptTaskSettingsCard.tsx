"use client";

import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MonacoCodeEditor } from "@/components/admin/MonacoCodeEditor";
import { ProviderModelPicker } from "@/components/llm/ProviderModelPicker";
import type { PromptTaskSettingDto, AdminLlmProviderDto } from "@/lib/api/admin";

interface PromptTaskSettingsCardProps {
    title: string;
    description: string;
    helperText?: string;
    value: PromptTaskSettingDto;
    onFieldChange: <K extends keyof PromptTaskSettingDto>(key: K, value: PromptTaskSettingDto[K]) => void;
    /** When provided, renders provider + model as catalog-driven dropdowns. */
    providers?: AdminLlmProviderDto[];
    requiredCapability?: "chat" | "vision" | "image_generation" | "video_generation" | "tools" | "embeddings";
    /**
     * When true, this task's `systemTemplate` is never read by any backend pipeline for
     * this task (routing-only: provider/model/temperature only). The override editor is
     * hidden entirely and a short note is shown instead.
     */
    routingOnly?: boolean;
    /** Platform default text for this task's system-template slot, from the prompt registry endpoint. */
    registryDefaultText?: string;
    /** sha256:<16 hex> hash of `registryDefaultText`, from the prompt registry endpoint. */
    registryDefaultTextHash?: string;
}

export function PromptTaskSettingsCard({
    title,
    description,
    helperText,
    value,
    onFieldChange,
    providers,
    requiredCapability = "chat",
    routingOnly = false,
    registryDefaultText,
    registryDefaultTextHash,
}: PromptTaskSettingsCardProps) {
    const { t } = useTranslation();
    const isOverride = value.systemTemplate.trim().length > 0;
    const isStale = isOverride && Boolean(registryDefaultTextHash) &&
        (!value.systemTemplateBaselineHash || value.systemTemplateBaselineHash !== registryDefaultTextHash);
    const activeProviders = providers
        ? providers
            .filter((provider) => provider.isActive)
            .map((provider) => ({
                ...provider,
                models: provider.models.filter((model) => model.isActive),
            }))
            .filter((provider) => provider.models.length > 0)
        : [];
    const selectedProvider = activeProviders.find((p) => p.provider === value.provider) ?? activeProviders[0];
    const modelOptions = selectedProvider?.models.filter((m) => m.isActive) ?? [];
    const selectedModelValue = modelOptions.some((model) => model.id === value.model)
        ? value.model
        : (modelOptions[0]?.id ?? value.model);

    function handleSelectionChange(next: { provider: string; model: string }) {
        onFieldChange("provider", next.provider);
        onFieldChange("model", next.model);
    }

    return (
        <div className="border-t border-border pt-4 space-y-4">
            <div className="space-y-1">
                <Label>{title}</Label>
                <p className="text-xs text-muted-foreground">{description}</p>
            </div>

            <div className="flex items-center gap-3">
                <Button
                    type="button"
                    variant={value.enabled ? "default" : "outline"}
                    onClick={() => onFieldChange("enabled", !value.enabled)}
                >
                    {value.enabled ? t("adminPages.common.enabled") : t("adminPages.common.disabled")}
                </Button>
                {helperText ? <span className="text-xs text-muted-foreground">{helperText}</span> : null}
            </div>

            <div className="flex flex-col gap-4 md:flex-row md:items-end">
                <div className="min-w-0 space-y-1 md:flex-1">
                    <Label>{t("adminPages.prompts.card.picker")}</Label>
                    {activeProviders.length > 0 ? (
                        <ProviderModelPicker
                            providers={activeProviders}
                            valueProvider={selectedProvider?.provider ?? value.provider}
                            valueModel={selectedModelValue}
                            onChange={handleSelectionChange}
                            preferredCapability={requiredCapability}
                            placeholder={t("adminPages.models.list.pickerPlaceholder")}
                            searchPlaceholder={t("adminPages.models.list.pickerSearch")}
                        />
                    ) : (
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <Input
                                value={value.provider}
                                onChange={(e) => onFieldChange("provider", e.target.value)}
                                placeholder="siliconflow"
                            />
                            <Input
                                value={value.model}
                                onChange={(e) => onFieldChange("model", e.target.value)}
                                placeholder="model-id"
                            />
                        </div>
                    )}
                </div>

                <div className="space-y-1 md:w-28">
                    <Label>{t("adminPages.prompts.card.temperature")}</Label>
                    <Input
                        type="number"
                        step="0.1"
                        value={String(value.temperature)}
                        onChange={(e) => onFieldChange("temperature", Number(e.target.value) || 0)}
                    />
                </div>
                <div className="space-y-1 md:w-44">
                    <Label>{t("adminPages.prompts.card.maxTokens")}</Label>
                    <Input
                        type="number"
                        value={String(value.maxCompletionTokens)}
                        onChange={(e) => onFieldChange("maxCompletionTokens", Number(e.target.value) || 256)}
                    />
                </div>
            </div>

            {routingOnly ? (
                <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                    {t("adminPages.prompts.card.routingOnly")}
                </p>
            ) : (
                <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <Label>{t("adminPages.prompts.card.override")}</Label>
                        <div className="flex items-center gap-2">
                            {isStale && (
                                <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[0.68rem] text-amber-400">
                                    {t("adminPages.prompts.card.stale")}
                                </span>
                            )}
                            {isOverride && (
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => {
                                        onFieldChange("systemTemplate", "");
                                        onFieldChange("systemTemplateBaselineHash", undefined);
                                    }}
                                >
                                    {t("adminPages.prompts.card.reset")}
                                </Button>
                            )}
                        </div>
                    </div>
                    <p className="text-xs text-muted-foreground">
                        {isOverride
                            ? t("adminPages.prompts.card.overriding")
                            : t("adminPages.prompts.card.empty")}
                    </p>
                    <MonacoCodeEditor
                        language="markdown"
                        value={value.systemTemplate}
                        onChange={(v) => onFieldChange("systemTemplate", v)}
                    />
                    {registryDefaultText !== undefined && (
                        <details className="rounded-md border border-border">
                            <summary className="cursor-pointer px-3 py-2 text-xs font-medium text-muted-foreground">
                                {t("adminPages.prompts.card.defaultText")}
                            </summary>
                            <div className="px-3 pb-3">
                                <MonacoCodeEditor
                                    language="markdown"
                                    value={registryDefaultText}
                                    readOnly
                                    height="200px"
                                />
                            </div>
                        </details>
                    )}
                </div>
            )}
        </div>
    );
}

