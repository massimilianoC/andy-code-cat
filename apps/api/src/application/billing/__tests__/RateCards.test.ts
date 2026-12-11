import { describe, expect, it, vi } from "vitest";
import { RateCards } from "../RateCards";
import { RateCardError, selectActiveRateCard, type RateCardBootstrap, type RateCardVersion } from "../../../domain/billing/RateCard";
import type { RateCardRepository } from "../../../domain/repositories/RateCardRepository";

const ENV: RateCardBootstrap = { usdToEurRate: 0.92, markupFactor: 1.1, textEurPer1kTokens: 0.005, imageEurPerAsset: 0.1, videoEurPerAsset: 0.2 };
const NOW = new Date("2026-12-10T10:00:00Z");

function memory(): RateCardRepository & { versions: RateCardVersion[] } {
    const versions: RateCardVersion[] = [];
    return {
        versions,
        async active(now) { return selectActiveRateCard(versions, now); },
        async latest() { return versions.reduce<RateCardVersion | null>((top, v) => (!top || v.version > top.version ? v : top), null); },
        async insert(version) {
            if (versions.some((v) => v.version === version.version)) return false;
            versions.push(version);
            return true;
        },
    };
}

function cards(legacy: Record<string, unknown> | null = null, repository = memory()) {
    return { rateCards: new RateCards({ repository, now: () => NOW, bootstrap: ENV, legacyRates: async () => legacy }), repository };
}

describe("rate cards", () => {
    it("seeds version 1 from the environment when nothing exists, once", async () => {
        const { rateCards, repository } = cards();
        const first = await rateCards.ensureSeeded();
        await rateCards.ensureSeeded();
        expect(repository.versions).toHaveLength(1);
        expect(first).toMatchObject({ version: 1, source: "seed", usdToEurRate: 0.92 });
        expect(first.platformMarkupPct).toBeCloseTo(0.1, 12);
    });

    it("seeds version 1 from the old PlatformConfig.costRates when it was set", async () => {
        const { rateCards } = cards({ usdToEurRate: 0.85, platformMarkupPct: 0.3 });
        expect(await rateCards.ensureSeeded()).toMatchObject({ version: 1, usdToEurRate: 0.85, platformMarkupPct: 0.3 });
    });

    it("a failed read of the old table writes no seed, and a later attempt seeds from it", async () => {
        const repository = memory();
        let fail = true;
        const rateCards = new RateCards({
            repository,
            now: () => NOW,
            bootstrap: ENV,
            legacyRates: async () => {
                if (fail) throw new Error("platform_config read timed out");
                return { usdToEurRate: 0.85 };
            },
        });
        await expect(rateCards.ensureSeeded()).rejects.toThrow("platform_config read timed out");
        expect(repository.versions).toHaveLength(0);
        fail = false;
        expect(await rateCards.ensureSeeded()).toMatchObject({ version: 1, usdToEurRate: 0.85 });
    });

    it("a seed that loses the race keeps the winner's version 1", async () => {
        const repository = memory();
        const latest = repository.latest.bind(repository);
        let calls = 0;
        // Another process inserts version 1 between our read and our insert.
        repository.latest = vi.fn(async () => {
            if (++calls === 1) {
                await repository.insert({ ...(await cards(null, memory()).rateCards.ensureSeeded()), usdToEurRate: 0.5 });
                return null;
            }
            return latest();
        });
        const { rateCards } = cards(null, repository);
        expect((await rateCards.ensureSeeded()).usdToEurRate).toBe(0.5);
        expect(repository.versions).toHaveLength(1);
    });

    it("a save appends version N+1 over the active table, never changing an old version", async () => {
        const { rateCards, repository } = cards();
        await rateCards.ensureSeeded();
        const second = await rateCards.saveNext({ usdToEurRate: 0.95 }, "admin-1");
        expect(second).toMatchObject({ version: 2, usdToEurRate: 0.95, textEurPer1kTokens: 0.005, source: "superadmin", createdByUserId: "admin-1" });
        expect(repository.versions[0]).toMatchObject({ version: 1, usdToEurRate: 0.92 });
        expect((await rateCards.active())?.version).toBe(2);
    });

    it("retries with the next number when another save took it", async () => {
        const { rateCards, repository } = cards();
        await rateCards.ensureSeeded();
        const insert = repository.insert.bind(repository);
        repository.insert = vi.fn(async (version: RateCardVersion) => {
            if (version.version === 2 && !repository.versions.some((v) => v.version === 2)) {
                await insert({ ...version, usdToEurRate: 0.7 });
                return false;
            }
            return insert(version);
        });
        expect((await rateCards.saveNext({ infraCostPct: 0 }, "admin-1")).version).toBe(3);
    });

    it("refuses an invalid table without writing", async () => {
        const { rateCards, repository } = cards();
        await rateCards.ensureSeeded();
        await expect(rateCards.saveNext({ usdToEurRate: -1 }, "admin-1")).rejects.toBeInstanceOf(RateCardError);
        expect(repository.versions).toHaveLength(1);
    });
});

describe("rate cards and the retired useProviderCost option (B5 audit B4)", () => {
    it("an active version stored with useProviderCost stays readable, and the next save drops it", async () => {
        const { rateCards, repository } = cards();
        const first = await rateCards.ensureSeeded();
        repository.versions[0] = { ...first, perType: { "llm.chat": { markupPct: 0.3, useProviderCost: true } } } as never;
        expect((await rateCards.active())?.perType).toEqual({ "llm.chat": { markupPct: 0.3, useProviderCost: true } });

        const saved = await rateCards.saveNext({ usdToEurRate: 0.95 }, "admin-1");
        expect(saved).toMatchObject({ version: 2, usdToEurRate: 0.95 });
        expect(saved.perType).toEqual({ "llm.chat": { markupPct: 0.3 } });
    });
});
