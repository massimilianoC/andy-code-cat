/**
 * What a paid call will cost, known before it is made (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §10.5,
 * §10.9): the pre-call check, the `max_tokens` clamp and the live meter of a prepaid account read it.
 * Never the network: the catalogue price comes from the live catalog's cache, the FX from the
 * stored rate card (through the cost service's `price`).
 *
 * The figure is the ledger's own: each candidate is priced by `price` exactly as a row would be
 * (FX, infra share, markup, fixed fee), in micro-credits. A call can end up priced on more than one
 * basis (OpenRouter's reported cost when it sends one, the flat rate when it does not), so the
 * estimate is the **highest** of the bases that may apply: a hold covers what the row may charge.
 *
 * | the model                                                     | priced with                      |
 * |---------------------------------------------------------------|----------------------------------|
 * | SiliconFlow model in the price table                          | the table (as its rows are)      |
 * | OpenRouter, usage accounting on, catalogue price known        | the catalogue price              |
 * | OpenRouter otherwise, any model with a catalogue price        | max(catalogue, the flat rate)    |
 * | no price anywhere (LM Studio, a new provider, a model the catalog has not listed) | the rate card's flat rate per 1k tokens (`costBasis: estimate` on its row) |
 * | no price anywhere and a flat rate of 0                         | not priced: refused for prepaid (`MODEL_NOT_PRICED`) |
 *
 * Images: the SiliconFlow per-image table, or the flat rate per image; neither → not priced.
 */
import type { PricedCost, RecordCostInput } from "../cost/CostTransactionService";
import { getSiliconFlowPrice } from "../llm/siliconflowPricing";
import { cachedModelFacts } from "../llm/liveProviderCatalog";
import type { ResourceType } from "../../domain/entities/CostTransaction";
import type { TokenPricePerM } from "./SpendMeter";

export interface CallPriceInput {
    userId: string;
    projectId: string;
    resourceType: ResourceType;
    provider: string;
    model: string;
    /** The caller's catalogue price, when it has one (GenerateArtifact). */
    tokenPricePerM?: TokenPricePerM;
    /** PROVIDER_USAGE_ACCOUNTING: OpenRouter reports its own cost on every call. */
    usageAccounting: boolean;
    price(input: RecordCostInput): PricedCost;
}

export interface ChatPriceEstimate {
    /** False when nothing prices the call: refused for prepaid accounts. */
    priced: boolean;
    /** Which bases the estimate took the highest of. */
    bases: Array<"catalogue" | "price-table" | "flat">;
    /** micro-credits of a call with these token counts, as the ledger would charge it (the highest basis). */
    costMicro(promptTokens: number, outputTokens: number): bigint;
    /** micro-credits of one more output token (the highest basis), fractional. */
    outputMicroPerToken: number;
    /** The model reasons before it answers (catalogue facts), if known. */
    reasoning?: boolean;
    /** The per-token price in USD, when one is known: the meter's. */
    tokenPricePerM?: TokenPricePerM;
}

const PER_M = 1_000_000;

function usable(price: TokenPricePerM | undefined): price is TokenPricePerM {
    return !!price && Number.isFinite(price.inputUsdPerM) && Number.isFinite(price.outputUsdPerM)
        && price.inputUsdPerM >= 0 && price.outputUsdPerM >= 0;
}

function creditsOf(priced: PricedCost): bigint {
    return BigInt(priced.creditsMicro ?? 0);
}

