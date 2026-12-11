/**
 * Prepaid budgets in the provider gateway (C2, ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §10): the hold of
 * a user action, the pre-call check on known cost, the `max_tokens` clamp (with the reasoning
 * minimum), the hold that grows while a stream is metered, the stop that keeps the partial, and the
 * unlimited account that none of this touches.
 */
import { describe, expect, it, vi } from "vitest";

// The catalogue's facts for one model that reasons; every other model is unknown to it, as before.
vi.mock("../../llm/liveProviderCatalog", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../llm/liveProviderCatalog")>()),
    cachedModelFacts: (provider: string, model: string) => (provider === "openrouter" && model === "vendor/reasoner" ? { reasoning: true } : undefined),
}));

vi.hoisted(() => {
    process.env.NODE_ENV = "test";
    process.env.JWT_ACCESS_SECRET ??= "test-access-secret-min-32-chars-!!xyz";
    process.env.JWT_REFRESH_SECRET ??= "test-refresh-secret-min-32-chars-!!xy";
    process.env.EXPORT_JWT_SECRET ??= "test-export-secret-min-32-chars-!!xyz";
    process.env.MONGODB_URI ??= "mongodb://127.0.0.1:27017/placeholder";
});
import { ProviderGatewayService, type ProviderCallContext, type SpendCheck } from "../ProviderGateway";
import { MemoryUsageOutbox } from "../MemoryUsageOutbox";
import { SpendRefusedError, type Admission } from "../SpendGate";
import { runInCreditAction } from "../creditActionScope";
import { estimateChatCall } from "../callPricing";
import { priceCost } from "../../cost/CostTransactionService";
import { runWithSpendBudget } from "../../cost/spendBudget";
import { ResourceType } from "../../../domain/entities/CostTransaction";
import { microCreditsFromEur } from "../../../domain/billing/Money";
import { UNCLAMPED_OUTPUT_TOKENS } from "../../../domain/billing/CreditHold";
import type { ProviderTransportResponse } from "../../../domain/billing/ports/ProviderTransport";
import type { UsageAttemptRow } from "../../../domain/billing/ports/UsageSink";
import { memoryCreditHolds } from "../../../testing/memoryCreditHolds";

/** A dear flat text rate (0.5 € per 1k tokens) so a few thousand characters cost whole steps. */
const RATES = { usdToEurRate: 0.9, platformMarkupPct: 0.1, infraCostPct: 0.05, textEurPer1kTokens: 0.5, imageEurPerAsset: 0.1, videoEurPerAsset: 0.2, version: 4 };
const price = (input: Parameters<typeof priceCost>[0]) => priceCost(input, RATES);

const CHAT: ProviderCallContext = { userId: "acc-1", projectId: "p-1", resourceType: ResourceType.LLM_CHAT, provider: "openrouter", model: "vendor/m" };
const IMAGE: ProviderCallContext = { userId: "acc-1", projectId: "p-1", resourceType: ResourceType.IMAGE_GEN, provider: "system", model: "flat-image" };
const REQUEST = { endpoint: "https://provider.test/v1/chat/completions", headers: {}, body: { model: "m", messages: [{ role: "user", content: "hi" }] } };
const ESTIMATE = estimateChatCall({ userId: "acc-1", projectId: "p-1", resourceType: CHAT.resourceType, provider: "openrouter", model: "vendor/m", usageAccounting: false, price });

const eur = (value: number) => microCreditsFromEur(value) as bigint;
const STEP = eur(0.2);
const MARGIN = eur(0.02);

function json(status: number, body: unknown): ProviderTransportResponse {
    const text = JSON.stringify(body);
    return { status, ok: status >= 200 && status < 300, body: null, text: async () => text };
}

function sse(chunks: string[]): ProviderTransportResponse {
    const encoder = new TextEncoder();
    let index = 0;
    const body = new ReadableStream<Uint8Array>({
        pull(controller) {
            if (index >= chunks.length) {
                controller.close();
                return;
            }
            controller.enqueue(encoder.encode(chunks[index++]));
        },
    });
    return { status: 200, ok: true, body, text: async () => "" };
}

