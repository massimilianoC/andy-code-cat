"use client";

import { useEffect, useMemo, useState } from "react";
import { AdminHeader } from "@/components/admin-v2/AdminHeader";
import { useRouter } from "next/navigation";
import { useTranslation } from "react-i18next";
import { getToken } from "@/lib/token-store";
import {
    getAdminLlmRegistry,
    refreshAdminLlmRegistry,
    seedAdminLlmRegistry,
    updateAdminLlmModel,
    deleteAdminLlmModel,
    setAdminLlmModelsActive,
    type AdminLlmModelDto,
    type AdminLlmProviderDto,
} from "@/lib/api/admin";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MonacoCodeEditor } from "@/components/admin/MonacoCodeEditor";
import { ProviderModelPicker, familyLabel } from "@/components/llm/ProviderModelPicker";

const LIVE_MODEL_REFRESH_INTERVAL_MS = 5 * 60 * 1000;

const ROLE_OPTIONS = [
    "dialogue",
    "dialogue_fast",
    "coding",
    "coding_fast",
    "vision",
    "vision_fast",
    "quality_check",
    "image_gen",
    "image_gen_fast",
    "embeddings",
] as const;

const EMPTY_MODEL: AdminLlmModelDto = {
    id: "",
    provider: "siliconflow",
    role: "dialogue",
    capabilities: ["chat"],
    isDefault: false,
    isFallback: true,
    isActive: true,
    displayName: "",
    description: "",
    promptTemplate: "",
    focusPromptTemplate: "",
};