export function estimateChatCall(input: CallPriceInput): ChatPriceEstimate {
    const base = { userId: input.userId, projectId: input.projectId, resourceType: input.resourceType };
    const facts = cachedModelFacts(input.provider, input.model);
    const table = input.provider === "siliconflow" ? getSiliconFlowPrice(input.model) : undefined;
    const tablePrice = table?.priceUnit === "per_m_tokens" ? { inputUsdPerM: table.input, outputUsdPerM: table.output } : undefined;
    const cataloguePrice = usable(input.tokenPricePerM)
        ? input.tokenPricePerM
        : facts && typeof facts.inputUsdPerM === "number" && typeof facts.outputUsdPerM === "number"
            ? { inputUsdPerM: facts.inputUsdPerM, outputUsdPerM: facts.outputUsdPerM }
            : undefined;

    const candidates: Array<{ basis: "catalogue" | "price-table" | "flat"; cost: (p: number, o: number) => bigint }> = [];
    const tokenCandidate = (price: TokenPricePerM) => (p: number, o: number) => creditsOf(input.price({
        ...base,
        providerCostUsd: (p / PER_M) * price.inputUsdPerM + (o / PER_M) * price.outputUsdPerM,
        providerCostSource: "price-table",
    }));
    if (usable(tablePrice)) candidates.push({ basis: "price-table", cost: tokenCandidate(tablePrice) });
    else if (usable(cataloguePrice)) candidates.push({ basis: "catalogue", cost: tokenCandidate(cataloguePrice) });

    // The row is priced from a figure the provider or the table gives, or else from the flat rate.
    const providerAlwaysPrices = usable(tablePrice) || (input.provider === "openrouter" && input.usageAccounting && usable(cataloguePrice));
    const flat = (p: number, o: number) => creditsOf(input.price({ ...base, units: { promptTokens: p, completionTokens: o, totalTokens: p + o } }));
    const flatPrices = flat(1_000, 1_000) > flat(0, 0);
    if (!providerAlwaysPrices && flatPrices) candidates.push({ basis: "flat", cost: flat });

    const costMicro = (p: number, o: number) => candidates.reduce((max, c) => {
        const value = c.cost(p, o);
        return value > max ? value : max;
    }, 0n);
    const outputMicroPerToken = candidates.reduce((max, c) => Math.max(max, Number(c.cost(0, PER_M) - c.cost(0, 0)) / PER_M), 0);
    const meterPrice = usable(tablePrice) ? tablePrice : usable(cataloguePrice) ? cataloguePrice : undefined;
    return {
        priced: candidates.length > 0,
        bases: candidates.map((c) => c.basis),
        costMicro,
        outputMicroPerToken,
        ...(facts?.reasoning !== undefined ? { reasoning: facts.reasoning } : {}),
        ...(meterPrice ? { tokenPricePerM: meterPrice } : {}),
    };
}

/** micro-credits of `images` images of `model`: the per-image table, else the flat rate; null when neither prices it. */
export function estimateImageCall(input: Omit<CallPriceInput, "tokenPricePerM" | "usageAccounting">, images: number): bigint | null {
    const base = { userId: input.userId, projectId: input.projectId, resourceType: input.resourceType };
    const table = getSiliconFlowPrice(input.model);
    const candidates: bigint[] = [];
    if (table?.priceUnit === "per_image") {
        candidates.push(creditsOf(input.price({ ...base, providerCostUsd: table.input * images, providerCostSource: "price-table" })));
    }
    const flat = creditsOf(input.price({ ...base, units: { imageCount: images } }));
    const flatNone = creditsOf(input.price({ ...base, units: { imageCount: 0 } }));
    if (flat > flatNone) candidates.push(flat);
    if (candidates.length === 0) return null;
    return candidates.reduce((max, value) => (value > max ? value : max), 0n);
}

/**
 * What the request says about reasoning (OpenRouter `reasoning`, `include_reasoning`, `thinking`,
 * `enable_thinking`): true when it asks for it, false when it explicitly turns it off, undefined
 * when it says nothing (the catalogue's fact then decides).
 */
export function reasoningRequested(body: Record<string, unknown>): boolean | undefined {
    const reasoning = body.reasoning;
    if (reasoning && typeof reasoning === "object") {
        const r = reasoning as { enabled?: unknown; effort?: unknown; exclude?: unknown };
        return !(r.enabled === false || r.effort === "none");
    }
    if (body.include_reasoning === true) return true;
    // `include_reasoning: false` only hides the reasoning on OpenRouter: the model still reasons and
    // bills for it, so it is not an "off" switch and the catalogue's fact decides.
    const thinking = body.thinking;
    if (thinking && typeof thinking === "object") return (thinking as { type?: unknown }).type !== "disabled";
    if (body.enable_thinking === true) return true;
    if (body.enable_thinking === false) return false;
    return undefined;
}

/** Whether the request asks the model to reason. */
export function requestAsksForReasoning(body: Record<string, unknown>): boolean {
    return reasoningRequested(body) === true;
}
