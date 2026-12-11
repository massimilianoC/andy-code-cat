/**
 * The one wiring of the provider gateway's durable outbox (C0): Mongo markers + JSONL spool, the cost
 * ledger as sink. Called by the API and by the worker at start; never by unit tests, which keep the
 * in-memory defaults of `src/testing/providerGatewaySetup.ts`.
 */
import { configureProviderGateway, type ProviderGatewayService } from "../application/billing/ProviderGateway";
import { costLedgerUsageSink } from "../application/billing/costLedgerUsageSink";
import { ReconcileCostAttempts } from "../application/billing/ReconcileCostAttempts";
import { spendControl } from "../application/billing/SpendControl";
import { CostTransactionService } from "../application/cost/CostTransactionService";
import { MongoUsageOutbox } from "../infra/billing/MongoUsageOutbox";
import { MongoCostTransactionRepository } from "../infra/repositories/MongoCostTransactionRepository";

/** The API drains its spool this often; the worker also reconciles, at the slower pace. */
export const SPOOL_DRAIN_API_MS = 30_000;
export const SPOOL_DRAIN_WORKER_MS = 5 * 60_000;

export interface ComposedProviderGateway {
    gateway: ProviderGatewayService;
    outbox: MongoUsageOutbox;
    reconciler: ReconcileCostAttempts;
    /** Replays the spool; resolves to how many rows were written. */
    drain(): Promise<number>;
}

export function composeProviderGateway(): ComposedProviderGateway {
    const outbox = new MongoUsageOutbox();
    // The prepaid holds (C2): read only for prepaid accounts, never for unlimited ones.
    const gateway = configureProviderGateway({ outbox, credit: spendControl().holds });
    const reconciler = new ReconcileCostAttempts({
        markers: outbox,
        ledger: new MongoCostTransactionRepository(),
        sink: costLedgerUsageSink(),
        price: (input) => CostTransactionService.instance.price(input),
        now: () => new Date(),
    });
    return { gateway, outbox, reconciler, drain: () => gateway.drainSpool() };
}

/** Runs `tick` every `everyMs` without overlapping itself; unref'd, so it never holds the process open. */
export function startOutboxTimer(label: string, everyMs: number, tick: () => Promise<unknown>): NodeJS.Timeout {
    let running = false;
    const timer = setInterval(() => {
        if (running) return;
        running = true;
        tick()
            .catch((error: unknown) => console.warn(`[${label}] tick failed`, { error: error instanceof Error ? error.message : String(error) }))
            .finally(() => { running = false; });
    }, everyMs);
    timer.unref();
    return timer;
}
