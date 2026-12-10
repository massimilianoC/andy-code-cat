import { afterEach, describe, expect, it, vi } from "vitest";
import type { LlmProviderCatalog } from "../../../domain/entities/LlmCatalog";

vi.hoisted(() => {
    process.env.MONGODB_URI ??= "mongodb://localhost:27017/test";
    process.env.JWT_ACCESS_SECRET ??= "test-access-secret-min-32-chars-!!xyz";
    process.env.JWT_REFRESH_SECRET ??= "test-refresh-secret-min-32-chars-!!xyz";
});

import { configureProviderGateway } from "../../billing/ProviderGateway";
import { SpendRefusedError } from "../../billing/SpendGate";
import { unlimitedSpend } from "../../../testing/providerGatewaySetup";
import { SuggestProjectImageIdea } from "../SuggestProjectImageIdea";
import { OptimizeImagePrompt } from "../OptimizeImagePrompt";

/**
 * A spend refusal is the prepaid user's answer (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9.6): the
 * image flows' text calls used to turn any failure into a fallback (the raw prompt, a canned
 * suggestion), which hid why nothing happened. They now let the refusal through, after journalling.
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
    projectName: "Demo", projectType: "landing", targetMode: "foreground" as const, sectionRole: "hero",
    paletteHints: [], styleHints: [], brandContextHints: [], compositionHints: [], assetHints: [], selectedAssetIds: [], contextSummary: "",
};

const journal = () => ({
    create: vi.fn(async () => ({})),
    createPending: vi.fn(async () => ({ id: "log-1" })),
    complete: vi.fn(async () => ({})),
});

function refuseWith(reason: "rejected_balance" | "rejected_blocked") {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    configureProviderGateway({ spend: { admit: async () => ({ admitted: false, reason }), isPrepaidNow: async () => false } });
    return fetchSpy;
}

afterEach(() => {
    vi.unstubAllGlobals();
    configureProviderGateway({ spend: unlimitedSpend });
});

describe("image-flow text calls let a spend refusal through", () => {
    it("the image-prompt optimisation throws CREDIT_EXHAUSTED instead of returning the raw prompt", async () => {
        const fetchSpy = refuseWith("rejected_balance");
        const j = journal();
        const useCase = new OptimizeImagePrompt({ get: vi.fn(async () => null) } as never, j as never, { execute: vi.fn(async () => ({ providers: catalog })) } as never);
        const error = await useCase.execute({ projectId: "p1", userId: "u1", productKey: "default", rawPrompt: "a cat", packet, usedMoodboard: false, usedUserProfile: false })
            .catch((caught: unknown) => caught);
        expect(error).toBeInstanceOf(SpendRefusedError);
        expect(error).toMatchObject({ code: "CREDIT_EXHAUSTED", statusCode: 402 });
        expect(fetchSpy).not.toHaveBeenCalled();
        expect(j.complete).toHaveBeenCalledWith("log-1", expect.objectContaining({ status: "failed" }));
    });

    it("the direction suggestion throws SPEND_BLOCKED instead of a canned suggestion", async () => {
        const fetchSpy = refuseWith("rejected_blocked");
        const useCase = new SuggestProjectImageIdea({ get: vi.fn(async () => null) } as never, journal() as never, { execute: vi.fn(async () => ({ providers: catalog })) } as never);
        await expect(useCase.execute({ projectId: "p1", userId: "u1", productKey: "default", packet, usedMoodboard: true, usedUserProfile: false }))
            .rejects.toMatchObject({ code: "SPEND_BLOCKED", statusCode: 403 });
        expect(fetchSpy).not.toHaveBeenCalled();
    });
});
