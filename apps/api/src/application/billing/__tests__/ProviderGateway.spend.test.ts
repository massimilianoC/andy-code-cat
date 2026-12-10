/**
 * The spend gate inside the provider gateway (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9.3, §9.6):
 * refusals never reach the provider and write one zero-cost rejected row; rows carry `charge` per
 * the who-pays rules, only while the account is prepaid.
 */
import { describe, expect, it, vi } from "vitest";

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
import { priceCost } from "../../cost/CostTransactionService";
import { ResourceType } from "../../../domain/entities/CostTransaction";
import type { ProviderTransportResponse } from "../../../domain/billing/ports/ProviderTransport";
import type { UsageAttemptRow } from "../../../domain/billing/ports/UsageSink";

const RATES = { usdToEurRate: 0.9, platformMarkupPct: 0.1, infraCostPct: 0.05, textEurPer1kTokens: 0.005, imageEurPerAsset: 0.1, videoEurPerAsset: 0.2, version: 4 };

const CHAT: ProviderCallContext = { userId: "acc-1", projectId: "p-1", resourceType: ResourceType.LLM_CHAT, provider: "openrouter", model: "vendor/m" };
const IMAGE: ProviderCallContext = { userId: "acc-1", projectId: "p-1", resourceType: ResourceType.IMAGE_GEN, provider: "siliconflow", model: "black-forest-labs/FLUX.1-schnell" };
const REQUEST = { endpoint: "https://provider.test/v1/chat/completions", headers: {}, body: { model: "m", messages: [] } };

function json(status: number, body: unknown): ProviderTransportResponse {
    const text = JSON.stringify(body);
    return { status, ok: status >= 200 && status < 300, body: null, text: async () => text };
}

function brokenBody(): ProviderTransportResponse {
    return { status: 200, ok: true, body: null, text: async () => { throw new Error("socket hang up"); } };
}

