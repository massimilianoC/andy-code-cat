import type { LlmProviderCatalogDto } from "@/lib/api/llm";

export interface ModelRef {
    provider: string;
    model: string;
}

const RECENT_KEY = "dashboardV2.recentModels";
const RECENT_MAX = 5;

/** Providers the platform default skips unless nothing else is active (API catalogModels.ts). */
const LOCAL_PROVIDERS = new Set(["lmstudio"]);

/**
 * What "Automatico" resolves to for a Vibe run with no model chosen — for the label only. Mirrors
 * `resolvePlatformDefault` (apps/api/src/application/llm/catalogModels.ts). The choice itself is
 * never made here: with "Automatico" the web sends no model and the server pins this default
 * (`pinAutomaticModel`), so its result must never be sent as the run's model (B5 audit P6).
 */
export function platformDefaultModel(providers: readonly LlmProviderCatalogDto[], preferredProvider?: string): ModelRef | null {
    const active = providers.filter((provider) => provider.isActive);
    const ranked = [
        ...active.filter((provider) => provider.provider === preferredProvider),
        ...active.filter((provider) => provider.provider !== preferredProvider && !LOCAL_PROVIDERS.has(provider.provider)),
        ...active.filter((provider) => provider.provider !== preferredProvider && LOCAL_PROVIDERS.has(provider.provider)),
    ];
    type Model = LlmProviderCatalogDto["models"][number];
    const isDialogueDefault = (model: Model) => model.isActive && model.isDefault && model.role === "dialogue";
    const isAnyDefault = (model: Model) => model.isActive && model.isDefault;
    for (const matches of [isDialogueDefault, isAnyDefault]) {
        for (const provider of ranked) {
            const model = provider.models.find(matches);
            if (model) return { provider: provider.provider, model: model.id };
        }
    }
    return null;
}

export function findModel(providers: readonly LlmProviderCatalogDto[], ref: ModelRef) {
    const provider = providers.find((entry) => entry.provider === ref.provider);
    const model = provider?.models.find((entry) => entry.id === ref.model);
    return provider && model ? { provider, model } : null;
}

/** A short, readable name: the display name, else the id without its vendor prefix. */
export function modelLabel(providers: readonly LlmProviderCatalogDto[], ref: ModelRef): string {
    const found = findModel(providers, ref);
    if (found?.model.displayName) return found.model.displayName;
    const id = ref.model;
    return id.includes("/") ? id.slice(id.lastIndexOf("/") + 1) : id;
}

export function loadRecentModels(): ModelRef[] {
    try {
        const raw = localStorage.getItem(RECENT_KEY);
        const parsed: unknown = raw ? JSON.parse(raw) : [];
        if (!Array.isArray(parsed)) return [];
        return parsed
            .filter((entry): entry is ModelRef => Boolean(entry) && typeof entry.provider === "string" && typeof entry.model === "string")
            .slice(0, RECENT_MAX);
    } catch {
        return [];
    }
}

/** Puts `ref` first in the recent list and returns the new list. */
export function rememberModel(ref: ModelRef): ModelRef[] {
    const next = [ref, ...loadRecentModels().filter((entry) => entry.provider !== ref.provider || entry.model !== ref.model)].slice(0, RECENT_MAX);
    try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {
        // storage unavailable: the list just is not kept
    }
    return next;
}
