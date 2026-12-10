import { ResourceType, type CostSourceRef } from "../../../domain/entities/CostTransaction";
import type { ProviderCallContext, PricedAttempt } from "../../billing/ProviderGateway";

/**
 * Who pays for an enrichment call and what it is attributed to. Every asset carries (userId,
 * projectId), so the double sandbox is enforced upstream; the pipeline builds this once per asset.
 */
export interface EnrichmentLedgerContext {
    userId: string;
    projectId: string;
    /** assetId plus the conversation / message / background task the pipeline runs for. */
    sourceRef: CostSourceRef;
}

/** The provider call as one attempt on the cost ledger (C0): the gateway writes its row, whatever its end. */
export function enrichmentCallContext(
    ledger: EnrichmentLedgerContext,
    call: { provider: string; model: string; taskKey: string; promptExecutionLogId?: string | null },
): ProviderCallContext {
    return {
        userId: ledger.userId,
        projectId: ledger.projectId,
        resourceType: ResourceType.LLM_BACKGROUND,
        resourceSubtype: call.model,
        provider: call.provider,
        model: call.model,
        sourceRef: {
            ...ledger.sourceRef,
            ...(call.promptExecutionLogId ? { promptExecutionLogId: call.promptExecutionLogId } : {}),
        },
        meta: {
            taskKey: call.taskKey,
            provider: call.provider,
            model: call.model,
            ...(ledger.sourceRef.assetId ? { assetId: ledger.sourceRef.assetId } : {}),
        },
    };
}

/** The attempt's charge in EUR as the ledger priced it (0 for a row that cost nothing measurable). */
export function enrichmentCostEur(priced: PricedAttempt): number {
    return priced.totalEur;
}
