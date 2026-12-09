import type { CostTransaction } from "../../../../domain/entities/CostTransaction";

export const ACCOUNT = "aaaaaaaaaaaaaaaaaaaaaaaa";
export const OTHER = "bbbbbbbbbbbbbbbbbbbbbbbb";
export const PROJECT_A = "111111111111111111111111";
export const PROJECT_B = "222222222222222222222222";
export const PROJECT_GONE = "333333333333333333333333";
export const KIOSK = "444444444444444444444444";
export const GUEST_PROJECT = "555555555555555555555555";

let sequence = 0;

/** A ledger row; amounts in EUR as the ledger stores them. */
export function tx(overrides: Partial<CostTransaction> & { createdAt: Date }): CostTransaction {
    sequence += 1;
    const totalEur = overrides.totalEur ?? 0.0123;
    return {
        id: `id-${sequence}`,
        txId: overrides.txId ?? `TX-${String(sequence).padStart(6, "0")}`,
        userId: ACCOUNT,
        projectId: PROJECT_A,
        resourceType: "llm.chat",
        resourceSubtype: "moonshotai/Kimi-K3",
        providerCostUsd: 0.01,
        providerCostEur: totalEur * 0.8,
        infraCostEur: totalEur * 0.05,
        platformMarkupEur: totalEur * 0.15,
        totalEur,
        costBasis: "provider",
        ratesSnapshot: {
            usdToEurRate: 0.92, platformMarkupPct: 0.1, infraCostPct: 0.05, textEurPer1kTokens: 0.005,
            imageEurPerAsset: 0.1, videoEurPerAsset: 0.2, computeEurPerMs: 0.000001, storageEurPerGbMonth: 0.023,
            snapshotAt: overrides.createdAt,
        } as CostTransaction["ratesSnapshot"],
        units: { promptTokens: 1000, completionTokens: 500, totalTokens: 1500 },
        sourceRef: {},
        meta: {},
        status: "settled",
        ...overrides,
    };
}
