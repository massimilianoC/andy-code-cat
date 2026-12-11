/**
 * Background-run worker process (docs/specs/BACKGROUND_RUNS.md §3.3).
 *
 * Same image as the API, different command (`node apps/api/dist/worker.js`): long runs never
 * compete with API requests, and either side can be redeployed without killing the other's work.
 * SIGTERM/SIGINT stop claiming, interrupt the runs in flight and give their leases back, so the
 * next worker resumes each run at the step it was in.
 */
import { hostname } from "os";
import { randomUUID } from "crypto";
import { writeFileSync } from "fs";
import { env } from "./config";
import { getDb } from "./infra/db/mongo";
import { MongoBackgroundRunRepository } from "./infra/repositories/MongoBackgroundRunRepository";
import { BackgroundRunEngine } from "./application/background/BackgroundRunEngine";
import { BackgroundRunWorker } from "./application/background/BackgroundRunWorker";
import { composeBackgroundRunSteps } from "./background/composeBackgroundRunSteps";
import { backgroundRunLimitsReader } from "./application/background/backgroundRunLimits";
import { MongoPlatformConfigRepository } from "./infra/repositories/MongoPlatformConfigRepository";
import { SystemNotifier } from "./application/services/SystemNotifier";
import { MongoSystemNotificationRepository } from "./infra/repositories/MongoSystemNotificationRepository";
import { installProcessSafetyNet } from "./composition/processSafetyNet";
import { CostTransactionService } from "./application/cost/CostTransactionService";
import { composeEmailDrainer } from "./composition/composeEmail";
import { MongoWorkerHeartbeat } from "./infra/repositories/MongoWorkerHeartbeat";
import { composeCostStatementCloser } from "./composition/composeCostStatements";
import { composeProviderGateway, startOutboxTimer, SPOOL_DRAIN_WORKER_MS } from "./composition/composeProviderGateway";
import { MongoCostMonthlyStatementRepository } from "./infra/repositories/MongoCostMonthlyStatementRepository";
import { logSpendEnforcement, spendControl } from "./application/billing/SpendControl";

installProcessSafetyNet("background-worker");

/** Touched on every loop turn; the container health check fails when it goes stale. */
export const WORKER_ALIVE_FILE = "/tmp/background-worker.alive";
const SHUTDOWN_GRACE_MS = 8_000;
/** How often the outbox is drained when MAIL_TRANSPORT=smtp. */
const EMAIL_DRAIN_MS = 15_000;
/** How often the sign of life the API reads is written (well under its 90 s staleness). */
const HEARTBEAT_EVERY_MS = 10_000;
/** How often due monthly cost statements are closed (MONTHLY_BILLING_SPEC.md B1); idempotent, so any period works. */
const COST_STATEMENT_CLOSE_MS = 60 * 60_000;
/** How often expired prepaid holds are released (C2). */
const CREDIT_SWEEP_MS = 60_000;
/** How often the prepaid cache is reconciled with the ledger (C2). */
const CREDIT_RECONCILE_MS = 15 * 60_000;

