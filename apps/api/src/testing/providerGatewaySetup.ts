/**
 * Vitest setup (apps/api/vitest.config.ts `setupFiles`): the provider gateway's ledger in unit tests.
 *
 * Every test file not named `*.e2e.test.ts` gets an in-memory UsageSink and outbox, so a unit test
 * that reaches the gateway writes its attempt rows to `testLedger.rows` (cleared before each test)
 * and never to a real cost ledger. E2E files keep the real sink (the ledger on MongoMemoryServer).
 *
 * Only dependency-free modules are imported here: this file runs before each test file's own
 * `vi.mock` calls take effect, so loading config, the cost service or a repository here would pin
 * the real modules before a test could mock them.
 */

import { beforeEach, expect } from "vitest";
import { MemoryUsageOutbox } from "../application/billing/MemoryUsageOutbox";
import { setProviderGatewayDefaults } from "../application/billing/providerGatewayDefaults";
import type { UsageAttemptRow, UsageSink } from "../domain/billing/ports/UsageSink";
import type { SpendCheck } from "../application/billing/ProviderGateway";

export const testLedger: { rows: UsageAttemptRow[] } = { rows: [] };

/** Idempotent on attemptId, like the real ledger. */
export const testUsageSink: UsageSink = {
    async write(row) {
        if (testLedger.rows.some((existing) => existing.input.attemptId === row.input.attemptId)) return;
        testLedger.rows.push(row);
    },
};

/**
 * Every account unlimited, as an account without a spend-mode record is: unit tests never read a
 * real mode or balance. Tests of the gate install their own `spend`.
 */
export const unlimitedSpend: SpendCheck = {
    async admit() { return { admitted: true, prepaid: false }; },
    async isPrepaidNow() { return false; },
};

const testPath = expect.getState().testPath ?? "";

if (testPath.endsWith(".e2e.test.ts")) {
    setProviderGatewayDefaults({});
} else {
    setProviderGatewayDefaults({ sink: testUsageSink, outbox: new MemoryUsageOutbox(), spend: unlimitedSpend });
    beforeEach(() => {
        testLedger.rows = [];
    });
}
