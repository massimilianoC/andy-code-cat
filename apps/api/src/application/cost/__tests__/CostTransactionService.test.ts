import { describe, expect, it, vi } from "vitest";

vi.mock("../../../config", () => ({
    env: {
        COST_POLICY_TEXT_EUR_PER_1K_TOKENS: 0.005,
        COST_POLICY_IMAGE_EUR_PER_ASSET: 0.1,
        COST_POLICY_VIDEO_EUR_PER_ASSET: 0.2,
        COST_POLICY_USD_TO_EUR_RATE: 0.92,
        COST_POLICY_PROVIDER_MARKUP_FACTOR: 1.1,
    },
}));

import { CostTransactionService, costEstimateOf, priceCost } from "../CostTransactionService";
import { runWithCostAttribution } from "../costAttribution";
import { ResourceType } from "../../../domain/entities/CostTransaction";

const LIVE_RATES = {
    usdToEurRate: 0.9,
    platformMarkupPct: 0.1,
    infraCostPct: 0.05,
    textEurPer1kTokens: 0.005,
    imageEurPerAsset: 0.1,
    videoEurPerAsset: 0.2,
    computeEurPerMs: 0.000001,
    storageEurPerGbMonth: 0.023,
};

function createService(dbRates: Record<string, unknown> | null = null) {
    const created: Array<Record<string, unknown>> = [];
    let release: (() => void) | null = null;
    const repo = {
        hold: false,
        create: vi.fn(async (input: Record<string, unknown>) => {
            if (repo.hold) await new Promise<void>((resolve) => { release = resolve; });
            created.push(input);
            return { id: `tx-${created.length}`, createdAt: new Date(), ...input };
        }),
    };
    // The active rate card; the fixture's rates as version 7 (none: the environment defaults, version 0).
    const rateCards = {
        active: vi.fn(async () => (dbRates ? { ...dbRates, version: 7 } : null)),
        ensureSeeded: vi.fn(async () => undefined),
        saveNext: vi.fn(),
    };

    return {
        service: new CostTransactionService(repo as any, rateCards as any),
        repo,
        created,
        release: () => release?.(),
    };
}

function expectConsistentBreakdown(tx: Record<string, unknown>) {
    const providerCostEur = Number(tx.providerCostEur);
    const infraCostEur = Number(tx.infraCostEur);
    const platformMarkupEur = Number(tx.platformMarkupEur);
    const totalEur = Number(tx.totalEur);
    expect(Number((providerCostEur + infraCostEur + platformMarkupEur).toFixed(6))).toBe(totalEur);
}

