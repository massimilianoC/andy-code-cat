/**
 * ARTIFACT_CONTEXT_TOO_LARGE (FOCUSED_EDIT_SPEC.md "Whole-version context"): a follow-up sends the
 * whole current version, and the server refuses a turn that would not fit the selected model's
 * context instead of cutting the version. These helpers read the refusal and list the catalog
 * models the same turn would fit in.
 */
import { ApiError } from "../api/call";
import type { LlmProviderCatalogDto } from "../api/llm";

export const ARTIFACT_CONTEXT_TOO_LARGE = "ARTIFACT_CONTEXT_TOO_LARGE";

export interface ContextTooLarge {
    /** Prompt estimate plus the output reserve, in tokens. */
    requiredTokens: number;
    /** The refused model's context window. */
    availableTokens: number;
    provider?: string;
    model?: string;
}

/** The refusal's numbers, or null when `error` is not that refusal. */
export function readContextTooLarge(error: unknown): ContextTooLarge | null {
    if (!(error instanceof ApiError) || error.code !== ARTIFACT_CONTEXT_TOO_LARGE) return null;
    const details = (error.details ?? {}) as Record<string, unknown>;
    if (typeof details.requiredTokens !== "number" || typeof details.availableTokens !== "number") return null;
    return {
        requiredTokens: details.requiredTokens,
        availableTokens: details.availableTokens,
        provider: typeof details.provider === "string" ? details.provider : undefined,
        model: typeof details.model === "string" ? details.model : undefined,
    };
}

export interface FittingModel {
    provider: string;
    model: string;
    label: string;
    contextWindowTokens: number;
    priceTier?: string;
}

const PRICE_ORDER = ["free", "€", "€€", "€€€", "€€€€"];

/**
 * Active, dispatchable chat models whose known context window holds `requiredTokens`. A model whose
 * window the provider does not report is left out: offering it could only fail the same way.
 * Cheapest first, then the smallest window that fits.
 */
export function modelsThatFit(providers: LlmProviderCatalogDto[], requiredTokens: number): FittingModel[] {
    const fitting: FittingModel[] = [];
    for (const provider of providers) {
        if (!provider.isActive || (provider.requiresKey && !provider.hasApiKeyConfigured)) continue;
        for (const model of provider.models) {
            if (!model.isActive || !model.capabilities.includes("chat")) continue;
            if (!model.contextWindowTokens || model.contextWindowTokens < requiredTokens) continue;
            fitting.push({
                provider: provider.provider,
                model: model.id,
                label: model.displayName ?? model.id,
                contextWindowTokens: model.contextWindowTokens,
                priceTier: model.priceTier,
            });
        }
    }
    const rank = (tier?: string) => (tier ? PRICE_ORDER.indexOf(tier) : PRICE_ORDER.length);
    return fitting.sort((a, b) => rank(a.priceTier) - rank(b.priceTier) || a.contextWindowTokens - b.contextWindowTokens);
}

export function formatTokens(tokens: number): string {
    if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(tokens % 1_000_000 === 0 ? 0 : 1)}M`;
    if (tokens >= 1_000) return `${Math.round(tokens / 1_000)}k`;
    return String(tokens);
}
