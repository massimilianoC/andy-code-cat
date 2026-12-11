/**
 * Operator script: puts the prepaid cache (`credit_accounts`) back on the ledger now, instead of
 * waiting for the worker's timer (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §10.1). It releases the holds
 * of actions whose lease ended, then compares every cached balance with Σ movements − Σ charged rows
 * and corrects a confirmed drift with an audit event. It never writes a credit movement.
 *
 * Flags:
 *   --account <userId>   only this account
 *
 * Usage (inside the API container):
 *   node apps/api/dist/scripts/reconcile-credit-cache.js
 *   node apps/api/dist/scripts/reconcile-credit-cache.js --account 663f1a2b3c4d5e6f7a8b9c0d
 */
import { config as loadEnv } from "dotenv";

loadEnv();

function getArg(flag: string): string | undefined {
    const idx = process.argv.indexOf(flag);
    return idx === -1 ? undefined : process.argv[idx + 1];
}

async function run(): Promise<void> {
    const { getDb, closeDb } = await import("../infra/db/mongo");
    const { spendControl } = await import("../application/billing/SpendControl");
    await getDb();
    const { holds, reconciler } = spendControl();
    const swept = await holds.sweepExpired();
    console.log(`[reconcile-credit-cache] expired holds released: ${swept}`);
    const account = getArg("--account");
    if (account) {
        console.log(`[reconcile-credit-cache] ${account}:`, await reconciler.reconcileAccount(account));
    } else {
        console.log("[reconcile-credit-cache] report:", await reconciler.run());
    }
    await closeDb();
}

run().catch((error: unknown) => {
    console.error("[reconcile-credit-cache] failed", error);
    process.exit(1);
});
