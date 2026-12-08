/**
 * What an LLM call cost the provider — the one reading rule.
 *
 * Costing a completion is two steps here and one in `CostTransactionService`:
 *
 *   1. take the provider's own number when it gives one (`usage.cost`, USD);
 *   2. otherwise compute it from the per-model price table, which today only SiliconFlow needs
 *      because it is the only configured provider that does not report cost;
 *   3. `CostTransactionService` prices the call from that figure (or, when there is none, from the
 *      flat rate, marking the row an estimate) with the one rate table, and writes the ledger row.
 *
 * Call sites supply what they observed; they do not decide how it prices.
 */

import { getSiliconFlowPrice } from "../llm/siliconflowPricing";
import type { RecordCostInput } from "./CostTransactionService";

export interface LlmTokenUsage {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
}

export interface ReadProviderCostInput {
    provider: string;
    modelId: string;
    /** The provider's `usage` object exactly as returned; `usage.cost` is read from it if present. */
    providerUsage?: unknown;
    usage: LlmTokenUsage;
    /**
     * A cost already extracted by the caller — the streaming path accumulates it from SSE chunks,
     * where there is no final `usage` object to read. Wins over everything below when present.
     */
    explicitCostUsd?: number;
}

export interface ProviderCost {
    usd: number;
    source: "provider" | "price-table";
}

/**
 * Step 1 and 2: what the call actually cost the provider, in USD, and where that figure came from,
 * or `undefined` when nothing can say. `undefined` is not zero — zero would claim the call was
 * free, and the ledger would record that claim.
 */
export function readProviderCost(input: ReadProviderCostInput): ProviderCost | undefined {
    if (typeof input.explicitCostUsd === "number" && Number.isFinite(input.explicitCostUsd)) {
        return { usd: input.explicitCostUsd, source: "provider" };
    }

    // OpenRouter reports `usage.cost` in USD; some compatible providers send it as a string.
    const raw = (input.providerUsage as { cost?: unknown } | undefined)?.cost;
    if (typeof raw === "number" && Number.isFinite(raw)) return { usd: raw, source: "provider" };
    if (typeof raw === "string") {
        const parsed = parseFloat(raw);
        if (!Number.isNaN(parsed)) return { usd: parsed, source: "provider" };
    }

    // SiliconFlow does not return cost at all, so it is priced from the per-model table.
    if (input.provider === "siliconflow") {
        const price = getSiliconFlowPrice(input.modelId);
        if (price && price.priceUnit === "per_m_tokens") {
            return {
                usd: (input.usage.promptTokens / 1_000_000) * price.input
                    + (input.usage.completionTokens / 1_000_000) * price.output,
                source: "price-table",
            };
        }
    }

    return undefined;
}

/** `readProviderCost`, USD only. */
export function readProviderCostUsd(input: ReadProviderCostInput): number | undefined {
    return readProviderCost(input)?.usd;
}

/**
 * The cost part of a ledger row for one text-model call: the provider figure with its source, and
 * the tokens. Spread into `CostTransactionService.record({ ... })`.
 */
export function llmCallCost(input: ReadProviderCostInput): Pick<RecordCostInput, "providerCostUsd" | "providerCostSource" | "units"> {
    const cost = readProviderCost(input);
    return {
        ...(cost ? { providerCostUsd: cost.usd, providerCostSource: cost.source } : {}),
        units: {
            promptTokens: input.usage.promptTokens,
            completionTokens: input.usage.completionTokens,
            totalTokens: input.usage.totalTokens,
        },
    };
}
