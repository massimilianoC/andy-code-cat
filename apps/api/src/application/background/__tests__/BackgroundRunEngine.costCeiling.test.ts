import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
    process.env.NODE_ENV = "test";
    process.env.JWT_ACCESS_SECRET ??= "test-access-secret-min-32-chars-!!xyz";
    process.env.JWT_REFRESH_SECRET ??= "test-refresh-secret-min-32-chars-!!xy";
    process.env.EXPORT_JWT_SECRET ??= "test-export-secret-min-32-chars-!!xyz";
    process.env.MONGODB_URI ??= "mongodb://127.0.0.1:27017/placeholder";
});

import type { BackgroundRun } from "../../../domain/entities/BackgroundRun";
import type { BackgroundRunRepository } from "../../../domain/repositories/BackgroundRunRepository";
import type { ProviderTransportResponse } from "../../../domain/billing/ports/ProviderTransport";
import type { UsageAttemptRow, UsageSink } from "../../../domain/billing/ports/UsageSink";
import type { PlatformCostRates } from "../../../domain/entities/PlatformConfig";
import { ResourceType } from "../../../domain/entities/CostTransaction";
import { MemoryUsageOutbox } from "../../billing/MemoryUsageOutbox";
import { ProviderGatewayService, type ProviderCallContext } from "../../billing/ProviderGateway";
import { SPEND_MARGIN_EUR } from "../../billing/SpendMeter";
import { priceCost } from "../../cost/CostTransactionService";
import { BackgroundRunEngine, BackgroundRunStepError, type BackgroundRunSteps } from "../BackgroundRunEngine";
import { unlimitedSpend } from "../../../testing/providerGatewaySetup";
import { memoryCreditHolds } from "../../../testing/memoryCreditHolds";
import { runInCreditAction } from "../../billing/creditActionScope";
import { CreditStoppedError } from "../../billing/SpendGate";
import { microCreditsFromEur } from "../../../domain/billing/Money";

const RATES = {
    usdToEurRate: 0.9,
    platformMarkupPct: 0.1,
    infraCostPct: 0.05,
    textEurPer1kTokens: 0.005,
    imageEurPerAsset: 0.1,
    videoEurPerAsset: 0.2,
} as PlatformCostRates;

const CALL: ProviderCallContext = {
    userId: "owner-1",
    projectId: "project-1",
    resourceType: ResourceType.LLM_CHAT,
    provider: "siliconflow",
    model: "deepseek-ai/DeepSeek-V3", // 1.00 USD per million output tokens, from the price table
};

const REQUEST = { endpoint: "https://provider.test/v1/chat/completions", headers: {}, body: { model: "m", messages: [{ role: "user", content: "write the site" }] } };

const sse = (payload: unknown) => `data: ${JSON.stringify(payload)}\n\n`;

/** A long generation: `pieces` chunks of 10 000 characters (2 500 tokens each), no usage reported. */
function longGeneration(pieces: number): ProviderTransportResponse {
    const encoder = new TextEncoder();
    let index = 0;
    const body = new ReadableStream<Uint8Array>({
        pull(controller) {
            if (index >= pieces) {
                controller.enqueue(encoder.encode("data: [DONE]\n\n"));
                controller.close();
                return;
            }
            index += 1;
            controller.enqueue(encoder.encode(sse({ choices: [{ delta: { content: "y".repeat(10_000) } }] })));
        },
    });
    return { status: 200, ok: true, body, text: async () => "" };
}

function setup(pieces: number) {
    const rows: UsageAttemptRow[] = [];
    const sink: UsageSink = { write: async (row) => { rows.push(row); } };
    let n = 0;
    const gateway = new ProviderGatewayService({
        transport: { send: async () => longGeneration(pieces) },
        sink,
        outbox: new MemoryUsageOutbox(),
        newId: () => `attempt-${++n}`,
        now: () => new Date("2026-12-10T10:00:00Z"),
        ledgerDeadlineMs: 3000,
        usageAccounting: false,
        price: (input) => priceCost(input, RATES),
        spend: unlimitedSpend,
    });
    const ledgerTotal = () => rows.reduce((sum, row) => sum + row.totalEur, 0);

    const executed: string[] = [];
    const steps: BackgroundRunSteps = {
        guard: async () => undefined,
        execute: async (step) => {
            executed.push(step);
            if (step !== "generating") return {};
            const result = await gateway.callStream(CALL, REQUEST, {}, { usageFallback: { kind: "estimate", messages: [{ role: "user", content: "write the site" }] } });
            if (result.kind !== "completed") {
                // What the workspace step says about an interrupted generation.
                throw new BackgroundRunStepError("BACKGROUND_RUN_GENERATION_INTERRUPTED", "The generation stopped before the model finished answering.");
            }
            return {};
        },
        measureCostEur: async () => ledgerTotal(),
    };

    let current = { id: "r-1", kind: "turn", status: "queued", attempts: 1, cancelRequested: false, costEur: 0, transitions: [] } as unknown as BackgroundRun;
    const repo = {
        recordTransition: async (_id: string, _worker: string, transition: { status: BackgroundRun["status"]; error?: BackgroundRun["error"]; costEur?: number }) => {
            current = { ...current, status: transition.status, ...(transition.error ? { error: transition.error } : {}), ...(transition.costEur !== undefined ? { costEur: transition.costEur } : {}) };
            return current;
        },
        releaseLease: async () => true,
    } as unknown as BackgroundRunRepository;
    return { repo, steps, rows, executed, ledgerTotal, last: () => current };
}

