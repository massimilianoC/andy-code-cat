import { afterEach, describe, expect, it, vi } from "vitest";
import type { LlmProviderCatalog } from "../../../domain/entities/LlmCatalog";

// config.ts validates process.env on import: set the minimum before any module loads.
vi.hoisted(() => {
    process.env.MONGODB_URI ??= "mongodb://localhost:27017/test";
    process.env.JWT_ACCESS_SECRET ??= "test-access-secret-min-32-chars-!!xyz";
    process.env.JWT_REFRESH_SECRET ??= "test-refresh-secret-min-32-chars-!!xyz";
});

import { testLedger } from "../../../testing/providerGatewaySetup";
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

        expect(testLedger.rows).toHaveLength(1);
        const row = testLedger.rows[0]!;
        expect(row.input).toMatchObject({
            userId: "u1",
            projectId: "p1",
            resourceType: "image.suggest",
            units: { promptTokens: 100, completionTokens: 20, totalTokens: 120 },
            sourceRef: { promptExecutionLogId: "log-7" },
        });
        expect(row.providerCostUsd).toBe(0.0004);
        expect(row.costBasis).toBe("provider");
        // Journalled before dispatch, completed after, never a post-call `create`.
        expect(j.order).toEqual(["createPending", "fetch", "complete"]);
        expect(j.complete).toHaveBeenCalledWith("log-7", expect.objectContaining({
            status: "succeeded",
            costEstimate: expect.objectContaining({ amount: testLedger.rows[0]!.totalEur }),
        }));
        // The figure the caller gets is the ledger's.
        expect(result.costEstimate?.amount).toBe(testLedger.rows[0]!.totalEur);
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

        expect(testLedger.rows).toHaveLength(1);
        expect(testLedger.rows[0]!.input).toMatchObject({
            resourceType: "image.prompt_opt",
            sourceRef: { promptExecutionLogId: "log-7" },
        });
        expect(testLedger.rows[0]!.providerCostUsd).toBe(0.0002);
        expect(j.order).toEqual(["createPending", "fetch", "complete"]);
        expect(j.create).not.toHaveBeenCalled();
    });
});
