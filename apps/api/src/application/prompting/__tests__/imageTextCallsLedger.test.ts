import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LlmProviderCatalog } from "../../../domain/entities/LlmCatalog";

// config.ts validates process.env on import: set the minimum before any module loads.
vi.hoisted(() => {
    process.env.MONGODB_URI ??= "mongodb://localhost:27017/test";
    process.env.JWT_ACCESS_SECRET ??= "test-access-secret-min-32-chars-!!xyz";
    process.env.JWT_REFRESH_SECRET ??= "test-refresh-secret-min-32-chars-!!xyz";
});

const recorded = vi.hoisted(() => [] as Array<Record<string, unknown>>);
vi.mock("../../cost/CostTransactionService", () => ({
    CostTransactionService: {
        instance: {
            record: vi.fn((input: Record<string, unknown>) => {
                recorded.push(input);
                return { input, costBasis: "provider", totalEur: 0.0123, providerCostUsd: input.providerCostUsd };
            }),
        },
    },
    costEstimateOf: vi.fn((priced: { totalEur: number }) => ({ currency: "EUR", amount: priced.totalEur, source: "provider" })),
}));

import { SuggestProjectImageIdea } from "../SuggestProjectImageIdea";
import { OptimizeImagePrompt } from "../OptimizeImagePrompt";

/**
 * The text-model calls of the image flows (prompt optimisation, direction suggestion) are on the
 * ledger like every other call (COST_TRANSACTION_LEDGER_SPEC.md §0): one row each, at the provider's
 * own figure, linked to a journal row that was opened before the call was dispatched. The suggestion
 * used to write no ledger row at all, and both used to journal only after the call came back.
 */

const catalog: LlmProviderCatalog[] = [{
    provider: "openrouter",
    baseUrl: "https://llm.test/v1",
    apiType: "openai-compatible",
    authType: "none",
    isActive: true,
    models: [{ id: "vendor/dialogue", provider: "openrouter", role: "dialogue", capabilities: ["chat"], isDefault: true, isFallback: false, isActive: true }],
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
} as LlmProviderCatalog];

const packet = {
    projectName: "Demo",
    projectType: "landing",
    targetMode: "foreground" as const,
    sectionRole: "hero",
    paletteHints: [],
    styleHints: [],
    brandContextHints: [],
    compositionHints: [],
    assetHints: [],
    selectedAssetIds: [],
    contextSummary: "",
};

function journal() {
    const order: string[] = [];
    return {
        order,
        create: vi.fn(async () => { order.push("create"); return {}; }),
        createPending: vi.fn(async () => { order.push("createPending"); return { id: "log-7" }; }),
        complete: vi.fn(async () => { order.push("complete"); return {}; }),
    };
}

beforeEach(() => {
    recorded.length = 0;
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("image-flow text calls on the ledger", () => {
    it("the direction suggestion writes one image.suggest row at the provider's cost, linked to its journal row", async () => {
        const j = journal();
        vi.stubGlobal("fetch", vi.fn(async () => {
            j.order.push("fetch");
            return new Response(JSON.stringify({
                choices: [{ message: { content: JSON.stringify({ suggestion: "Un forno al mattino", prompt: "warm bakery at dawn" }) } }],
                usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120, cost: 0.0004 },
            }), { status: 200 });
        }));
        const useCase = new SuggestProjectImageIdea(
            { get: vi.fn(async () => null) } as never,
            j as never,
            { execute: vi.fn(async () => ({ providers: catalog })) } as never,
        );

        const result = await useCase.execute({
            projectId: "p1", userId: "u1", productKey: "default", packet, usedMoodboard: true, usedUserProfile: false,
        });

        expect(recorded).toHaveLength(1);
        expect(recorded[0]).toMatchObject({
            userId: "u1",
            projectId: "p1",
            resourceType: "image.suggest",
            providerCostUsd: 0.0004,
            providerCostSource: "provider",
            units: { promptTokens: 100, completionTokens: 20, totalTokens: 120 },
            sourceRef: { promptExecutionLogId: "log-7" },
        });
        // Journalled before dispatch, completed after, never a post-call `create`.
        expect(j.order).toEqual(["createPending", "fetch", "complete"]);
        expect(j.complete).toHaveBeenCalledWith("log-7", expect.objectContaining({
            status: "succeeded",
            costEstimate: expect.objectContaining({ amount: 0.0123 }),
        }));
        // The figure the caller gets is the ledger's.
        expect(result.costEstimate?.amount).toBe(0.0123);
    });

    it("the image-prompt optimisation journals before dispatch and records its row at the provider's cost", async () => {
        const j = journal();
        vi.stubGlobal("fetch", vi.fn(async () => {
            j.order.push("fetch");
            return new Response(JSON.stringify({
                choices: [{ message: { content: "a refined prompt" } }],
                usage: { prompt_tokens: 50, completion_tokens: 10, total_tokens: 60, cost: 0.0002 },
            }), { status: 200 });
        }));
        const useCase = new OptimizeImagePrompt(
            { get: vi.fn(async () => null) } as never,
            j as never,
            { execute: vi.fn(async () => ({ providers: catalog })) } as never,
        );

        await useCase.execute({
            projectId: "p1", userId: "u1", productKey: "default", rawPrompt: "a cat", packet, usedMoodboard: false, usedUserProfile: false,
        });

        expect(recorded).toHaveLength(1);
        expect(recorded[0]).toMatchObject({
            resourceType: "image.prompt_opt",
            providerCostUsd: 0.0002,
            sourceRef: { promptExecutionLogId: "log-7" },
        });
        expect(j.order).toEqual(["createPending", "fetch", "complete"]);
        expect(j.create).not.toHaveBeenCalled();
    });
});
