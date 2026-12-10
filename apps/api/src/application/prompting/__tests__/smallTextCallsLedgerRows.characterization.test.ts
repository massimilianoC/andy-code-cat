import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LlmProviderCatalog } from "../../../domain/entities/LlmCatalog";

// config.ts validates process.env on import: set the minimum before any module loads.
vi.hoisted(() => {
    process.env.MONGODB_URI ??= "mongodb://localhost:27017/test";
    process.env.JWT_ACCESS_SECRET ??= "test-access-secret-min-32-chars-!!xyz";
    process.env.JWT_REFRESH_SECRET ??= "test-refresh-secret-min-32-chars-!!xyz";
});

/**
 * The cost-ledger row of the small text calls (image-prompt optimisation, image-direction
 * suggestion, template drafting), pinned so the move of the three calls onto the provider gateway
 * (C0 M4) can be proven to keep it. Rows are read from whichever writer the code under test uses:
 * the cost service's `record` (hand-written record) or the gateway's test ledger.
 */
import { CostTransactionService } from "../../cost/CostTransactionService";
import { testLedger } from "../../../testing/providerGatewaySetup";
import { OptimizeImagePrompt } from "../OptimizeImagePrompt";
import { SuggestProjectImageIdea } from "../SuggestProjectImageIdea";
import { DraftProjectTemplate } from "../../use-cases/DraftProjectTemplate";

const catalogOf = (provider: "siliconflow" | "openrouter"): LlmProviderCatalog[] => [{
    provider,
    baseUrl: "https://llm.test/v1",
    apiType: "openai-compatible",
    authType: "none",
    isActive: true,
    models: [{ id: "vendor/model-x", provider, role: "dialogue", capabilities: ["chat"], isDefault: true, isFallback: false, isActive: true }],
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
} as LlmProviderCatalog];

const packet = {
    projectName: "Demo", projectType: "landing", targetMode: "foreground" as const, sectionRole: "hero",
    paletteHints: [], styleHints: [], brandContextHints: [], compositionHints: [], assetHints: [],
    selectedAssetIds: [], contextSummary: "",
};

function journal() {
    return {
        create: vi.fn(async () => ({})),
        createPending: vi.fn(async () => ({ id: "log-7" })),
        complete: vi.fn(async () => ({})),
    };
}

type Kind = "optimize" | "suggest" | "draft";
type Provider = "siliconflow" | "openrouter";