export default function AdminModelsPage() {
    const { t } = useTranslation();
    const router = useRouter();
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [syncing, setSyncing] = useState(false);
    const [refreshingLive, setRefreshingLive] = useState(false);
    const [lastLiveRefreshAt, setLastLiveRefreshAt] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [saved, setSaved] = useState(false);
    const [source, setSource] = useState("env");
    const [providers, setProviders] = useState<AdminLlmProviderDto[]>([]);
    const [selectedProvider, setSelectedProvider] = useState("siliconflow");
    const [draft, setDraft] = useState<AdminLlmModelDto>(EMPTY_MODEL);
    const [activating, setActivating] = useState<string | null>(null);
    const [activationNotice, setActivationNotice] = useState<string | null>(null);

    useEffect(() => {
        const token = getToken();
        if (!token) {
            router.replace("/login");
            return;
        }

        void loadRegistry(token);
    }, [router]);

    useEffect(() => {
        const token = getToken();
        if (!token) return;
        const interval = window.setInterval(() => {
            void (async () => {
                try {
                    const result = await refreshAdminLlmRegistry(token);
                    setProviders(result.providers ?? []);
                    setSource(result.source ?? "env");
                    setLastLiveRefreshAt(result.refreshedAt);
                } catch {
                    // Quiet periodic refresh; manual refresh surfaces errors.
                }
            })();
        }, LIVE_MODEL_REFRESH_INTERVAL_MS);
        return () => window.clearInterval(interval);
    }, []);

    const activeProvider = useMemo(
        () => providers.find((provider) => provider.provider === selectedProvider) ?? null,
        [providers, selectedProvider],
    );

    /**
     * The backend enforces one default per (provider, role) and will silently re-promote this
     * very model the moment "Set default" is unchecked here with nothing else active to take
     * over — see normalizeModels' promotion branch in MongoLlmCatalogRepository.ts. Unchecking
     * would therefore look like it worked, then revert on the next load with no error shown.
     * The button is disabled in exactly that case so the constraint is visible instead of a
     * silent no-op; picking a different model as default first is the only way to move it.
     */
    const hasActiveSiblingOfRole = useMemo(
        () => (activeProvider?.models ?? []).some(
            (model) => model.id !== draft.id && model.role === draft.role && model.isActive,
        ),
        [activeProvider, draft.id, draft.role],
    );
    const canUnsetDefault = !draft.isDefault || hasActiveSiblingOfRole;

    /**
     * Models of the selected provider, grouped by author. Granularity stays per model — this is
     * only how they are laid out, because a provider that lists two hundred models is unusable as
     * a flat list, and "everything from this author" is the decision an operator actually makes.
     */
    const modelGroups = useMemo(() => {
        const groups = new Map<string, AdminLlmModelDto[]>();
        for (const model of activeProvider?.models ?? []) {
            const family = familyLabel(model.id);
            const bucket = groups.get(family);
            if (bucket) bucket.push(model);
            else groups.set(family, [model]);
        }
        return [...groups.entries()]
            .map(([family, models]) => {
                // A model the provider dropped cannot be switched back on, so it is not part of
                // what "activate this group" means. Counting it as activatable would leave the
                // button enabled with nothing left for it to do.
                const activatable = models.filter((model) => model.availability !== "deprecated");
                return {
                    family,
                    models: [...models].sort((left, right) => left.id.localeCompare(right.id)),
                    activatableIds: activatable.map((model) => model.id),
                    activeCount: models.filter((model) => model.isActive).length,
                    activatableCount: activatable.length,
                    deprecatedCount: models.length - activatable.length,
                };
            })
            .sort((left, right) => left.family.localeCompare(right.family));
    }, [activeProvider]);

    const providerActiveCount = (activeProvider?.models ?? []).filter((model) => model.isActive).length;
    const providerTotalCount = (activeProvider?.models ?? []).length;
    const providerActivatableIds = (activeProvider?.models ?? [])
        .filter((model) => model.availability !== "deprecated")
        .map((model) => model.id);

    /**
     * One request per decision, whatever its size: a single model, an author group, or the whole
     * provider. The response carries the refreshed registry, so what is rendered afterwards is
     * what was persisted rather than an optimistic guess that a failed write would leave lying.
     */
    async function applyActivation(scope: string, modelIds: string[], isActive: boolean) {
        const token = getToken();
        if (!token || modelIds.length === 0) return;
        setActivating(scope);
        setError(null);
        setActivationNotice(null);
        try {
            const result = await setAdminLlmModelsActive(token, selectedProvider, modelIds, isActive);
            setProviders(result.providers ?? []);
            setSource(result.source ?? "env");
            setActivationNotice(t("adminPages.models.notice", { count: result.applied.length, state: isActive ? "ON" : "OFF" }));
            const skipped = (result.unknown?.length ?? 0) + (result.deprecated?.length ?? 0);
            if (skipped > 0) {
                setError(t("adminPages.models.skipped", { count: skipped }));
            }
        } catch (e) {
            setError(e instanceof Error ? e.message : t("adminPages.models.err.activation"));
        } finally {
            setActivating(null);
        }
    }

    async function loadRegistry(token: string) {
        setLoading(true);
        setError(null);
        try {
            const registry = await getAdminLlmRegistry(token);
            const nextProviders = registry.providers ?? [];
            setProviders(nextProviders);
            setSource(registry.source ?? "env");

            const firstProvider = nextProviders.find((provider) => provider.provider === selectedProvider) ?? nextProviders[0] ?? null;
            if (firstProvider) {
                setSelectedProvider(firstProvider.provider);
                const firstModel = firstProvider.models[0] ?? null;
                if (firstModel) {
                    setDraft({ ...firstModel });
                } else {
                    setDraft({ ...EMPTY_MODEL, provider: firstProvider.provider });
                }
            } else {
                setDraft({ ...EMPTY_MODEL });
            }
        } catch (e: unknown) {
            setError(e instanceof Error ? e.message : t("adminPages.models.err.load"));
        } finally {
            setLoading(false);
        }
    }

    function selectProviderModel(providerKey: string, modelId?: string) {
        setSelectedProvider(providerKey);
        const provider = providers.find((entry) => entry.provider === providerKey);
        const model = modelId
            ? provider?.models.find((entry) => entry.id === modelId) ?? null
            : provider?.models[0] ?? null;
        setDraft(model ? { ...model } : { ...EMPTY_MODEL, provider: providerKey });
    }

    function createNewModel() {
        setDraft({ ...EMPTY_MODEL, provider: selectedProvider || providers[0]?.provider || "siliconflow" });
        setSaved(false);
        setError(null);
    }

    async function syncSeed() {
        const token = getToken();
        if (!token) return;

        setSyncing(true);
        setError(null);
        try {
            const result = await seedAdminLlmRegistry(token);
            setProviders(result.providers ?? []);
            setSource("mongo");
            const firstProvider = result.providers?.[0] ?? null;
            if (firstProvider) {
                setSelectedProvider(firstProvider.provider);
                setDraft(firstProvider.models[0] ?? { ...EMPTY_MODEL, provider: firstProvider.provider });
            }
        } catch (e: unknown) {
            setError(e instanceof Error ? e.message : t("adminPages.models.err.seed"));
        } finally {
            setSyncing(false);
        }
    }

    async function refreshLiveModels(tokenOverride?: string, options?: { quiet?: boolean }) {
        const token = tokenOverride ?? getToken();
        if (!token) return;

        if (!options?.quiet) {
            setRefreshingLive(true);
            setError(null);
        }
        try {
            const result = await refreshAdminLlmRegistry(token);
            const nextProviders = result.providers ?? [];
            setProviders(nextProviders);
            setSource(result.source ?? source);
            setLastLiveRefreshAt(result.refreshedAt);

            const provider = nextProviders.find((entry) => entry.provider === selectedProvider) ?? nextProviders[0] ?? null;
            if (!provider) return;
            setSelectedProvider(provider.provider);
            const currentModel = provider.models.find((model) => model.id === draft.id) ?? provider.models[0] ?? null;
            setDraft(currentModel ? { ...currentModel } : { ...EMPTY_MODEL, provider: provider.provider });
        } catch (e: unknown) {
            if (!options?.quiet) {
                setError(e instanceof Error ? e.message : t("adminPages.models.err.refresh"));
            }
        } finally {
            if (!options?.quiet) {
                setRefreshingLive(false);
            }
        }
    }

    async function saveModel() {
        const token = getToken();
        if (!token) return;
        if (!draft.provider.trim() || !draft.id.trim()) {
            setError(t("adminPages.models.err.required"));
            return;
        }

        setSaving(true);
        setSaved(false);
        setError(null);
        try {
            await updateAdminLlmModel(token, draft.provider, draft.id, {
                displayName: draft.displayName,
                description: draft.description,
                role: draft.role,
                capabilities: draft.capabilities,
                isDefault: draft.isDefault,
                isFallback: draft.isFallback,
                isActive: draft.isActive,
                promptTemplate: draft.promptTemplate,
                focusPromptTemplate: draft.focusPromptTemplate,
            });
            await loadRegistry(token);
            setSelectedProvider(draft.provider);
            setSaved(true);
            setTimeout(() => setSaved(false), 2200);
        } catch (e: unknown) {
            setError(e instanceof Error ? e.message : t("adminPages.models.err.save"));
        } finally {
            setSaving(false);
        }
    }

    async function removeModel() {
        const token = getToken();
        if (!token || !draft.id || !draft.provider) return;
        if (!window.confirm(t("adminPages.models.confirmDelete", { id: draft.id }))) return;

        setSaving(true);
        setError(null);
        try {
            await deleteAdminLlmModel(token, draft.provider, draft.id);
            await loadRegistry(token);
        } catch (e: unknown) {
            setError(e instanceof Error ? e.message : t("adminPages.models.err.delete"));
        } finally {
            setSaving(false);
        }
    }

    if (loading) {
        return <p className="text-sm text-muted-foreground">{t("adminPages.models.loading")}</p>;
    }

    return (
        <div className="flex w-full max-w-none flex-col gap-6">
            <AdminHeader
                eyebrow={t("adminV2.groups.ai")}
                title={t("adminV2.sections.models.title")}
                description={t("adminPages.models.description")}
                actions={<Button type="button" variant="outline" size="sm" onClick={() => router.push("/admin/prompts")}>{t("adminPages.models.openPrompts")}</Button>}
            />

            {error ? (
                <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                    {error}
                </div>
            ) : null}
            {activationNotice ? (
                <div aria-live="polite" className="rounded-md border border-primary/40 bg-primary/10 px-3 py-2 text-sm text-primary">
                    {activationNotice}
                </div>
            ) : null}

            <Card>
                <CardHeader>
                    <CardTitle className="text-base">{t("adminPages.models.source.title")}</CardTitle>
                    <CardDescription className="text-xs">
                        {t("adminPages.models.source.desc", { source: source.toUpperCase() })}
                    </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-wrap gap-3 items-center">
                    <Button onClick={syncSeed} disabled={syncing}>
                        {syncing ? t("adminPages.models.source.syncing") : t("adminPages.models.source.sync")}
                    </Button>
                    <Button type="button" variant="outline" onClick={() => void refreshLiveModels()} disabled={refreshingLive}>
                        {refreshingLive ? t("adminPages.models.source.refreshing") : t("adminPages.models.source.refresh")}
                    </Button>
                    <Button type="button" variant="outline" onClick={createNewModel}>
                        {t("adminPages.models.source.newModel")}
                    </Button>
                    {lastLiveRefreshAt ? (
                        <span className="text-xs text-muted-foreground">
                            {t("adminPages.models.source.refreshedAt", { time: new Date(lastLiveRefreshAt).toLocaleTimeString() })}
                        </span>
                    ) : null}
                    {saved ? <span className="text-sm text-green-400">{t("adminPages.models.source.saved")}</span> : null}
                </CardContent>
            </Card>

            <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(480px,0.95fr)_minmax(0,1.05fr)]">
                <Card>
                    <CardHeader>
                        <CardTitle className="text-base">{t("adminPages.models.list.title")}</CardTitle>
                        <CardDescription className="text-xs">
                            {t("adminPages.models.list.desc")}
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        <div className="space-y-1">
                            <Label>{t("adminPages.models.list.picker")}</Label>
                            <ProviderModelPicker
                                providers={providers}
                                valueProvider={selectedProvider}
                                valueModel={draft.id}
                                onChange={({ provider, model }) => selectProviderModel(provider, model)}
                                includeInactive
                                placeholder={t("adminPages.models.list.pickerPlaceholder")}
                                searchPlaceholder={t("adminPages.models.list.pickerSearch")}
                            />
                        </div>

                        <div className="space-y-3">
                            {/* Whole-provider switch. A new model arrives off, so this is the
                                "I trust this provider" shortcut - and the way back out of it. */}
                            {providerTotalCount > 0 ? (
                                <div className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2">
                                    <div className="min-w-0">
                                        <div className="text-sm font-medium text-foreground truncate">{selectedProvider}</div>
                                        <div className="text-[11px] text-muted-foreground">
                                            {t("adminPages.models.list.providerCount", { active: providerActiveCount, total: providerActivatableIds.length })}
                                            {providerTotalCount > providerActivatableIds.length
                                                ? t("adminPages.models.list.deprecated", { count: providerTotalCount - providerActivatableIds.length })
                                                : ""}
                                        </div>
                                    </div>
                                    <div className="flex gap-1 shrink-0">
                                        <Button
                                            type="button"
                                            size="sm"
                                            variant="outline"
                                            disabled={activating !== null || providerActiveCount === providerActivatableIds.length}
                                            onClick={() => applyActivation("provider", providerActivatableIds, true)}
                                        >
                                            {activating === "provider" ? "…" : t("adminPages.models.list.allOn")}
                                        </Button>
                                        <Button
                                            type="button"
                                            size="sm"
                                            variant="outline"
                                            disabled={activating !== null || providerActiveCount === 0}
                                            onClick={() => applyActivation(
                                                "provider",
                                                (activeProvider?.models ?? []).map((model) => model.id),
                                                false,
                                            )}
                                        >
                                            {t("adminPages.models.list.allOff")}
                                        </Button>
                                    </div>
                                </div>
                            ) : null}

                            {modelGroups.map((group) => (
                                <div key={group.family} className="rounded-lg border border-border">
                                    <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
                                        <div className="min-w-0">
                                            <div className="text-xs font-semibold text-foreground truncate">{group.family}</div>
                                            <div className="text-[10px] text-muted-foreground">
                                                {t("adminPages.models.list.groupCount", { active: group.activeCount, total: group.activatableCount })}
                                                {group.deprecatedCount > 0 ? t("adminPages.models.list.deprecated", { count: group.deprecatedCount }) : ""}
                                            </div>
                                        </div>
                                        <div className="flex gap-1 shrink-0">
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant="ghost"
                                                className="h-6 px-2 text-[10px]"
                                                disabled={activating !== null || group.activeCount === group.activatableCount}
                                                onClick={() => applyActivation(
                                                    "family:" + group.family,
                                                    group.activatableIds,
                                                    true,
                                                )}
                                            >
                                                {activating === "family:" + group.family ? "…" : t("adminPages.models.list.on")}
                                            </Button>
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant="ghost"
                                                className="h-6 px-2 text-[10px]"
                                                disabled={activating !== null || group.activeCount === 0}
                                                onClick={() => applyActivation(
                                                    "family:" + group.family,
                                                    group.models.map((model) => model.id),
                                                    false,
                                                )}
                                            >
                                                {t("adminPages.models.list.off")}
                                            </Button>
                                        </div>
                                    </div>

                                    <div className="divide-y divide-border">
                                        {group.models.map((model) => (
                                            <div key={model.id} className="flex items-center gap-2 px-3 py-2">
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    onClick={() => selectProviderModel(selectedProvider, model.id)}
                                                    className="h-auto min-w-0 flex-1 items-start justify-start whitespace-normal px-0 py-1 text-left"
                                                >
                                                    <div className="w-full">
                                                        <div className="text-sm font-medium text-foreground break-words">
                                                        {model.displayName || model.id}
                                                        </div>
                                                        <div className="mt-0.5 break-all font-mono text-[11px] text-muted-foreground">
                                                            {model.id}
                                                            {model.availability === "deprecated" ? t("adminPages.models.list.noLongerOffered") : ""}
                                                        </div>
                                                        {model.isDefault ? (
                                                            // One default per (provider, role) is enforced server-side and is
                                                            // otherwise invisible here — this is the only place an operator can
                                                            // see, at a glance, which model currently holds it for its role.
                                                            <div className="mt-0.5 text-[10px] font-medium text-primary">
                                                                {t("adminPages.models.list.defaultFor", { role: model.role })}
                                                            </div>
                                                        ) : null}
                                                    </div>
                                                </Button>
                                                <Button
                                                    type="button"
                                                    size="sm"
                                                    variant={model.isActive ? "default" : "outline"}
                                                    className="h-6 shrink-0 px-2 text-[10px]"
                                                    disabled={activating !== null || (model.availability === "deprecated" && !model.isActive)}
                                                    onClick={() => applyActivation("model:" + model.id, [model.id], !model.isActive)}
                                                    aria-pressed={model.isActive}
                                                    title={model.availability === "deprecated"
                                                        ? t("adminPages.models.list.goneTitle")
                                                        : model.isActive ? t("adminPages.models.list.deactivate") : t("adminPages.models.list.activate")}
                                                >
                                                    {activating === "model:" + model.id
                                                        ? "…"
                                                        : model.availability === "deprecated" ? t("adminPages.models.list.gone")
                                                            : model.isActive ? "ON" : "OFF"}
                                                </Button>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            ))}

                            {providerTotalCount === 0 ? (
                                <p className="text-xs text-muted-foreground">{t("adminPages.models.list.empty")}</p>
                            ) : null}
                        </div>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader>
                        <CardTitle className="text-base">{t("adminPages.models.editor.title")}</CardTitle>
                        <CardDescription className="text-xs">
                            {t("adminPages.models.editor.desc")}
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-5">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div className="space-y-1">
                                <Label>{t("adminPages.models.editor.provider")}</Label>
                                <Input
                                    value={draft.provider}
                                    onChange={(e) => setDraft((prev) => ({ ...prev, provider: e.target.value }))}
                                    placeholder="siliconflow"
                                />
                            </div>
                            <div className="space-y-1">
                                <Label>{t("adminPages.models.editor.modelId")}</Label>
                                <Input
                                    value={draft.id}
                                    onChange={(e) => setDraft((prev) => ({ ...prev, id: e.target.value }))}
                                    placeholder="provider/model-name"
                                />
                            </div>
                            <div className="space-y-1">
                                <Label>{t("adminPages.models.editor.displayName")}</Label>
                                <Input
                                    value={draft.displayName ?? ""}
                                    onChange={(e) => setDraft((prev) => ({ ...prev, displayName: e.target.value }))}
                                    placeholder={t("adminPages.models.editor.displayNamePlaceholder")}
                                />
                            </div>
                            <div className="space-y-1">
                                <Label>{t("adminPages.models.editor.role")}</Label>
                                <select
                                    value={draft.role}
                                    onChange={(e) => setDraft((prev) => ({ ...prev, role: e.target.value }))}
                                    className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                                >
                                    {ROLE_OPTIONS.map((role) => (
                                        <option key={role} value={role}>{role}</option>
                                    ))}
                                </select>
                            </div>
                        </div>

                        <div className="space-y-1">
                            <Label>{t("adminPages.models.editor.description")}</Label>
                            <Input
                                value={draft.description ?? ""}
                                onChange={(e) => setDraft((prev) => ({ ...prev, description: e.target.value }))}
                                placeholder={t("adminPages.models.editor.descriptionPlaceholder")}
                            />
                        </div>

                        <div className="space-y-1">
                            <Label>{t("adminPages.models.editor.capabilities")}</Label>
                            <Input
                                value={draft.capabilities.join(", ")}
                                onChange={(e) => setDraft((prev) => ({
                                    ...prev,
                                    capabilities: e.target.value.split(",").map((item) => item.trim()).filter(Boolean),
                                }))}
                                placeholder="chat, vision"
                            />
                        </div>

                        <div className="flex flex-wrap gap-2">
                            <Button type="button" variant={draft.isActive ? "default" : "outline"} onClick={() => setDraft((prev) => ({ ...prev, isActive: !prev.isActive }))}>
                                {draft.isActive ? t("adminPages.models.editor.published") : t("adminPages.models.editor.unpublished")}
                            </Button>
                            <Button
                                type="button"
                                variant={draft.isDefault ? "default" : "outline"}
                                disabled={draft.isDefault && !canUnsetDefault}
                                title={draft.isDefault && !canUnsetDefault
                                    ? t("adminPages.models.editor.onlyActive", { role: draft.role, provider: draft.provider })
                                    : undefined}
                                onClick={() => setDraft((prev) => ({ ...prev, isDefault: !prev.isDefault }))}
                            >
                                {draft.isDefault ? t("adminPages.models.editor.default") : t("adminPages.models.editor.setDefault")}
                            </Button>
                            <Button type="button" variant={draft.isFallback ? "secondary" : "outline"} onClick={() => setDraft((prev) => ({ ...prev, isFallback: !prev.isFallback }))}>
                                {draft.isFallback ? t("adminPages.models.editor.fallback") : t("adminPages.models.editor.setFallback")}
                            </Button>
                        </div>

                        <div className="space-y-1">
                            <Label>{t("adminPages.models.editor.promptTemplate")}</Label>
                            <MonacoCodeEditor
                                language="markdown"
                                height="220px"
                                value={draft.promptTemplate ?? ""}
                                onChange={(value) => setDraft((prev) => ({ ...prev, promptTemplate: value }))}
                            />
                        </div>

                        <div className="space-y-1">
                            <Label>{t("adminPages.models.editor.focusTemplate")}</Label>
                            <MonacoCodeEditor
                                language="markdown"
                                height="180px"
                                value={draft.focusPromptTemplate ?? ""}
                                onChange={(value) => setDraft((prev) => ({ ...prev, focusPromptTemplate: value }))}
                            />
                        </div>

                        <div className="flex flex-wrap gap-3">
                            <Button onClick={saveModel} disabled={saving}>
                                {saving ? t("adminPages.common.saving") : t("adminPages.models.editor.save")}
                            </Button>
                            <Button type="button" variant="destructive" onClick={removeModel} disabled={saving || !draft.id}>
                                {t("adminPages.models.editor.delete")}
                            </Button>
                        </div>
                    </CardContent>
                </Card>
            </div>
        </div>
    );
}
