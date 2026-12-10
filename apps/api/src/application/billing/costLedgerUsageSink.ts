/**
 * The gateway's default UsageSink: the cost ledger, through its one writer (CostTransactionService).
 * `recordAttempt` is awaited, idempotent on the attempt id, and throws when the write fails — which
 * is what sends the row to the outbox spool.
 */

import { CostTransactionService } from "../cost/CostTransactionService";
import type { UsageSink } from "../../domain/billing/ports/UsageSink";

export function costLedgerUsageSink(service: () => CostTransactionService = () => CostTransactionService.instance): UsageSink {
    return {
        async write(row) {
            await service().recordAttempt(row);
        },
    };
}