async function main(): Promise<void> {
    await getDb();
    const repository = new MongoBackgroundRunRepository();
    await repository.ensureIndexes();
    // Runs price their calls with the active rate-card version from the first call on.
    await CostTransactionService.instance.warmRates();
    logSpendEnforcement("worker");

    const workerId = `${hostname()}-${randomUUID().slice(0, 8)}`;
    // Pool and cost ceiling are read from PlatformConfig at every use (superadmin → Background runs).
    const limits = backgroundRunLimitsReader(new MongoPlatformConfigRepository());
    // The completion notices are written by this process, not by the API's notification routes.
    SystemNotifier.configure(new MongoSystemNotificationRepository());
    const engine = new BackgroundRunEngine(repository, composeBackgroundRunSteps(repository), {
        maxCostEur: async () => (await limits()).maxCostEur,
        maxAttempts: env.BACKGROUND_RUN_MAX_ATTEMPTS,
    });
    // The API refuses new runs while this is stale, instead of queuing them for nobody.
    const heartbeat = new MongoWorkerHeartbeat();
    let lastBeat = 0;
    await heartbeat.beat(workerId);
    lastBeat = Date.now();
    const worker = new BackgroundRunWorker(repository, engine, {
        workerId,
        poolSize: async () => (await limits()).poolSize,
        leaseMs: env.BACKGROUND_RUN_LEASE_MS,
        pollMs: env.BACKGROUND_RUN_POLL_MS,
        onTick: () => {
            const now = Date.now();
            if (now - lastBeat >= HEARTBEAT_EVERY_MS) {
                lastBeat = now;
                heartbeat.beat(workerId).catch((error: unknown) => console.warn("[background-worker] heartbeat write failed", { error: error instanceof Error ? error.name : "unknown" }));
            }
            try {
                writeFileSync(WORKER_ALIVE_FILE, new Date().toISOString());
            } catch {
                // the health check will report it
            }
        },
    });

    // Outgoing e-mail: the api queues, this process sends (one at a time, low volume).
    const emailDrainer = composeEmailDrainer();
    let emailTimer: NodeJS.Timeout | null = null;
    let draining = false;
    if (emailDrainer) {
        emailTimer = setInterval(() => {
            if (draining) return;
            draining = true;
            emailDrainer.tick()
                .catch((error: unknown) => console.warn("[email] drain failed", { error: error instanceof Error ? error.name : "unknown" }))
                .finally(() => { draining = false; });
        }, EMAIL_DRAIN_MS);
    }

    // Monthly cost statements: closed here once due (day 3 of the next month), at start and every hour.
    await new MongoCostMonthlyStatementRepository().ensureIndexes();
    const statementCloser = composeCostStatementCloser();
    let closing = false;
    const closeStatements = () => {
        if (closing) return;
        closing = true;
        statementCloser.tick()
            .then((report) => {
                if (report.closed > 0 || report.failed > 0) console.log("[cost-statements] close tick", report);
            })
            .catch((error: unknown) => console.error("[cost-statements] close tick failed", { error: error instanceof Error ? error.message : "unknown" }))
            .finally(() => { closing = false; });
    };
    closeStatements();
    const statementTimer = setInterval(closeStatements, COST_STATEMENT_CLOSE_MS);

    // Provider gateway outbox: orphaned attempt markers get their interrupted row, the spool is replayed.
    const providerGateway = composeProviderGateway();
    const outboxTick = async () => {
        const report = await providerGateway.reconciler.run();
        const replayed = await providerGateway.drain();
        if (report.interrupted > 0 || report.failed > 0 || replayed > 0) console.log("[provider-outbox] tick", { ...report, replayed });
    };
    const outboxTimer = startOutboxTimer("provider-outbox", SPOOL_DRAIN_WORKER_MS, outboxTick);

    // Prepaid holds (C2, ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §10): the holds of actions whose process
    // died are released every minute; the cache is reconciled with the ledger every 15 minutes.
    const { holds: creditHolds, reconciler: creditReconciler } = spendControl();
    const holdsTimer = startOutboxTimer("credit-holds", CREDIT_SWEEP_MS, async () => {
        const swept = await creditHolds.sweepExpired();
        if (swept > 0) console.log("[credit-holds] expired holds released", { swept });
    });
    const creditCacheTimer = startOutboxTimer("credit-cache", CREDIT_RECONCILE_MS, async () => {
        const report = await creditReconciler.run();
        if (report.balanceCorrected > 0 || report.reservedReset > 0 || report.failed > 0) console.log("[credit-cache] reconcile", report);
    });

    let shuttingDown = false;
    const shutdown = async (signal: string) => {
        if (shuttingDown) return;
        shuttingDown = true;
        if (emailTimer) clearInterval(emailTimer);
        clearInterval(statementTimer);
        clearInterval(outboxTimer);
        clearInterval(holdsTimer);
        clearInterval(creditCacheTimer);
        console.log(`[background-worker] ${signal}: stopping, releasing ${worker.activeRunIds.length} run(s)`);
        await worker.stop(SHUTDOWN_GRACE_MS);
        const db = await getDb();
        await db.client.close().catch(() => undefined);
        process.exit(0);
    };
    process.on("SIGTERM", () => { void shutdown("SIGTERM"); });
    process.on("SIGINT", () => { void shutdown("SIGINT"); });

    worker.start();
    console.log(
        `[background-worker] ${workerId} started — pool ${(await limits()).poolSize}, `
        + `lease ${env.BACKGROUND_RUN_LEASE_MS}ms, poll ${env.BACKGROUND_RUN_POLL_MS}ms, `
        + `cost ceiling €${(await limits()).maxCostEur} per run (${(await limits()).source}), `
        + `e-mail ${emailDrainer ? "on" : "off"}`,
    );
}

main().catch((error) => {
    console.error("Cannot start background worker", error);
    process.exit(1);
});
