/**
 * The gateway's default UsageSink: the cost ledger, through its one writer (CostTransactionService).
 * `recordAttempt` is awaited, idempotent on the attempt id, and throws when the write fails — which
 * is what sends the row to the outbox spool.
 *
 * A charged row moves the prepaid cache in the same code path (C2, ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md
 * §10.1): once, for the write that created the row (never for a replay that found it stored), and
 * inside an open credit action the charge also comes off its hold. A cache write that fails never
 * fails the row: the reconciler corrects the cache.
 */

import { CostTransactionService } from "../cost/CostTransactionService";
import type { UsageSink } from "../../domain/billing/ports/UsageSink";
import { spendControl } from "./SpendControl";

/** What the sink tells the prepaid cache about a charged row it created. */
export type ChargeObserver = (accountId: string, chargeMicro: bigint, creditActionId: string | undefined) => Promise<void>;

const prepaidCache: ChargeObserver = (accountId, chargeMicro, creditActionId) =>
    spendControl().holds.applyCharge(accountId, chargeMicro, creditActionId);

export function costLedgerUsageSink(
    service: () => CostTransactionService = () => CostTransactionService.instance,
    onCharged: ChargeObserver = prepaidCache,
): UsageSink {
    return {
        async write(row) {
            const { transaction, created } = await service().recordAttempt(row);
            if (!created || transaction?.charge !== true) return;
            const chargeMicro = BigInt(transaction.creditsMicro ?? 0);
            if (chargeMicro > 0n) await onCharged(transaction.userId, chargeMicro, row.input.creditActionId);
        },
    };
}