function sse(chunks: string[], failAfter?: number): ProviderTransportResponse {
    const encoder = new TextEncoder();
    let index = 0;
    const body = new ReadableStream<Uint8Array>({
        pull(controller) {
            if (failAfter !== undefined && index >= failAfter) {
                controller.error(new Error("socket hang up"));
                return;
            }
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
const PAID_REPLY = { id: "gen-1", choices: [{ message: { content: "ok" }, finish_reason: "stop" }], usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150, cost: 0.001 } };

function spend(admission: Admission, prepaidNow = admission.admitted && admission.prepaid): SpendCheck & { admit: ReturnType<typeof vi.fn>; isPrepaidNow: ReturnType<typeof vi.fn> } {
    return { admit: vi.fn(async () => admission), isPrepaidNow: vi.fn(async () => prepaidNow) };
}

function setup(send: () => Promise<ProviderTransportResponse>, check: SpendCheck) {
    const rows: UsageAttemptRow[] = [];
    const transport = { send: vi.fn(send) };
    let n = 0;
    const gateway = new ProviderGatewayService({
        transport,
        sink: { write: async (row) => { rows.push(row); } },
        outbox: new MemoryUsageOutbox(),
        newId: () => `attempt-${++n}`,
        now: () => new Date("2026-12-10T10:00:00Z"),
        ledgerDeadlineMs: 3000,
        usageAccounting: false,
        price: (input) => priceCost(input, RATES),
        spend: check,
    });
    return { gateway, rows, transport };
}

const PREPAID: Admission = { admitted: true, prepaid: true };
const UNLIMITED: Admission = { admitted: true, prepaid: false };

describe("provider gateway: the spend gate", () => {
    it.each([
        ["rejected_blocked", "SPEND_BLOCKED", 403],
        ["rejected_balance", "CREDIT_EXHAUSTED", 402],
        ["rejected_check_failed", "SPEND_CHECK_FAILED", 503],
    ] as const)("refuses %s before the provider: one rejected row at zero cost, %s", async (reason, code, statusCode) => {
        const { gateway, rows, transport } = setup(async () => json(200, PAID_REPLY), spend({ admitted: false, reason }));
        const error = await gateway.callJson(CHAT, REQUEST).catch((caught: unknown) => caught);
        expect(error).toBeInstanceOf(SpendRefusedError);
        expect(error).toMatchObject({ code, statusCode });
        expect(transport.send).not.toHaveBeenCalled();
        expect(rows).toHaveLength(1);
        expect(rows[0]!.input).toMatchObject({ outcome: "rejected", charge: false, userId: "acc-1", meta: expect.objectContaining({ rejectionReason: reason }) });
        expect(rows[0]!.costBasis).toBe("none");
        expect(rows[0]!.totalEur).toBe(0);
    });

    it("refuses a streaming call the same way, without opening the stream", async () => {
        const { gateway, rows, transport } = setup(async () => sse([]), spend({ admitted: false, reason: "rejected_balance" }));
        await expect(gateway.callStream(CHAT, REQUEST, {})).rejects.toMatchObject({ code: "CREDIT_EXHAUSTED" });
        expect(transport.send).not.toHaveBeenCalled();
        expect(rows.map((row) => row.input.outcome)).toEqual(["rejected"]);
    });

    it("refuses when the check itself throws (fails closed)", async () => {
        const check: SpendCheck = { admit: async () => { throw new Error("mongo down"); }, isPrepaidNow: async () => false };
        const { gateway, transport } = setup(async () => json(200, PAID_REPLY), check);
        await expect(gateway.callJson(CHAT, REQUEST)).rejects.toMatchObject({ code: "SPEND_CHECK_FAILED" });
        expect(transport.send).not.toHaveBeenCalled();
    });

    it("admits the account that pays: the call's userId (the project, kiosk or run owner)", async () => {
        const check = spend(UNLIMITED);
        const { gateway } = setup(async () => json(200, PAID_REPLY), check);
        await gateway.callJson({ ...CHAT, userId: "kiosk-owner", actorUserId: "editor", kioskId: "kiosk-1" }, REQUEST);
        expect(check.admit).toHaveBeenCalledWith("kiosk-owner");
    });

    it("never charges an unlimited account; the row still carries its price and rate-card version", async () => {
        const check = spend(UNLIMITED);
        const { gateway, rows } = setup(async () => json(200, PAID_REPLY), check);
        await gateway.callJson(CHAT, REQUEST);
        expect(rows[0]!.input.charge).toBe(false);
        expect(rows[0]!.rateCardVersion).toBe(4);
        expect(rows[0]!.creditsMicro).toBeGreaterThan(0);
        expect(check.isPrepaidNow).not.toHaveBeenCalled();
    });

    it("charges a completed call of a prepaid account", async () => {
        const { gateway, rows } = setup(async () => json(200, PAID_REPLY), spend(PREPAID));
        await gateway.callJson(CHAT, REQUEST);
        expect(rows[0]!.input).toMatchObject({ outcome: "succeeded", charge: true });
    });

    it("does not charge a row once the account is no longer prepaid when it is written", async () => {
        const { gateway, rows } = setup(async () => json(200, PAID_REPLY), spend(PREPAID, false));
        await gateway.callJson(CHAT, REQUEST);
        expect(rows[0]!.input.charge).toBe(false);
    });

    describe("who pays", () => {
        it("a failure on the provider's side (non-2xx) is not charged", async () => {
            const { gateway, rows } = setup(async () => json(503, { error: "busy" }), spend(PREPAID));
            await gateway.callJson(CHAT, REQUEST);
            expect(rows[0]!.input).toMatchObject({ outcome: "failed", charge: false });
        });

        it("a retry Andy sends after a failure: the failed attempt is free, the answer is charged", async () => {
            let calls = 0;
            const { gateway, rows } = setup(async () => (++calls === 1 ? json(502, {}) : json(200, PAID_REPLY)), spend(PREPAID));
            const first = await gateway.callJson(CHAT, REQUEST);
            await gateway.callJson({ ...CHAT, retryOf: first.attemptId }, REQUEST);
            expect(rows.map((row) => [row.input.outcome, row.input.charge])).toEqual([["failed", false], ["succeeded", true]]);
        });

        it("a text stream broken by a read error is on Andy: not charged", async () => {
            const { gateway, rows } = setup(async () => sse([chunk({ choices: [{ delta: { content: "half" } }] })], 1), spend(PREPAID));
            const result = await gateway.callStream(CHAT, REQUEST, {}, { usageFallback: { kind: "estimate", messages: [{ role: "user", content: "hi" }] } });
            expect(result.kind).toBe("read-error");
            expect(rows[0]!.input).toMatchObject({ outcome: "interrupted", charge: false });
            expect(rows[0]!.totalEur).toBeGreaterThan(0);
        });

        it("a generation stopped mid-stream is charged for what it consumed", async () => {
            let stop = false;
            const { gateway, rows } = setup(async () => sse([
                chunk({ choices: [{ delta: { content: "a".repeat(400) } }] }),
                chunk({ choices: [{ delta: { content: "b".repeat(400) } }] }),
            ]), spend(PREPAID));
            const result = await gateway.callStream(CHAT, REQUEST, { answer: () => { stop = true; } }, {
                isStopped: () => stop,
                usageFallback: { kind: "estimate", messages: [{ role: "user", content: "hi" }] },
            });
            expect(result.kind).toBe("stopped");
            expect(rows[0]!.input).toMatchObject({ outcome: "interrupted", charge: true });
            expect(rows[0]!.totalEur).toBeGreaterThan(0);
        });

        it("an image the provider accepted that then failed is charged at the estimate", async () => {
            const { gateway, rows } = setup(async () => brokenBody(), spend(PREPAID));
            await expect(gateway.callJson(IMAGE, REQUEST, { pricing: { kind: "image", images: 1 } })).rejects.toThrow("socket hang up");
            expect(rows[0]!.input).toMatchObject({ outcome: "interrupted", charge: true });
            expect(["price-table", "estimate"]).toContain(rows[0]!.costBasis);
            expect(rows[0]!.totalEur).toBeGreaterThan(0);
        });

        it("a text body broken after a 2xx is not charged", async () => {
            const { gateway, rows } = setup(async () => brokenBody(), spend(PREPAID));
            await expect(gateway.callJson(CHAT, REQUEST, { pricing: { kind: "chat", usageFallback: { kind: "estimate", messages: [{ role: "user", content: "hi" }] } } })).rejects.toThrow();
            expect(rows[0]!.input).toMatchObject({ outcome: "interrupted", charge: false });
        });

        it("a row that priced nothing is never charged", async () => {
            const { gateway, rows } = setup(async () => json(200, { choices: [{ message: { content: "" } }], usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 } }), spend(PREPAID));
            await gateway.callJson(CHAT, REQUEST);
            expect(rows[0]!.costBasis).toBe("none");
            expect(rows[0]!.input.charge).toBe(false);
        });
    });
});