describe("CostTransactionService", () => {
    it("prices a provider-reported cost with the one rate table (spec §5.2) and marks its basis", async () => {
        const { service, repo } = createService(LIVE_RATES);

        const result = await service.recordAsync({
            userId: "user-1",
            projectId: "project-1",
            resourceType: ResourceType.LLM_CHAT,
            providerCostUsd: 10,
        });

        expect(repo.create).toHaveBeenCalledOnce();
        expect(result.providerCostEur).toBe(9);
        expect(result.infraCostEur).toBe(0.45);
        expect(result.platformMarkupEur).toBe(0.945);
        expect(result.totalEur).toBe(10.395);
        expect(result.costBasis).toBe("provider");
        expectConsistentBreakdown(result as unknown as Record<string, unknown>);
    });

    it("records a price-table figure with its own basis", async () => {
        const { service } = createService(LIVE_RATES);

        const result = await service.recordAsync({
            userId: "user-1",
            projectId: "project-1",
            resourceType: ResourceType.LLM_CHAT,
            providerCostUsd: 1,
            providerCostSource: "price-table",
        });

        expect(result.costBasis).toBe("price-table");
        expect(result.providerCostEur).toBe(0.9);
    });

    it("falls back to the flat rate only when no provider cost exists, and marks the row an estimate", async () => {
        const { service } = createService(LIVE_RATES);

        const result = await service.recordAsync({
            userId: "user-1",
            projectId: "project-1",
            resourceType: ResourceType.LLM_PROMPT_OPT,
            units: { promptTokens: 600, completionTokens: 400, totalTokens: 1000 },
        });

        // 1 000 tokens × 0.005 €/1k = 0.005 base
        expect(result.providerCostEur).toBe(0.005);
        expect(result.providerCostUsd).toBe(0);
        expect(result.costBasis).toBe("estimate");
        expectConsistentBreakdown(result as unknown as Record<string, unknown>);
    });

    it("records an explicit provider cost of zero as zero, not as a flat-rate estimate", async () => {
        const { service } = createService(LIVE_RATES);

        const result = await service.recordAsync({
            userId: "user-1",
            projectId: "project-1",
            resourceType: ResourceType.LLM_CHAT,
            providerCostUsd: 0,
            units: { totalTokens: 50_000 },
        });

        expect(result.totalEur).toBe(0);
        expect(result.costBasis).toBe("provider");
    });

    it("applies fixed fees and per-type overrides consistently", async () => {
        const { service } = createService({
            ...LIVE_RATES,
            usdToEurRate: 0.92,
            perType: {
                [ResourceType.IMAGE_GEN]: {
                    markupPct: 0.2,
                    infraPct: 0.1,
                    fixedFeeEur: 0.3,
                    assetRateEur: 0.5,
                },
            },
        });

        const result = await service.recordAsync({
            userId: "user-1",
            projectId: "project-1",
            resourceType: ResourceType.IMAGE_GEN,
            units: { imageCount: 2 },
        });

        expect(result.providerCostEur).toBe(1);
        expect(result.infraCostEur).toBe(0.1);
        expect(result.platformMarkupEur).toBe(0.52);
        expect(result.totalEur).toBe(1.62);
        expectConsistentBreakdown(result as unknown as Record<string, unknown>);
        expect(result.ratesSnapshot.fixedFeeEur).toBe(0.3);
    });

    it("defaults the actor to the paying user and keeps an explicit actor and kiosk", async () => {
        const { service } = createService(LIVE_RATES);

        const own = await service.recordAsync({
            userId: "owner-1", projectId: "p", resourceType: ResourceType.LLM_CHAT, providerCostUsd: 1,
        });
        const kiosk = await service.recordAsync({
            userId: "owner-1", actorUserId: "editor-7", kioskId: "kiosk-3",
            projectId: "p", resourceType: ResourceType.LLM_CHAT, providerCostUsd: 1,
        });

        expect(own.actorUserId).toBe("owner-1");
        expect(own.kioskId).toBeUndefined();
        expect(kiosk.userId).toBe("owner-1");
        expect(kiosk.actorUserId).toBe("editor-7");
        expect(kiosk.kioskId).toBe("kiosk-3");
    });

    it("returns from price() the very figure the row stores, and the journal shape agrees", async () => {
        const { service, created } = createService(LIVE_RATES);
        await service.warmRates();

        const priced = service.price({
            userId: "user-1",
            projectId: "project-1",
            resourceType: ResourceType.LLM_CHAT,
            providerCostUsd: 0.02,
            units: { totalTokens: 1200 },
        });
        await service.recordAsync(priced);
        await service.flush();

        expect(created).toHaveLength(1);
        expect(created[0]!.totalEur).toBe(priced.totalEur);
        const estimate = costEstimateOf(priced);
        expect(estimate.amount).toBe(priced.totalEur);
        expect(estimate.source).toBe("provider");
        expect(estimate.providerCostUsd).toBe(0.02);
    });

    it("flush() waits for writes still in flight, including awaited ones", async () => {
        const { service, repo, created, release } = createService(LIVE_RATES);
        await service.warmRates();
        repo.hold = true;

        void service.recordAsync(service.price({ userId: "u", projectId: "p", resourceType: ResourceType.LLM_CHAT, providerCostUsd: 1 }));
        let flushed = false;
        const flushing = service.flush().then(() => { flushed = true; });
        await new Promise((resolve) => setTimeout(resolve, 5));
        expect(flushed).toBe(false);

        release();
        await flushing;
        expect(flushed).toBe(true);
        expect(created).toHaveLength(1);
    });

    it("prices with the bootstrap defaults when no platform rates are configured", () => {
        const priced = priceCost({
            userId: "u",
            projectId: "p",
            resourceType: ResourceType.LLM_CHAT,
            providerCostUsd: 1,
        }, null);

        // 1 USD × 0.92 = 0.92; infra 5% = 0.046; markup 10% of 0.966 = 0.0966
        expect(priced.providerCostEur).toBe(0.92);
        expect(priced.infraCostEur).toBe(0.046);
        expect(priced.platformMarkupEur).toBe(0.0966);
        expect(priced.totalEur).toBe(1.0626);
    });

    it("setActiveRateCard() makes a rate change apply to the next call at once", () => {
        const { service } = createService(null);
        service.setActiveRateCard({ ...LIVE_RATES, usdToEurRate: 0.5, platformMarkupPct: 0, infraCostPct: 0, version: 3 } as any);

        const priced = service.price({ userId: "u", projectId: "p", resourceType: ResourceType.LLM_CHAT, providerCostUsd: 2 });
        expect(priced.totalEur).toBe(1);
    });

    describe("attempt rows (C0)", () => {
        const call = { userId: "u", projectId: "p", resourceType: ResourceType.LLM_CHAT } as const;

        it.each(["none", "unknown"] as const)("a forced %s basis prices every amount at 0, whatever cost and units say", (basis) => {
            const priced = priceCost({ ...call, providerCostUsd: 3, units: { totalTokens: 40_000, imageCount: 2 }, forcedBasis: basis }, {
                ...LIVE_RATES, perType: { [ResourceType.LLM_CHAT]: { fixedFeeEur: 0.3 } },
            } as any);

            expect(priced.costBasis).toBe(basis);
            expect(priced).toMatchObject({ providerCostUsd: 0, providerCostEur: 0, infraCostEur: 0, platformMarkupEur: 0, totalEur: 0 });
            expect(priced.ratesSnapshot.fixedFeeEur).toBe(0.3); // the rates stay on the row for audit
            expect(costEstimateOf(priced).amount).toBe(0);
        });

        it("without a forced basis prices exactly as before", () => {
            const before = priceCost({ ...call, providerCostUsd: 1 }, null);
            const after = priceCost({ ...call, providerCostUsd: 1, attemptId: "a-1", outcome: "succeeded" }, null);
            expect({ ...after, input: undefined }).toEqual({ ...before, input: undefined });
        });

        it("writes the attempt fields and passes the gateway's meta through untouched", async () => {
            const { service, created } = createService(LIVE_RATES);
            const meta = { provider: "openrouter", model: "m", retryOf: "a-0", httpStatus: 502, errorKind: "http", reasoningTokens: 120 };

            await service.recordAttempt(service.price({
                ...call, providerCostUsd: 0, forcedBasis: "none", attemptId: "a-1", outcome: "failed",
                actionId: "act-9", providerRequestId: "gen-123", meta,
            }));

            expect(created[0]).toMatchObject({
                attemptId: "a-1", outcome: "failed", actionId: "act-9", providerRequestId: "gen-123",
                costBasis: "none", totalEur: 0, meta,
            });
        });

        it("stamps the action of the attribution in progress, else the attempt itself", async () => {
            const { service, created } = createService(LIVE_RATES);

            // `actionId` on the attribution comes with another slice: read without depending on it.
            await runWithCostAttribution({ kioskId: "k-1", actionId: "run-42" } as any, () =>
                service.recordAttempt(service.price({ ...call, providerCostUsd: 1, attemptId: "a-1" })));
            await service.recordAttempt(service.price({ ...call, providerCostUsd: 1, attemptId: "a-2" }));
            await service.recordAsync({ ...call, providerCostUsd: 1, actionId: "explicit" });
            await service.recordAsync({ ...call, providerCostUsd: 1 });

            expect(created.map((row) => row.actionId)).toEqual(["run-42", "a-2", "explicit", undefined]);
            expect(created[3]).not.toHaveProperty("attemptId");
            expect(created[3]).not.toHaveProperty("outcome");
        });

        it("recordAttempt is awaited, needs an attempt id and surfaces a failed write", async () => {
            const { service, repo } = createService(LIVE_RATES);
            await expect(service.recordAttempt(service.price({ ...call, providerCostUsd: 1 }))).rejects.toThrow(/attemptId/);
            expect(repo.create).not.toHaveBeenCalled();

            repo.create.mockRejectedValueOnce(new Error("mongo down"));
            await expect(service.recordAttempt(service.price({ ...call, providerCostUsd: 1, attemptId: "a-1" }))).rejects.toThrow("mongo down");
            await service.flush(); // a failed write does not leave flush() hanging
        });

        it("an attempt keeps the time it happened (a replayed row is not dated at the replay)", async () => {
            const { service, created } = createService(LIVE_RATES);
            const occurredAt = new Date("2026-12-10T08:00:00Z");
            await service.recordAttempt(service.price({ ...call, providerCostUsd: 1, attemptId: "a-1", occurredAt }));
            await service.recordAsync({ ...call, providerCostUsd: 1 });
            expect(created[0]).toMatchObject({ createdAt: occurredAt });
            expect(created[1]).not.toHaveProperty("createdAt");
        });

        it("recordAttempt twice for one attempt returns the one stored row", async () => {
            const rows = new Map<string, Record<string, unknown>>();
            const repo = {
                create: vi.fn(async (input: Record<string, unknown>) => {
                    const id = String(input.attemptId);
                    if (!rows.has(id)) rows.set(id, { id, createdAt: new Date(), ...input });
                    return rows.get(id)!;
                }),
            };
            const service = new CostTransactionService(repo as any, { active: async () => null, ensureSeeded: async () => undefined } as any);
            const priced = service.price({ ...call, providerCostUsd: 1, attemptId: "a-1" });

            const first = await service.recordAttempt(priced);
            const second = await service.recordAttempt(priced);
            expect(second.transaction).toBe(first.transaction);
            // Only the write that created the row says so: the prepaid cache is debited once (C2).
            expect(first.created).toBe(true);
            expect(second.created).toBe(false);
            expect(rows.size).toBe(1);
        });
    });

    describe("rate-card seed retried on refresh (§9.2)", () => {
        const call = { userId: "u", projectId: "p", resourceType: ResourceType.LLM_CHAT } as const;

        it("a seed that failed at boot is retried when the rates are refreshed, and the seeded version prices", async () => {
            let seeded = false;
            const rateCards = {
                active: vi.fn(async () => (seeded ? { ...LIVE_RATES, version: 1 } : null)),
                ensureSeeded: vi.fn(async () => {
                    if (rateCards.ensureSeeded.mock.calls.length === 1) throw new Error("mongo down at boot");
                    seeded = true;
                }),
                saveNext: vi.fn(),
            };
            const created: Array<Record<string, unknown>> = [];
            const repo = { create: vi.fn(async (input: Record<string, unknown>) => { created.push(input); return { id: "tx", createdAt: new Date(), ...input }; }) };
            const service = new CostTransactionService(repo as any, rateCards as any);

            await service.warmRates();
            expect(service.activeRateCard()).toBeNull();
            // The failed refresh did not advance the cache: the next pricing refreshes and seeds.
            await service.recordAsync({ ...call, providerCostUsd: 1 });
            expect(rateCards.ensureSeeded).toHaveBeenCalledTimes(2);
            expect(service.activeRateCard()?.version).toBe(1);
            expect(created[0]).toMatchObject({ rateCardVersion: 1 });
        });

        it("does not seed when a version is active", async () => {
            const { service } = createService(LIVE_RATES);
            await service.warmRates();
            expect((service.rateCards as unknown as { ensureSeeded: ReturnType<typeof vi.fn> }).ensureSeeded).not.toHaveBeenCalled();
        });
    });

    describe("credits and rate-card version on the row (C1, ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9.1–9.3)", () => {
        const call = { userId: "u", projectId: "p", resourceType: ResourceType.LLM_CHAT } as const;

        it("prices micro-credits from the unrounded price: a sub-micro-USD call still costs micro-credits", () => {
            // An embedding: ~1.9e-7 USD. The ledger's micro-euro total rounds it to 0; the credits do not.
            const priced = priceCost({ ...call, resourceType: ResourceType.LLM_EMBEDDING, providerCostUsd: 1.9e-7 }, { ...LIVE_RATES, version: 2 });
            expect(priced.totalEur).toBe(0);
            expect(priced.creditsMicro).toBeGreaterThan(0);
            // 1.9e-7 × 0.9 = 1.71e-7 €; +5 % infra, +10 % markup = 1.97505e-7 € = 19.75 micro-credits.
            expect(priced.creditsMicro).toBe(20);
        });

        it("agrees with the micro-euro total once amounts are above a micro-euro", () => {
            const priced = priceCost({ ...call, providerCostUsd: 1 }, LIVE_RATES);
            expect(priced.totalEur).toBe(1.0395);
            expect(priced.creditsMicro).toBe(103_950_000);
        });

        it("records the version that priced the row; 0 when the environment defaults did", () => {
            expect(priceCost({ ...call, providerCostUsd: 1 }, { ...LIVE_RATES, version: 5 }).rateCardVersion).toBe(5);
            expect(priceCost({ ...call, providerCostUsd: 1 }, null).rateCardVersion).toBe(0);
            expect(priceCost({ ...call, providerCostUsd: 1, forcedBasis: "none" }, null).creditsMicro).toBe(0);
        });

        it("writes rateCardVersion, creditsMicro and charge on the row", async () => {
            const { service, created } = createService(LIVE_RATES);
            await service.warmRates();
            await service.recordAttempt(service.price({ ...call, providerCostUsd: 1, attemptId: "a-1", charge: true }));
            await service.recordAttempt(service.price({ ...call, providerCostUsd: 1, attemptId: "a-2" }));
            expect(created[0]).toMatchObject({ rateCardVersion: 7, creditsMicro: 103_950_000, charge: true });
            expect(created[1]).toMatchObject({ charge: false });
        });

        it("a row spooled before C1 (no creditsMicro, no version) is written with credits from its total", async () => {
            const { service, created } = createService(LIVE_RATES);
            const priced = service.price({ ...call, providerCostUsd: 1, attemptId: "old-1" });
            const legacy = { ...priced, creditsMicro: undefined, rateCardVersion: undefined };
            await service.recordAttempt(legacy);
            expect(created[0]).toMatchObject({ creditsMicro: Math.round(priced.totalEur * 1e8), charge: false });
            expect(created[0]).not.toHaveProperty("rateCardVersion");
        });
    });
});