const CONTENT: Record<Kind, string> = {
    optimize: "a refined prompt of a bakery at dawn, warm light, wide shot",
    suggest: JSON.stringify({ suggestion: "Un forno al mattino", prompt: "warm bakery at dawn" }),
    draft: JSON.stringify({ label: "Bakery", hint: "A bakery site", tags: ["food"], briefTemplate: "Describe the bakery" }),
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let handRows: Array<any> = [];

function rows() {
    return [...handRows, ...testLedger.rows].map((priced) => ({
        userId: priced.input.userId,
        projectId: priced.input.projectId,
        resourceType: priced.input.resourceType,
        resourceSubtype: priced.input.resourceSubtype,
        units: priced.input.units,
        providerCostUsd: priced.providerCostUsd,
        costBasis: priced.costBasis,
        sourceRef: priced.input.sourceRef,
        meta: {
            taskKey: priced.input.meta?.taskKey,
            provider: priced.input.meta?.provider,
            model: priced.input.meta?.model,
            category: priced.input.meta?.category,
        },
        totalEur: priced.totalEur,
    }));
}

const reply = (kind: Kind, usage: Record<string, unknown> | undefined, status = 200) => new Response(JSON.stringify({
    choices: [{ message: { content: CONTENT[kind] }, finish_reason: "stop" }], ...(usage ? { usage } : {}),
}), { status });

async function runCall(kind: Kind, provider: Provider) {
    const providers = catalogOf(provider);
    const getLlmCatalog = { execute: vi.fn(async () => ({ providers })) };
    const config = { get: vi.fn(async () => null) };
    if (kind === "optimize") {
        return await new OptimizeImagePrompt(config as never, journal() as never, getLlmCatalog as never).execute({
            projectId: "p1", userId: "u1", productKey: "default", rawPrompt: "a cat", packet, usedMoodboard: false, usedUserProfile: false,
        });
    }
    if (kind === "suggest") {
        return await new SuggestProjectImageIdea(config as never, journal() as never, getLlmCatalog as never).execute({
            projectId: "p1", userId: "u1", productKey: "default", packet, usedMoodboard: true, usedUserProfile: false,
        });
    }
    return await new DraftProjectTemplate(
        config as never, journal() as never, { incrementTokensConsumed: vi.fn(async () => undefined) } as never, getLlmCatalog as never,
    ).execute({ userId: "u1", instructions: "A bakery template", category: "food" });
}

describe.each(["optimize", "suggest", "draft"] as const)("%s: ledger row (characterization)", (kind) => {
    beforeEach(() => {
        handRows = [];
        const original = CostTransactionService.instance.record.bind(CostTransactionService.instance);
        vi.spyOn(CostTransactionService.instance, "record").mockImplementation((input) => {
            const priced = original(input);
            handRows.push(priced);
            return priced;
        });
    });
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it("SiliconFlow: the usage and the price table", async () => {
        vi.stubGlobal("fetch", vi.fn(async () => reply(kind, { prompt_tokens: 1000, completion_tokens: 200, total_tokens: 1200 })));
        const result = await runCall(kind, "siliconflow");
        expect(rows()).toMatchSnapshot();
        expect((result as { costEstimate?: { amount: number } }).costEstimate?.amount).toBe(rows()[0]!.totalEur);
    });

    it("OpenRouter: the provider's own cost", async () => {
        vi.stubGlobal("fetch", vi.fn(async () => reply(kind, { prompt_tokens: 1000, completion_tokens: 200, total_tokens: 1200, cost: 0.0042 })));
        await runCall(kind, "openrouter");
        expect(rows()).toMatchSnapshot();
    });

    it("no usage reported: tokens estimated from the text", async () => {
        vi.stubGlobal("fetch", vi.fn(async () => reply(kind, undefined)));
        const result = await runCall(kind, "siliconflow");
        expect(rows()).toMatchSnapshot();
        expect((result as { usage?: { totalTokens: number } }).usage?.totalTokens).toBe(rows()[0]!.units.totalTokens);
    });
});

describe.each(["optimize", "suggest", "draft"] as const)("%s: ledger row on failure (gateway)", (kind) => {
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    const attempts = () => testLedger.rows.map((row) => ({
        outcome: row.input.outcome,
        basis: row.costBasis,
        totalEur: row.totalEur,
        status: row.input.meta?.httpStatus,
        errorKind: row.input.meta?.errorKind,
        projectId: row.input.projectId,
    }));
    const projectId = kind === "draft" ? "admin-template-registry" : "p1";

    it("non-2xx: one failed/none row at EUR 0, and the caller sees what it saw before", async () => {
        vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 503 })));
        if (kind === "draft") {
            await expect(runCall(kind, "siliconflow")).rejects.toThrow("Template drafting provider error 503");
        } else {
            expect(await runCall(kind, "siliconflow")).toMatchObject({ skipped: true });
        }
        expect(attempts()).toEqual([{ outcome: "failed", basis: "none", totalEur: 0, status: 503, errorKind: "http", projectId }]);
    });

    it("network error: one failed/none row, and the caller sees what it saw before", async () => {
        const boom = new TypeError("fetch failed");
        vi.stubGlobal("fetch", vi.fn(async () => { throw boom; }));
        if (kind === "draft") {
            await expect(runCall(kind, "siliconflow")).rejects.toBe(boom);
        } else {
            expect(await runCall(kind, "siliconflow")).toMatchObject({ skipped: true });
        }
        expect(attempts()).toEqual([{ outcome: "failed", basis: "none", totalEur: 0, status: undefined, errorKind: "network", projectId }]);
    });
});
