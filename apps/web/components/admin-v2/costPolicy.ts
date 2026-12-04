import type { ResourceTypeCostPolicyDto } from "@/lib/api/cost";

/**
 * Cost policy: the transaction types grouped as the API knows them. Shared by the classic Platform
 * page and the Costi e tariffe section of the new interface.
 */
// ── Cost policy groups ─────────────────────────────────────────────────────────
export const COST_TYPE_GROUPS: Array<{
    label: string;
    note: string;
    rateField: "tokenRateEurPer1k" | "assetRateEur" | null;
    rateLabel: string | null;
    types: Array<{ key: string; label: string }>;
}> = [
    {
        label: "LLM Calls",
        note: "Token-based cost. OpenRouter reports actual USD cost and it is used directly; SiliconFlow uses token-count estimate.",
        rateField: "tokenRateEurPer1k",
        rateLabel: "\u20ac/1k tokens",
        types: [
            { key: "llm.chat",           label: "Chat" },
            { key: "llm.preprompt",      label: "Pre-prompt" },
            { key: "llm.prompt_opt",     label: "Prompt optimizer" },
            { key: "llm.template_draft", label: "Template draft" },
            { key: "llm.embedding",      label: "Embedding" },
            { key: "llm.background",     label: "Background task" },
        ],
    },
    {
        label: "Image Generation",
        note: "Per-asset billing. Provider reports USD per image where available.",
        rateField: "assetRateEur",
        rateLabel: "\u20ac/asset",
        types: [
            { key: "image.gen",        label: "Image generation" },
            { key: "image.prompt_opt", label: "Image prompt opt." },
            { key: "image.suggest",    label: "Image suggestion" },
        ],
    },
    {
        label: "Video",
        note: "Per-asset billing.",
        rateField: "assetRateEur",
        rateLabel: "\u20ac/asset",
        types: [{ key: "video.gen", label: "Video generation" }],
    },
    {
        label: "Compute",
        note: "Internal tasks \u2014 no provider cost. Use fixedFeeEur for a flat charge per execution.",
        rateField: null,
        rateLabel: null,
        types: [
            { key: "compute.task",    label: "Compute task" },
            { key: "compute.gpu",     label: "GPU compute" },
            { key: "compute.lambda",  label: "Lambda" },
            { key: "compute.storage", label: "Storage" },
        ],
    },
    {
        label: "Platform Fees",
        note: "Fixed platform charges. Set fixedFeeEur to the amount billed per transaction.",
        rateField: null,
        rateLabel: null,
        types: [
            { key: "platform.export", label: "Export" },
            { key: "platform.domain", label: "Domain" },
            { key: "platform.event",  label: "Event" },
            { key: "platform.fixed",  label: "Fixed" },
        ],
    },
];

/** Drops undefined fields and empty policies before a save (same rule as the classic page). */
export function cleanPerType(perType: Record<string, Partial<ResourceTypeCostPolicyDto>>): Record<string, Partial<ResourceTypeCostPolicyDto>> {
    const clean: Record<string, Partial<ResourceTypeCostPolicyDto>> = {};
    for (const [typeKey, policy] of Object.entries(perType)) {
        const kept: Partial<ResourceTypeCostPolicyDto> = {};
        for (const [k, v] of Object.entries(policy)) {
            if (v !== undefined) (kept as Record<string, unknown>)[k] = v;
        }
        if (Object.keys(kept).length > 0) clean[typeKey] = kept;
    }
    return clean;
}