describe("unitRates: the rates a cost display shows come from the active rate card (B5 audit B5)", () => {
    it("reads the active card, with the resource type's override, not the environment", async () => {
        const { service } = createService({
            ...LIVE_RATES,
            textEurPer1kTokens: 0.009,
            imageEurPerAsset: 0.3,
            perType: { [ResourceType.LLM_BACKGROUND]: { tokenRateEurPer1k: 0.002 } },
        });
        await service.warmRates();
        expect(service.unitRates(ResourceType.LLM_BACKGROUND)).toEqual({ textEurPer1kTokens: 0.002, imageEurPerAsset: 0.3, videoEurPerAsset: 0.2 });
        expect(service.unitRates(ResourceType.LLM_CHAT)).toEqual({ textEurPer1kTokens: 0.009, imageEurPerAsset: 0.3, videoEurPerAsset: 0.2 });
    });

    it("are the rates a flat-rate call of that type is priced with", async () => {
        const { service } = createService({ ...LIVE_RATES, perType: { [ResourceType.LLM_BACKGROUND]: { tokenRateEurPer1k: 0.002 } } });
        await service.warmRates();
        const priced = service.price({ userId: "u", projectId: "p", resourceType: ResourceType.LLM_BACKGROUND, units: { totalTokens: 1000 } } as never);
        expect(priced.ratesSnapshot.textEurPer1kTokens).toBe(service.unitRates(ResourceType.LLM_BACKGROUND).textEurPer1kTokens);
    });

    it("with no card read, the environment defaults pricing also falls back to", () => {
        const { service } = createService(null);
        expect(service.unitRates(ResourceType.LLM_BACKGROUND)).toEqual({ textEurPer1kTokens: 0.005, imageEurPerAsset: 0.1, videoEurPerAsset: 0.2 });
    });
});