describe("BackgroundRunEngine — the cost ceiling stops a generation mid-stream", () => {
    it("a generation that would cross the ceiling is stopped: the run fails with the ceiling error and the ledger stays within the ceiling", async () => {
        const maxCostEur = 0.10;
        // 40 pieces would be 100 000 tokens, about 0.104 EUR on its own: more than the ceiling.
        const { repo, steps, rows, executed, ledgerTotal, last } = setup(40);
        const engine = new BackgroundRunEngine(repo, steps, { maxCostEur, maxAttempts: 3 });

        await engine.process(last(), "w-1", new AbortController().signal);

        expect(last().status).toBe("failed");
        expect(last().error).toMatchObject({ code: "BACKGROUND_RUN_COST_CEILING", step: "generating" });
        expect(last().error?.message).toMatch(/above its ceiling of €0\.10; it is stopped/);
        // The next step never ran.
        expect(executed).toEqual(["generating"]);
        // One row for the stopped call: interrupted, priced on the partial, marked as a budget stop.
        expect(rows).toHaveLength(1);
        expect(rows[0]!.input.outcome).toBe("interrupted");
        expect(rows[0]!.input.meta).toMatchObject({ stopReason: "budget", interrupted: true });
        expect(rows[0]!.totalEur).toBeGreaterThan(0);
        // The overshoot is gone: the whole spend is at most the ceiling, and no less than the ceiling minus
        // the margin and one chunk (the meter stops at the margin; a chunk is about 0.0026 EUR).
        expect(ledgerTotal()).toBeLessThanOrEqual(maxCostEur);
        expect(ledgerTotal()).toBeGreaterThan(maxCostEur - SPEND_MARGIN_EUR - 0.01);
        // The run's recorded cost is the ledger's.
        expect(last().costEur).toBeCloseTo(ledgerTotal(), 9);
    });

    it("a generation under the ceiling completes and the run goes on: no stop, no marker", async () => {
        const { repo, steps, rows, executed, last } = setup(4); // 10 000 tokens, about 0.01 EUR
        const engine = new BackgroundRunEngine(repo, steps, { maxCostEur: 0.10, maxAttempts: 3 });

        await engine.process(last(), "w-1", new AbortController().signal);

        expect(last().status).toBe("done");
        expect(executed).toEqual(["generating", "snapshotting"]);
        expect(rows[0]!.input.meta).not.toHaveProperty("stopReason");
    });

    it("the after-step check stays as a backstop for a model the meter cannot price", async () => {
        const { repo, steps, rows, last } = setup(40);
        const engine = new BackgroundRunEngine(repo, steps, { maxCostEur: 0.05, maxAttempts: 3 });
        // A model with no known per-token price: the meter is inactive, the call completes, and the step-end check fails the run.
        const unknown = { ...CALL, model: "vendor/unpriced-model" };
        const execute = steps.execute;
        steps.execute = async (step, ctx) => {
            if (step !== "generating") return execute(step, ctx);
            const stream = await new ProviderGatewayService({
                transport: { send: async () => longGeneration(40) },
                sink: { write: async (row) => { rows.push(row); } },
                outbox: new MemoryUsageOutbox(),
                newId: () => "attempt-unpriced",
                now: () => new Date("2026-12-10T10:00:00Z"),
                ledgerDeadlineMs: 3000,
                usageAccounting: false,
                price: (input) => priceCost(input, RATES),
                spend: unlimitedSpend,
            }).callStream(unknown, REQUEST, {}, { usageFallback: { kind: "estimate", messages: [{ role: "user", content: "write the site" }] } });
            expect(stream.kind).toBe("completed");
            return {};
        };

        await engine.process(last(), "w-1", new AbortController().signal);

        expect(last().status).toBe("failed");
        expect(last().error).toMatchObject({ code: "BACKGROUND_RUN_COST_CEILING" });
        expect(rows[0]!.input.meta).toMatchObject({ meterInactive: expect.any(String) });
    });

    it("a prepaid account's credit running out mid-stream fails the run with the credit error, in true words (review should-fix 4)", async () => {
        const { repo, steps, last } = setup(40);
        const credit = memoryCreditHolds({ "owner-1": microCreditsFromEur(0.05) as bigint });
        const execute = steps.execute;
        steps.execute = async (step, ctx) => {
            if (step !== "generating") return execute(step, ctx);
            const stream = await new ProviderGatewayService({
                transport: { send: async () => longGeneration(40) },
                sink: { write: async () => undefined },
                outbox: new MemoryUsageOutbox(),
                newId: () => "attempt-prepaid",
                now: () => new Date("2026-12-10T10:00:00Z"),
                ledgerDeadlineMs: 3000,
                usageAccounting: false,
                price: (input) => priceCost(input, RATES),
                spend: { admit: async () => ({ admitted: true, prepaid: true }), isPrepaidNow: async () => true },
                credit: credit.holds,
            }).callStream(CALL, REQUEST, {}, { usageFallback: { kind: "estimate", messages: [{ role: "user", content: "write the site" }] } });
            expect(stream.budgetStop).toBe("credit");
            throw new BackgroundRunStepError("BACKGROUND_RUN_GENERATION_INTERRUPTED", "The generation stopped before the model finished answering.");
        };
        const engine = new BackgroundRunEngine(repo, steps, { maxCostEur: 5, maxAttempts: 3 });

        await runInCreditAction("background-run", () => engine.process(last(), "w-1", new AbortController().signal));

        expect(last().status).toBe("failed");
        expect(last().error).toMatchObject({ code: "CREDIT_EXHAUSTED_DURING_ACTION", message: new CreditStoppedError().userMessage });
        expect(last().error?.message).toContain("non è stato applicato");
        expect(last().error?.message).not.toContain("bozza");
    });
});