const chunk = (payload: unknown) => `data: ${JSON.stringify(payload)}\n\n`;
/** `count` chunks of `size` characters (size/4 metered tokens each), then the usage the provider reports. */
function longAnswer(count: number, size = 200) {
    const tokens = count * (size / 4);
    return [
        ...Array.from({ length: count }, () => chunk({ choices: [{ delta: { content: "x".repeat(size) } }] })),
        chunk({ choices: [{ delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: tokens, total_tokens: 10 + tokens } }),
        "data: [DONE]\n\n",
    ];
}
const REPLY = { id: "gen-1", choices: [{ message: { content: "ok" }, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 } };

const PREPAID: Admission = { admitted: true, prepaid: true };
const UNLIMITED: Admission = { admitted: true, prepaid: false };

function setup(send: () => Promise<ProviderTransportResponse>, admission: Admission, balanceEur: number, pricing: typeof price = price) {
    const rows: UsageAttemptRow[] = [];
    const credit = memoryCreditHolds({ "acc-1": eur(balanceEur) }, { stepMicro: STEP, marginMicro: MARGIN });
    const check: SpendCheck & { admit: ReturnType<typeof vi.fn> } = { admit: vi.fn(async () => admission), isPrepaidNow: vi.fn(async () => admission.admitted && admission.prepaid) };
    const transport = { send: vi.fn(send) };
    let n = 0;
    const gateway = new ProviderGatewayService({
        transport,
        // The ledger and, for a charged row it created, the prepaid cache (as costLedgerUsageSink does).
        sink: {
            write: async (row) => {
                rows.push(row);
                const charged = BigInt(row.creditsMicro ?? 0);
                if (row.input.charge === true && charged > 0n) await credit.holds.applyCharge(row.input.userId, charged, row.input.creditActionId);
            },
        },
        outbox: new MemoryUsageOutbox(),
        newId: () => `attempt-${++n}`,
        now: () => new Date("2026-12-11T10:00:00Z"),
        ledgerDeadlineMs: 3000,
        usageAccounting: false,
        price: pricing,
        spend: check,
        credit: credit.holds,
    });
    const sentBody = (call = 0) => JSON.parse(String((transport.send.mock.calls[call] as unknown as [{ body: string }])[0].body)) as Record<string, unknown>;
    return { gateway, rows, transport, check, sentBody, ...credit };
}

describe("provider gateway: prepaid holds (C2)", () => {
    it("an unlimited account is untouched: no hold, no cache read or write, the request as asked", async () => {
        const { gateway, accounts, actions, sentBody, check } = setup(async () => json(200, REPLY), UNLIMITED, 0);
        await gateway.callJson(CHAT, REQUEST);
        await gateway.callStream(CHAT, { ...REQUEST, body: { ...REQUEST.body, stream: true } }, {}, {});
        await runInCreditAction("generation", () => gateway.callJson(CHAT, REQUEST));
        expect(accounts.calls).toEqual([]);
        expect(actions.calls).toEqual([]);
        expect(sentBody(0)).toEqual(REQUEST.body);
        expect(check.admit).toHaveBeenCalledWith("acc-1", { holdsDecide: true });
    });

    it("an account with nothing beyond the margin is refused before the provider: CREDIT_EXHAUSTED and one rejected row", async () => {
        const { gateway, rows, transport, accounts } = setup(async () => json(200, REPLY), PREPAID, 0.02);
        const error = await gateway.callJson(CHAT, REQUEST).catch((caught: unknown) => caught);
        expect(error).toBeInstanceOf(SpendRefusedError);
        expect(error).toMatchObject({ code: "CREDIT_EXHAUSTED", statusCode: 402 });
        expect(transport.send).not.toHaveBeenCalled();
        expect(rows.map((row) => [row.input.outcome, row.input.meta?.rejectionReason, row.totalEur])).toEqual([["rejected", "rejected_balance", 0]]);
        expect(accounts.accounts.get("acc-1")).toMatchObject({ reservedMicro: 0n });
    });

    it("an image whose known price the credit cannot hold is refused before the request leaves (pre-call check)", async () => {
        const { gateway, rows, transport } = setup(async () => json(200, { data: [{ url: "x" }] }), PREPAID, 0.08);
        await expect(gateway.callJson(IMAGE, REQUEST, { pricing: { kind: "image", images: 1 } })).rejects.toMatchObject({ code: "CREDIT_INSUFFICIENT", statusCode: 402 });
        expect(transport.send).not.toHaveBeenCalled();
        expect(rows[0]!.input.meta).toMatchObject({ rejectionReason: "rejected_insufficient_credit" });
    });

    it("an image the credit covers is held in full before the call, then charged and released", async () => {
        const { gateway, accounts, actions } = setup(async () => json(200, { data: [{ url: "x" }] }), PREPAID, 1);
        await gateway.callJson(IMAGE, REQUEST, { pricing: { kind: "image", images: 1 } });
        const state = accounts.accounts.get("acc-1")!;
        expect(state.reservedMicro).toBe(0n);
        expect(state.balanceMicro).toBeLessThan(eur(1));
        expect([...actions.actions.values()]).toEqual([expect.objectContaining({ status: "closed", feature: `attempt:${ResourceType.IMAGE_GEN}` })]);
    });

    it("a model nothing prices is refused for prepaid with MODEL_NOT_PRICED", async () => {
        const free = (input: Parameters<typeof priceCost>[0]) => priceCost(input, { ...RATES, textEurPer1kTokens: 0 });
        const { gateway, transport, rows } = setup(async () => json(200, REPLY), PREPAID, 1, free);
        await expect(gateway.callJson(CHAT, REQUEST)).rejects.toMatchObject({ code: "MODEL_NOT_PRICED", statusCode: 422 });
        expect(transport.send).not.toHaveBeenCalled();
        expect(rows[0]!.input.meta).toMatchObject({ rejectionReason: "rejected_not_priced" });
    });

    it("clamps max_tokens of a single answer to what the hold covers, and records it", async () => {
        const { gateway, rows, sentBody } = setup(async () => json(200, REPLY), PREPAID, 0.5);
        await gateway.callJson(CHAT, { ...REQUEST, body: { ...REQUEST.body, max_tokens: 8000 } });
        const sent = Number(sentBody().max_tokens);
        expect(sent).toBeLessThan(8000);
        expect(sent).toBeGreaterThanOrEqual(256);
        // A single answer cannot be stopped half-way: the hold grew as far as the 0.50 € went, and it
        // covers the clamped answer and the margin.
        expect(ESTIMATE.costMicro(0, sent) + MARGIN).toBeLessThanOrEqual(eur(0.5));
        expect(ESTIMATE.costMicro(0, sent + 1) + MARGIN).toBeGreaterThan(eur(0.5) - ESTIMATE.costMicro(20, 0));
        expect(rows[0]!.input.meta).toMatchObject({ maxTokensClamped: { requested: 8000, sent } });
    });

    it("leaves max_tokens alone when the credit covers it, and asks for less than the minimum only when the caller did", async () => {
        const { gateway, sentBody } = setup(async () => json(200, REPLY), PREPAID, 5);
        await gateway.callJson(CHAT, { ...REQUEST, body: { ...REQUEST.body, max_tokens: 100 } });
        expect(sentBody().max_tokens).toBe(100);
    });

    it("sends a single answer that names no max_tokens with the figure its hold covers (review should-fix 6)", async () => {
        const plenty = setup(async () => json(200, REPLY), PREPAID, 50);
        await plenty.gateway.callJson(CHAT, REQUEST);
        expect(plenty.sentBody().max_tokens).toBe(UNCLAMPED_OUTPUT_TOKENS);
        expect(plenty.rows[0]!.input.meta).toMatchObject({ maxTokensClamped: { requested: null, sent: UNCLAMPED_OUTPUT_TOKENS } });

        const scarce = setup(async () => json(200, REPLY), PREPAID, 0.5);
        await scarce.gateway.callJson(CHAT, REQUEST);
        const sent = Number(scarce.sentBody().max_tokens);
        expect(sent).toBeGreaterThanOrEqual(256);
        expect(sent).toBeLessThan(UNCLAMPED_OUTPUT_TOKENS);
    });

    it("leaves a plain stream that names no max_tokens to the live meter when the credit reaches the unclamped figure", async () => {
        const { gateway, sentBody } = setup(async () => sse(longAnswer(1)), PREPAID, 50);
        await gateway.callStream(CHAT, { ...REQUEST, body: { ...REQUEST.body, stream: true } }, {}, {});
        // The meter stops a plain stream; only the clamp (when credit is short) sets max_tokens.
        expect(sentBody().max_tokens).toBeUndefined();
    });

    it("refuses a reasoning call whose minimum answer the credit cannot reach; the same call without reasoning goes, clamped", async () => {
        const reasoningBody = { ...REQUEST.body, stream: true, reasoning: { effort: "high" } };
        const scarce = setup(async () => sse(longAnswer(1)), PREPAID, 1);
        // 4096 tokens at 0.5 €/1k (plus markups) is more than the 1 € the account has.
        await expect(scarce.gateway.callStream(CHAT, { ...REQUEST, body: reasoningBody }, {}, {})).rejects.toMatchObject({ code: "CREDIT_INSUFFICIENT" });
        expect(scarce.transport.send).not.toHaveBeenCalled();
        expect(scarce.rows.map((row) => row.input.outcome)).toEqual(["rejected"]);
        expect(scarce.accounts.accounts.get("acc-1")).toMatchObject({ reservedMicro: 0n });

        const plain = setup(async () => sse(longAnswer(1)), PREPAID, 1);
        const result = await plain.gateway.callStream(CHAT, { ...REQUEST, body: { ...REQUEST.body, stream: true } }, {}, {});
        expect(result.kind).toBe("completed");
        const sent = Number(plain.sentBody().max_tokens);
        expect(sent).toBeGreaterThanOrEqual(256);
        expect(sent).toBeLessThan(4096);
    });

    it("grows the hold while a stream costing more than three steps is metered, and completes it", async () => {
        const { gateway, rows, accounts, actions } = setup(async () => sse(longAnswer(30)), PREPAID, 3);
        const answer: string[] = [];
        const result = await gateway.callStream(CHAT, { ...REQUEST, body: { ...REQUEST.body, stream: true } }, { answer: (text) => answer.push(text) }, {});
        expect(result.kind).toBe("completed");
        expect(answer.join("")).toHaveLength(6000);
        const charged = BigInt(rows[0]!.creditsMicro ?? 0);
        expect(charged).toBeGreaterThan(STEP * 3n);
        const [action] = [...actions.actions.values()];
        expect(action!.holdMicro).toBeGreaterThanOrEqual(STEP * 4n);
        expect(action!.status).toBe("closed");
        expect(accounts.accounts.get("acc-1")).toMatchObject({ balanceMicro: eur(3) - charged, reservedMicro: 0n });
    });

    it("stops a stream when the hold cannot grow: the partial is kept, the row says why, nothing is spent beyond the credit", async () => {
        const { gateway, rows, accounts } = setup(async () => sse(longAnswer(30)), PREPAID, 0.5);
        const answer: string[] = [];
        const result = await gateway.callStream(CHAT, { ...REQUEST, body: { ...REQUEST.body, stream: true } }, { answer: (text) => answer.push(text) }, {
            usageFallback: { kind: "estimate", messages: [{ role: "user", content: "hi" }] },
        });
        expect(result.kind).toBe("stopped");
        expect(result.budgetStop).toBe("credit");
        expect(result.content.length).toBeGreaterThan(0);
        expect(result.content.length).toBeLessThan(6000);
        expect(rows[0]!.input).toMatchObject({ outcome: "interrupted", charge: true, meta: expect.objectContaining({ stopReason: "budget", budgetLimit: "credit" }) });
        const state = accounts.accounts.get("acc-1")!;
        expect(state.balanceMicro).toBeGreaterThanOrEqual(0n);
        expect(state.reservedMicro).toBe(0n);
    });

    it("inside a run's step budget the narrower limit wins: the run's ceiling stops first", async () => {
        const { gateway } = setup(async () => sse(longAnswer(30)), PREPAID, 3);
        const budget = { remainingEur: 0.05, exhausted: false };
        const result = await runWithSpendBudget(budget, () => gateway.callStream(CHAT, { ...REQUEST, body: { ...REQUEST.body, stream: true } }, {}, { tokenPricePerM: { inputUsdPerM: 500, outputUsdPerM: 500 } }));
        expect(result.kind).toBe("stopped");
        expect(result.budgetStop).toBe("run-ceiling");
        expect(budget).toMatchObject({ exhausted: true, exhaustedBy: "ceiling" });
    });

    it("the credit stop inside a run marks its budget exhausted by credit", async () => {
        const { gateway } = setup(async () => sse(longAnswer(30)), PREPAID, 0.5);
        const budget = { remainingEur: 50, exhausted: false };
        const result = await runWithSpendBudget(budget, () => gateway.callStream(CHAT, { ...REQUEST, body: { ...REQUEST.body, stream: true } }, {}, {}));
        expect(result.budgetStop).toBe("credit");
        expect(budget).toMatchObject({ exhausted: true, exhaustedBy: "credit" });
    });

    it("the calls of one user action share one hold; the action closes when the action ends", async () => {
        const { gateway, actions, accounts, rows } = setup(async () => json(200, REPLY), PREPAID, 2);
        await runInCreditAction("vibe.prefill", async () => {
            await gateway.callJson(CHAT, REQUEST);
            await gateway.callJson(CHAT, REQUEST);
            expect([...actions.actions.values()].map((action) => action.status)).toEqual(["open"]);
        }, { actionId: "prefill-1" });
        const [action] = [...actions.actions.values()];
        expect(action).toMatchObject({ actionId: "prefill-1", feature: "vibe.prefill", status: "closed" });
        expect(rows.every((row) => row.input.creditActionId === "prefill-1")).toBe(true);
        const charged = rows.reduce((sum, row) => sum + BigInt(row.creditsMicro ?? 0), 0n);
        expect(action!.chargedMicro).toBe(charged);
        expect(accounts.accounts.get("acc-1")).toMatchObject({ balanceMicro: eur(2) - charged, reservedMicro: 0n });
    });

    it("an explicit reasoning off in the request wins over the catalogue's fact (review nit)", async () => {
        const reasoner = { ...CHAT, model: "vendor/reasoner" };
        const silent = setup(async () => sse(longAnswer(1)), PREPAID, 1);
        // The catalogue says the model reasons: the 4096-token minimum is beyond 1 €, refused.
        await expect(silent.gateway.callStream(reasoner, { ...REQUEST, body: { ...REQUEST.body, stream: true } }, {}, {})).rejects.toMatchObject({ code: "CREDIT_INSUFFICIENT" });

        const off = setup(async () => sse(longAnswer(1)), PREPAID, 1);
        const result = await off.gateway.callStream(reasoner, { ...REQUEST, body: { ...REQUEST.body, stream: true, reasoning: { enabled: false } } }, {}, {});
        expect(result.kind).toBe("completed");
        expect(Number(off.sentBody().max_tokens)).toBeGreaterThanOrEqual(256);
    });

    describe("a reasoning stream (review should-fix 5)", () => {
        const reasoningBody = { ...REQUEST.body, stream: true, max_tokens: 4096, reasoning: { effort: "high" } };

        it("holds its whole clamped cost before the request leaves: hidden reasoning tokens are covered", async () => {
            const credit = { held: 0n };
            const run = setup(async () => {
                credit.held = [...run.actions.actions.values()][0]!.holdMicro;
                return sse(longAnswer(1));
            }, PREPAID, 3);
            await run.gateway.callStream(CHAT, { ...REQUEST, body: reasoningBody }, {}, {});
            const promptTokens = Math.ceil(("hi".length) / 4);
            expect(credit.held).toBeGreaterThanOrEqual(ESTIMATE.costMicro(promptTokens, 4096));
        });

        it("a plain stream holds only what its first step needs", async () => {
            const credit = { held: 0n };
            const run = setup(async () => {
                credit.held = [...run.actions.actions.values()][0]!.holdMicro;
                return sse(longAnswer(1));
            }, PREPAID, 3);
            await run.gateway.callStream(CHAT, { ...REQUEST, body: { ...REQUEST.body, stream: true, max_tokens: 4096 } }, {}, {});
            expect(credit.held).toBe(STEP);
        });

        it("two concurrent reasoning streams cannot both count on the same free credit", async () => {
            const { gateway, transport } = setup(async () => sse(longAnswer(1)), PREPAID, 3);
            const outcomes = await runInCreditAction("generation", () => Promise.allSettled([1, 2].map(() =>
                gateway.callStream(CHAT, { ...REQUEST, body: reasoningBody }, {}, {}))));
            expect(outcomes.map((outcome) => outcome.status).sort()).toEqual(["fulfilled", "rejected"]);
            expect((outcomes.find((outcome) => outcome.status === "rejected") as PromiseRejectedResult).reason).toMatchObject({ code: "CREDIT_INSUFFICIENT" });
            expect(transport.send).toHaveBeenCalledTimes(1);
        });
    });

    describe("concurrent calls inside one action (review B2)", () => {
        const FALLBACK = { usageFallback: { kind: "estimate" as const, messages: [{ role: "user" as const, content: "hi" }] } };
        const charged = (rows: UsageAttemptRow[]) => rows.filter((row) => row.input.charge === true).reduce((sum, row) => sum + BigInt(row.creditsMicro ?? 0), 0n);

        it("three streams under Promise.all never spend beyond the balance by more than one call's margin", async () => {
            // Chunks of 10 tokens (about 0.006 € at this dear rate), as a provider streams them.
            const { gateway, rows, accounts } = setup(async () => sse(longAnswer(150, 40)), PREPAID, 0.5);
            const results = await runInCreditAction("generation", () => Promise.all([1, 2, 3].map(() =>
                gateway.callStream(CHAT, { ...REQUEST, body: { ...REQUEST.body, stream: true } }, {}, FALLBACK))));
            // Each stream alone would cost about 0.86 €: the credit stopped them together.
            expect(results.every((result) => result.kind === "stopped" && result.budgetStop === "credit")).toBe(true);
            expect(charged(rows)).toBeLessThanOrEqual(eur(0.5) + MARGIN);
            const state = accounts.accounts.get("acc-1")!;
            expect(state.balanceMicro).toBeGreaterThanOrEqual(-MARGIN);
            expect(state.reservedMicro).toBe(0n);
        });

        it("five streams with credit for all complete, and the hold grows for their sum", async () => {
            const { gateway, rows, accounts } = setup(async () => sse(longAnswer(4)), PREPAID, 5);
            const results = await runInCreditAction("generation", () => Promise.all([1, 2, 3, 4, 5].map(() =>
                gateway.callStream(CHAT, { ...REQUEST, body: { ...REQUEST.body, stream: true } }, {}, FALLBACK))));
            expect(results.map((result) => result.kind)).toEqual(["completed", "completed", "completed", "completed", "completed"]);
            expect(accounts.accounts.get("acc-1")).toMatchObject({ balanceMicro: eur(5) - charged(rows), reservedMicro: 0n });
        });

        it("concurrent images hold their prices together: only those the credit covers go", async () => {
            const { gateway, rows, transport, accounts } = setup(async () => json(200, { data: [{ url: "x" }] }), PREPAID, 0.3);
            const outcomes = await runInCreditAction("image.generate", () => Promise.allSettled([1, 2, 3, 4].map(() =>
                gateway.callJson(IMAGE, REQUEST, { pricing: { kind: "image", images: 1 } }))));
            const sent = transport.send.mock.calls.length;
            expect(outcomes.filter((outcome) => outcome.status === "fulfilled")).toHaveLength(sent);
            expect(sent).toBeLessThan(4);
            expect(charged(rows)).toBeLessThanOrEqual(eur(0.3));
            expect(accounts.accounts.get("acc-1")!.balanceMicro).toBeGreaterThanOrEqual(0n);
        });
    });
});
