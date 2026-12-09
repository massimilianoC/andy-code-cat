/**
 * The gateway's default UsageSink: the cost ledger, through its one writer (CostTransactionService).
 */

import { CostTransactionService, type PricedCost } from "../cost/CostTransactionService";
import type { UsageAttemptRow, UsageSink } from "../../domain/billing/ports/UsageSink";

type AttemptWriter = { recordAttempt?: (row: UsageAttemptRow) => Promise<unknown> };

export function costLedgerUsageSink(service: () => CostTransactionService = () => CostTransactionService.instance): UsageSink {
    return {
        async write(row) {
            const ledger = service();
            const writer = ledger as unknown as AttemptWriter;
            if (typeof writer.recordAttempt === "function") {
                await writer.recordAttempt(row);
                return;
            }
            // TODO(C0 integration after S1): once `recordAttempt` (awaited, idempotent on attemptId,
            // stores attemptId/outcome/actionId/providerRequestId as row fields and accepts the
            // "unknown"/"none" bases) is on develop, call it directly and delete this fallback. Until
            // then the attempt fields travel in `meta`, and a replayed row is not deduplicated.
            await ledger.recordAsync({
                ...row,
                costBasis: row.costBasis as PricedCost["costBasis"],
                input: {
                    ...row.input,
                    meta: {
                        ...row.input.meta,
                        attemptId: row.attemptId,
                        outcome: row.outcome,
                        actionId: row.actionId,
                        ...(row.providerRequestId ? { providerRequestId: row.providerRequestId } : {}),
                    },
                },
            });
        },
    };
}
