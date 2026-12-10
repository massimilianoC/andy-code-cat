import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
    process.env.NODE_ENV = "test";
    process.env.JWT_ACCESS_SECRET ??= "test-access-secret-min-32-chars-!!xyz";
    process.env.JWT_REFRESH_SECRET ??= "test-refresh-secret-min-32-chars-!!xy";
    process.env.EXPORT_JWT_SECRET ??= "test-export-secret-min-32-chars-!!xyz";
    process.env.MONGODB_URI ??= "mongodb://127.0.0.1:27017/placeholder";
});
import {
    ProviderGatewayService,
    configureProviderGateway,
    providerGateway,
    type ProviderCallContext,
    type ProviderGatewayDeps,
} from "../ProviderGateway";
import { MemoryUsageOutbox } from "../MemoryUsageOutbox";
import { priceCost, type RecordCostInput } from "../../cost/CostTransactionService";
import { runWithCostAttribution } from "../../cost/costAttribution";
import type { SpendBudget } from "../../cost/spendBudget";
import { ResourceType } from "../../../domain/entities/CostTransaction";
import type { PlatformCostRates } from "../../../domain/entities/PlatformConfig";
import type { ProviderTransportRequest, ProviderTransportResponse } from "../../../domain/billing/ports/ProviderTransport";
import type { UsageAttemptRow, UsageSink } from "../../../domain/billing/ports/UsageSink";
import { testLedger, unlimitedSpend } from "../../../testing/providerGatewaySetup";

const RATES = {
    usdToEurRate: 0.9,
    platformMarkupPct: 0.1,
    infraCostPct: 0.05,
    textEurPer1kTokens: 0.005,
    imageEurPerAsset: 0.1,
    videoEurPerAsset: 0.2,
} as PlatformCostRates;

const price = (input: RecordCostInput) => priceCost(input, RATES);

const OPENROUTER: ProviderCallContext = {
    userId: "owner-1",
    projectId: "project-1",
    resourceType: ResourceType.LLM_CHAT,
    provider: "openrouter",
    model: "anthropic/claude-sonnet-4",
    sourceRef: { conversationId: "conv-1" },
    meta: { task: "test" },
};

const SILICONFLOW: ProviderCallContext = { ...OPENROUTER, provider: "siliconflow", model: "deepseek-ai/DeepSeek-V3" };

const REQUEST = { endpoint: "https://provider.test/v1/chat/completions", headers: { Authorization: "Bearer k" }, body: { model: "m", messages: [] } };

function jsonResponse(status: number, body: unknown): ProviderTransportResponse {
    const text = typeof body === "string" ? body : JSON.stringify(body);
    return { status, ok: status >= 200 && status < 300, body: null, text: async () => text };
}

function sseResponse(chunks: string[], options: { status?: number; failAfter?: number; error?: Error } = {}): ProviderTransportResponse {
    const encoder = new TextEncoder();
    let index = 0;
    const body = new ReadableStream<Uint8Array>({
        pull(controller) {
            if (options.failAfter !== undefined && index >= options.failAfter) {
                controller.error(options.error ?? new Error("socket hang up"));
                return;
            }
            if (index >= chunks.length) {
                controller.close();
                return;
            }
            controller.enqueue(encoder.encode(chunks[index++]));
        },
    });
    const status = options.status ?? 200;
    return { status, ok: status >= 200 && status < 300, body, text: async () => "" };
}

const sse = (payload: unknown) => `data: ${JSON.stringify(payload)}\n\n`;

function abortError(): Error {
    const error = new Error("This operation was aborted");
    error.name = "AbortError";
    return error;
}

function memorySink(): UsageSink & { rows: UsageAttemptRow[]; writes: number } {
    const sink = {
        rows: [] as UsageAttemptRow[],
        writes: 0,
        async write(row: UsageAttemptRow) {
            sink.writes += 1;
            if (!sink.rows.some((existing) => existing.input.attemptId === row.input.attemptId)) sink.rows.push(row);
        },
    };
    return sink;
}

function setup(send: (request: ProviderTransportRequest) => Promise<ProviderTransportResponse>, overrides: Partial<ProviderGatewayDeps> = {}) {
    const sink = memorySink();
    const outbox = new MemoryUsageOutbox();
    const sent: ProviderTransportRequest[] = [];
    let n = 0;
    const deps: ProviderGatewayDeps = {
        transport: { send: (request) => { sent.push(request); return send(request); } },
        sink,
        outbox,
        newId: () => `attempt-${++n}`,
        now: () => new Date("2026-12-10T10:00:00Z"),
        ledgerDeadlineMs: 3000,
        usageAccounting: false,
        price,
        spend: unlimitedSpend,
        ...overrides,
    };
    return { gateway: new ProviderGatewayService(deps), sink, outbox, sent, deps };
}

/** The single (or first) row, with the attempt's identity lifted from its input for matching. */
function first(rows: UsageAttemptRow[]) {
    const row = rows[0];
    if (!row) throw new Error("no ledger row written");
    const { attemptId, outcome, actionId, providerRequestId } = row.input;
    return { ...row, attemptId, outcome, actionId, providerRequestId };
}

const ZERO = { providerCostUsd: 0, providerCostEur: 0, infraCostEur: 0, platformMarkupEur: 0, totalEur: 0 };

afterEach(() => {
    vi.restoreAllMocks();
});

describe("ProviderGateway.callJson — the outcome table", () => {
    it("2xx with the provider's cost: succeeded, basis provider, priced as the cost service prices it", async () => {
        const { gateway, sink } = setup(async () => jsonResponse(200, {
            id: "gen-123",
            choices: [{ message: { content: "hello" }, finish_reason: "stop" }],
            usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150, cost: 0.002, completion_tokens_details: { reasoning_tokens: 20 } },
        }));

        const result = await gateway.callJson(OPENROUTER, REQUEST);

        expect(result.ok).toBe(true);
        expect(result.outcome).toBe("succeeded");
        expect(result.usage).toEqual({ promptTokens: 100, completionTokens: 50, totalTokens: 150 });
        expect(sink.rows).toHaveLength(1);
        const row = first(sink.rows);
        expect(row.input).toBe(result.priced.input);
        expect(row.attemptId).toBe("attempt-1");
        expect(row.actionId).toBe("attempt-1");
        expect(row.providerRequestId).toBe("gen-123");
        expect(row.costBasis).toBe("provider");
        expect(row.input.occurredAt).toEqual(new Date("2026-12-10T10:00:00Z"));
        const expected = price({ ...row.input });
        expect(row.totalEur).toBe(expected.totalEur);
        expect(row.providerCostUsd).toBe(0.002);
        expect(row.input).toMatchObject({
            userId: "owner-1",
            projectId: "project-1",
            resourceType: ResourceType.LLM_CHAT,
            resourceSubtype: "anthropic/claude-sonnet-4",
            providerCostUsd: 0.002,
            providerCostSource: "provider",
            units: { promptTokens: 100, completionTokens: 50, totalTokens: 150 },
            sourceRef: { conversationId: "conv-1" },
        });
        expect(row.input.meta).toEqual({
            provider: "openrouter",
            model: "anthropic/claude-sonnet-4",
            task: "test",
            streaming: false,
            httpStatus: 200,
            finishReason: "stop",
            reasoningTokens: 20,
        });
    });

    it("2xx from SiliconFlow without a cost: priced from the per-model table", async () => {
        const { gateway, sink } = setup(async () => jsonResponse(200, {
            choices: [{ message: { content: "x" } }],
            usage: { prompt_tokens: 1_000_000, completion_tokens: 0, total_tokens: 1_000_000 },
        }));
        await gateway.callJson(SILICONFLOW, REQUEST);
        expect(first(sink.rows).costBasis).toBe("price-table");
        expect(first(sink.rows).providerCostUsd).toBeCloseTo(0.25, 10);
    });

    it("2xx without usage and an estimate fallback: priced as an estimate, as today", async () => {
        const { gateway, sink } = setup(async () => jsonResponse(200, { choices: [{ message: { content: "x".repeat(400) } }] }));
        await gateway.callJson(OPENROUTER, REQUEST, {
            pricing: { kind: "chat", usageFallback: { kind: "estimate", messages: [{ role: "user", content: "y".repeat(400) }] } },
        });
        const row = first(sink.rows);
        expect(row.outcome).toBe("succeeded");
        expect(row.costBasis).toBe("estimate");
        expect(row.input.units?.totalTokens).toBeGreaterThan(0);
        expect(row.totalEur).toBeGreaterThan(0);
    });

    it("2xx, nothing priced, no usage reported: succeeded, basis unknown, zero amounts", async () => {
        const { gateway, sink } = setup(async () => jsonResponse(200, { choices: [{ message: { content: "" } }] }));
        await gateway.callJson(OPENROUTER, REQUEST);
        expect(first(sink.rows)).toMatchObject({ outcome: "succeeded", costBasis: "unknown", ...ZERO });
    });

    it("2xx, nothing priced, usage reported as 0: succeeded, basis none, zero amounts", async () => {
        const { gateway, sink } = setup(async () => jsonResponse(200, { choices: [], usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 } }));
        await gateway.callJson(OPENROUTER, REQUEST, { pricing: { kind: "chat", usageFallback: { kind: "zero" } } });
        expect(first(sink.rows)).toMatchObject({ outcome: "succeeded", costBasis: "none", ...ZERO });
    });

    it("non-2xx: failed, basis none, zero amounts — and the response passes through with ok:false", async () => {
        const { gateway, sink } = setup(async () => jsonResponse(429, { error: { message: "rate limited" } }));
        const result = await gateway.callJson(OPENROUTER, REQUEST);
        expect(result).toMatchObject({ ok: false, status: 429, outcome: "failed", json: { error: { message: "rate limited" } } });
        expect(result.text).toContain("rate limited");
        expect(first(sink.rows)).toMatchObject({ outcome: "failed", costBasis: "none", ...ZERO });
        expect(first(sink.rows).input.meta).toMatchObject({ httpStatus: 429, errorKind: "http", provider: "openrouter" });
    });

    it("non-2xx with a non-JSON body: json undefined, text kept", async () => {
        const { gateway } = setup(async () => jsonResponse(502, "<html>bad gateway</html>"));
        const result = await gateway.callJson(OPENROUTER, REQUEST);
        expect(result.json).toBeUndefined();
        expect(result.text).toBe("<html>bad gateway</html>");
    });

    it("network error before the response: failed/none row written, then the error is rethrown", async () => {
        const failure = new TypeError("fetch failed");
        const { gateway, sink } = setup(async () => { throw failure; });
        let rowsWhenThrown = -1;
        await gateway.callJson(OPENROUTER, REQUEST).catch((error) => {
            expect(error).toBe(failure);
            rowsWhenThrown = sink.rows.length;
        });
        expect(rowsWhenThrown).toBe(1);
        expect(first(sink.rows)).toMatchObject({ outcome: "failed", costBasis: "none", ...ZERO });
        expect(first(sink.rows).input.meta).toMatchObject({ errorKind: "network" });
    });

    it("abort or timeout before the response: interrupted/unknown row written, then the error is rethrown", async () => {
        const { gateway, sink } = setup(async () => { throw abortError(); });
        await expect(gateway.callJson(OPENROUTER, REQUEST)).rejects.toThrow("aborted");
        expect(first(sink.rows)).toMatchObject({ outcome: "interrupted", costBasis: "unknown", ...ZERO });

        const timeout = new Error("timed out");
        timeout.name = "TimeoutError";
        const second = setup(async () => { throw timeout; });
        await expect(second.gateway.callJson(OPENROUTER, REQUEST)).rejects.toBe(timeout);
        expect(first(second.sink.rows)).toMatchObject({ outcome: "interrupted", costBasis: "unknown" });
    });

    it("2xx whose body breaks off: interrupted, priced on the fallback, error rethrown", async () => {
        const broken: ProviderTransportResponse = { status: 200, ok: true, body: null, text: async () => { throw new Error("terminated"); } };
        const { gateway, sink } = setup(async () => broken);
        await expect(gateway.callJson(OPENROUTER, REQUEST, {
            pricing: { kind: "chat", usageFallback: { kind: "estimate", messages: [{ role: "user", content: "z".repeat(800) }] } },
        })).rejects.toThrow("terminated");
        expect(first(sink.rows)).toMatchObject({ outcome: "interrupted", costBasis: "estimate" });
        expect(first(sink.rows).input.meta).toMatchObject({ interrupted: true, errorKind: "read-error" });
    });

    it("image pricing: the per-image price table, units imageCount", async () => {
        const { gateway, sink } = setup(async () => jsonResponse(200, { id: "sf-1", data: [{ url: "https://cdn.test/i.png" }] }));
        await gateway.callJson(
            { ...SILICONFLOW, resourceType: ResourceType.IMAGE_GEN, model: "black-forest-labs/FLUX.1-schnell" },
            REQUEST,
            { pricing: { kind: "image", images: 1 }, describe: (json) => ({ imageCount: (json as { data: unknown[] }).data.length }) },
        );
        const row = first(sink.rows);
        expect(row).toMatchObject({ outcome: "succeeded", costBasis: "price-table", providerCostUsd: 0.0014, providerRequestId: "sf-1" });
        expect(row.input.units).toEqual({ imageCount: 1 });
        expect(row.input.meta).toMatchObject({ imageCount: 1, httpStatus: 200 });
    });
});

describe("ProviderGateway.recordRejection", () => {
    it("writes one rejected/none row at zero without calling the provider", async () => {
        const send = vi.fn();
        const { gateway, sink, outbox } = setup(send);
        await gateway.recordRejection(OPENROUTER, "kiosk cap reached");
        expect(send).not.toHaveBeenCalled();
        expect(first(sink.rows)).toMatchObject({ outcome: "rejected", costBasis: "none", ...ZERO });
        expect(first(sink.rows).input.meta).toMatchObject({ rejectionReason: "kiosk cap reached" });
        expect(outbox.markers.size).toBe(0);
    });
});

describe("ProviderGateway.callStream — the outcome table", () => {
    const chunks = [
        sse({ id: "gen-9", choices: [{ delta: { reasoning_content: "think " } }] }),
        sse({ id: "gen-9", choices: [{ delta: { content: "Hello " } }] }),
        sse({ id: "gen-9", choices: [{ delta: { content: "world" }, finish_reason: "stop" }] }),
        sse({ id: "gen-9", choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15, cost: "0.0004" } }),
        "data: [DONE]\n\n",
    ];

    it("completed: succeeded, the streamed cost (a string) is the provider's", async () => {
        const { gateway, sink } = setup(async () => sseResponse(chunks));
        const seen: string[] = [];
        let opened = false;
        const result = await gateway.callStream(OPENROUTER, REQUEST, {
            opened: () => { opened = true; },
            thinking: (c) => seen.push(`t:${c}`),
            answer: (c) => seen.push(`a:${c}`),
        });
        expect(opened).toBe(true);
        expect(seen).toEqual(["t:think ", "a:Hello ", "a:world"]);
        expect(result).toMatchObject({
            kind: "completed",
            outcome: "succeeded",
            content: "Hello world",
            thinking: "think ",
            finishReason: "stop",
            providerRequestId: "gen-9",
            usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        });
        const row = first(sink.rows);
        expect(row).toMatchObject({ outcome: "succeeded", costBasis: "provider", providerCostUsd: 0.0004, providerRequestId: "gen-9" });
        expect(row.input.meta).toMatchObject({ streaming: true, finishReason: "stop", httpStatus: 200 });
        expect(row.input.meta).not.toHaveProperty("interrupted");
    });

    it("stopped by the caller after data: interrupted, priced on partial usage or the fallback", async () => {
        let reads = 0;
        const { gateway, sink } = setup(async () => sseResponse(chunks));
        const result = await gateway.callStream(OPENROUTER, REQUEST, { answer: () => { reads += 1; } }, {
            isStopped: () => reads >= 1,
            usageFallback: { kind: "estimate", messages: [{ role: "user", content: "q".repeat(400) }] },
        });
        expect(result.kind).toBe("stopped");
        expect(result.outcome).toBe("interrupted");
        expect(result.content).toBe("Hello ");
        expect(first(sink.rows)).toMatchObject({ outcome: "interrupted", costBasis: "estimate" });
        expect(first(sink.rows).totalEur).toBeGreaterThan(0);
        expect(first(sink.rows).input.meta).toMatchObject({ interrupted: true, finishReason: "interrupted", streaming: true });
    });

    it("read error after data: kind read-error, interrupted, never throws", async () => {
        const { gateway, sink } = setup(async () => sseResponse(chunks, { failAfter: 2 }));
        const result = await gateway.callStream(SILICONFLOW, REQUEST, {}, { usageFallback: { kind: "zero" } });
        expect(result.kind).toBe("read-error");
        if (result.kind === "read-error") expect((result.error as Error).message).toBe("socket hang up");
        expect(result.content).toBe("Hello ");
        // No usage arrived and the fallback is zero: nothing can be priced.
        expect(first(sink.rows)).toMatchObject({ outcome: "interrupted", costBasis: "unknown", ...ZERO });
        expect(first(sink.rows).input.meta).toMatchObject({ errorKind: "read-error", interrupted: true });
    });

    it("abort mid-stream: kind stopped, interrupted", async () => {
        const { gateway, sink } = setup(async () => sseResponse(chunks, { failAfter: 3, error: abortError() }));
        const result = await gateway.callStream(OPENROUTER, REQUEST, {});
        expect(result.kind).toBe("stopped");
        expect(first(sink.rows).outcome).toBe("interrupted");
    });

    it("non-2xx: kind http-error with the body, failed/none", async () => {
        const response: ProviderTransportResponse = { status: 503, ok: false, body: null, text: async () => "overloaded" };
        const { gateway, sink } = setup(async () => response);
        const result = await gateway.callStream(OPENROUTER, REQUEST, {});
        expect(result).toMatchObject({ kind: "http-error", status: 503, errorBody: "overloaded", outcome: "failed" });
        expect(first(sink.rows)).toMatchObject({ outcome: "failed", costBasis: "none", ...ZERO });
    });

    it("abort before the response: kind aborted-before-response, interrupted/unknown", async () => {
        const controller = new AbortController();
        controller.abort();
        const { gateway, sink, sent } = setup(async (request) => {
            if (request.signal?.aborted) throw abortError();
            return sseResponse(chunks);
        });
        const result = await gateway.callStream(OPENROUTER, { ...REQUEST, signal: controller.signal }, {});
        expect(sent[0]!.signal?.aborted).toBe(true);
        expect(result.kind).toBe("aborted-before-response");
        expect(first(sink.rows)).toMatchObject({ outcome: "interrupted", costBasis: "unknown", ...ZERO });
    });

    it("connect timeout: the call is aborted and recorded as interrupted/unknown", async () => {
        const { gateway, sink } = setup((request) => new Promise((_, reject) => {
            request.signal?.addEventListener("abort", () => reject(abortError()));
        }));
        const result = await gateway.callStream(OPENROUTER, REQUEST, {}, { connectTimeoutMs: 5 });
        expect(result.kind).toBe("aborted-before-response");
        expect(first(sink.rows)).toMatchObject({ outcome: "interrupted", costBasis: "unknown" });
    });

    it("network error before the response: failed/none row written, then rethrown", async () => {
        const failure = new TypeError("fetch failed");
        const { gateway, sink } = setup(async () => { throw failure; });
        await expect(gateway.callStream(OPENROUTER, REQUEST, {})).rejects.toBe(failure);
        expect(first(sink.rows)).toMatchObject({ outcome: "failed", costBasis: "none" });
    });
});

describe("ProviderGateway — ledger write, spool and markers", () => {
    const ok = async () => jsonResponse(200, { choices: [{ message: { content: "x" } }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2, cost: 0.001 } });

    it("opens the marker before the call and settles it once the row is stored", async () => {
        let markersDuringCall: string[] = [];
        const outbox = new MemoryUsageOutbox();
        const { gateway, sink } = setup(async () => {
            markersDuringCall = [...outbox.markers.keys()];
            return ok();
        }, { outbox });
        await runWithCostAttribution({ kioskId: "kiosk-1", actorUserId: "editor-1" }, () => gateway.callJson(OPENROUTER, REQUEST));
        expect(markersDuringCall).toEqual(["attempt-1"]);
        expect(outbox.markers.size).toBe(0);
        expect(sink.rows).toHaveLength(1);
    });

    it("the marker carries the attempt's context, the attribution's kiosk and actor", async () => {
        const outbox = new MemoryUsageOutbox();
        let marker: unknown;
        const { gateway } = setup(async () => {
            marker = outbox.markers.get("attempt-1");
            return ok();
        }, { outbox });
        await runWithCostAttribution({ kioskId: "kiosk-1", actorUserId: "editor-1" }, () => gateway.callJson(OPENROUTER, REQUEST));
        expect(marker).toEqual({
            attemptId: "attempt-1",
            openedAt: new Date("2026-12-10T10:00:00Z"),
            deadlineAt: new Date("2026-12-10T11:00:00Z"),
            ctx: {
                userId: "owner-1",
                projectId: "project-1",
                actorUserId: "editor-1",
                kioskId: "kiosk-1",
                sourceRef: { conversationId: "conv-1" },
                actionId: "attempt-1",
                resourceType: ResourceType.LLM_CHAT,
                provider: "openrouter",
                model: "anthropic/claude-sonnet-4",
            },
        });
    });

    it("a marker that cannot be written does not stop the call (fail-open)", async () => {
        const outbox = new MemoryUsageOutbox();
        outbox.open = async () => { throw new Error("mongo down"); };
        vi.spyOn(console, "warn").mockImplementation(() => { });
        const { gateway, sink } = setup(ok, { outbox });
        const result = await gateway.callJson(OPENROUTER, REQUEST);
        expect(result.ok).toBe(true);
        expect(sink.rows).toHaveLength(1);
    });

    it("sink failure: the row goes to the spool, the marker is settled, a drain writes it", async () => {
        const outbox = new MemoryUsageOutbox();
        const sink = memorySink();
        let failing = true;
        const flaky: UsageSink = {
            async write(row) {
                if (failing) throw new Error("ledger unavailable");
                await sink.write(row);
            },
        };
        vi.spyOn(console, "error").mockImplementation(() => { });
        const { gateway } = setup(ok, { outbox, sink: flaky });
        const result = await gateway.callJson(OPENROUTER, REQUEST);
        expect(result.ok).toBe(true);
        expect([...outbox.spooled.keys()]).toEqual(["attempt-1"]);
        expect(outbox.markers.size).toBe(0);

        failing = false;
        expect(await gateway.drainSpool()).toBe(1);
        expect(sink.rows.map((row) => row.input.attemptId)).toEqual(["attempt-1"]);
        expect(outbox.spooled.size).toBe(0);
    });

    it("sink and spool both failing: the marker stays for the reconciler", async () => {
        const outbox = new MemoryUsageOutbox();
        outbox.spool = async () => { throw new Error("disk full"); };
        vi.spyOn(console, "error").mockImplementation(() => { });
        const { gateway } = setup(ok, { outbox, sink: { write: async () => { throw new Error("ledger unavailable"); } } });
        await gateway.callJson(OPENROUTER, REQUEST);
        expect([...outbox.markers.keys()]).toEqual(["attempt-1"]);
    });

    it("deadline: a slow ledger write is spooled after the deadline, then the late write and the replay make one row", async () => {
        const outbox = new MemoryUsageOutbox();
        const sink = memorySink();
        let releaseLate!: () => void;
        let firstWrite = true;
        const slow: UsageSink = {
            async write(row) {
                if (firstWrite) {
                    firstWrite = false;
                    await new Promise<void>((resolve) => { releaseLate = resolve; });
                }
                await sink.write(row);
            },
        };
        vi.spyOn(console, "warn").mockImplementation(() => { });
        const { gateway } = setup(ok, { outbox, sink: slow, ledgerDeadlineMs: 10 });
        const started = Date.now();
        const result = await gateway.callJson(OPENROUTER, REQUEST);
        expect(result.ok).toBe(true);
        expect(Date.now() - started).toBeLessThan(1000);
        expect(sink.rows).toHaveLength(0);
        expect(outbox.spooled.has("attempt-1")).toBe(true);
        expect(outbox.markers.size).toBe(0);

        releaseLate();
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(sink.rows).toHaveLength(1);

        expect(await gateway.drainSpool()).toBe(1);
        expect(sink.rows).toHaveLength(1);
        expect(sink.writes).toBe(2);
        expect(outbox.spooled.size).toBe(0);
    });

    it("duplicate write of the same attempt is absorbed by the sink: one row", async () => {
        const outbox = new MemoryUsageOutbox();
        const { gateway, sink } = setup(ok, { outbox });
        await gateway.callJson(OPENROUTER, REQUEST);
        await outbox.spool(first(sink.rows)!);
        await gateway.drainSpool();
        expect(sink.writes).toBe(2);
        expect(sink.rows).toHaveLength(1);
    });
});

describe("ProviderGateway — attribution and request body", () => {
    const ok = async () => jsonResponse(200, { choices: [{ message: { content: "x" } }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } });

    it("actionId: explicit, else the attribution's, else the attempt; retryOf goes to meta", async () => {
        const { gateway, sink } = setup(ok);
        await gateway.callJson({ ...OPENROUTER, actionId: "action-explicit", retryOf: "attempt-0" }, REQUEST);
        await runWithCostAttribution({ kioskId: "k", actionId: "action-als" } as Parameters<typeof runWithCostAttribution>[0], () => gateway.callJson(OPENROUTER, REQUEST));
        await gateway.callJson(OPENROUTER, REQUEST);
        expect(sink.rows.map((row) => row.input.actionId)).toEqual(["action-explicit", "action-als", "attempt-3"]);
        expect(first(sink.rows).input.meta).toMatchObject({ retryOf: "attempt-0" });
    });

    it("the flag adds usage:{include:true} for OpenRouter only, keeping what the body had", async () => {
        const on = setup(ok, { usageAccounting: true });
        await on.gateway.callJson(OPENROUTER, { ...REQUEST, body: { model: "m", usage: { foo: 1 } } });
        await on.gateway.callJson(SILICONFLOW, REQUEST);
        await on.gateway.callStream(OPENROUTER, REQUEST, {}).catch(() => undefined);
        expect(JSON.parse(on.sent[0]!.body)).toEqual({ model: "m", usage: { foo: 1, include: true } });
        expect(JSON.parse(on.sent[1]!.body)).toEqual(REQUEST.body);
        expect(JSON.parse(on.sent[2]!.body).usage).toEqual({ include: true });

        const off = setup(ok);
        await off.gateway.callJson(OPENROUTER, REQUEST);
        expect(JSON.parse(off.sent[0]!.body)).toEqual(REQUEST.body);
        expect(on.sent[0]!.endpoint).toBe(REQUEST.endpoint);
        expect(on.sent[0]!.headers).toEqual(REQUEST.headers);
    });
});

describe("providerGateway() in a unit test file", () => {
    it("sends through globalThis.fetch at call time and writes to the in-memory test ledger", async () => {
        const fetchStub = vi.fn(async () => new Response(JSON.stringify({
            choices: [{ message: { content: "ok" } }],
            usage: { prompt_tokens: 3, completion_tokens: 4, total_tokens: 7, cost: 0.01 },
        }), { status: 200 }));
        vi.stubGlobal("fetch", fetchStub);
        try {
            configureProviderGateway({ price });
            const result = await providerGateway().callJson(OPENROUTER, REQUEST);
            expect(fetchStub).toHaveBeenCalledOnce();
            expect(result.ok).toBe(true);
            expect(testLedger.rows).toHaveLength(1);
            expect(first(testLedger.rows)).toMatchObject({ attemptId: result.attemptId, costBasis: "provider", providerCostUsd: 0.01 });
        } finally {
            vi.unstubAllGlobals();
        }
    });
});

describe("ProviderGateway.callStream — the live meter and a budget", () => {
    // 40 characters = 10 output tokens; at 1000 USD per million that is 0.01 USD (about 0.0104 EUR priced by the rate card).
    const piece = "x".repeat(40);
    const pieces = Array.from({ length: 10 }, () => sse({ id: "gen-b", choices: [{ delta: { content: piece } }] }));
    const stream = [...pieces, sse({ id: "gen-b", choices: [{ delta: {}, finish_reason: "stop" }] }), "data: [DONE]\n\n"];
    const tokenPricePerM = { inputUsdPerM: 0, outputUsdPerM: 1000 };
    const fallback = { kind: "estimate" as const, messages: [{ role: "user" as const, content: "q".repeat(40) }] };

    it("stops the stream when the running cost comes within the margin of the budget: stopped, one interrupted row, stopReason budget, priced on the partial", async () => {
        const { gateway, sink } = setup(async () => sseResponse(stream));
        const budget: SpendBudget = { remainingEur: 0.05 };
        const received: string[] = [];
        const result = await gateway.callStream(OPENROUTER, REQUEST, { answer: (c) => received.push(c) }, {
            budget, tokenPricePerM, usageFallback: fallback,
        });

        // 0.05 - 0.02 margin = 0.03: the third piece (about 0.0312 EUR) trips it.
        expect(result.kind).toBe("stopped");
        expect(result.outcome).toBe("interrupted");
        expect(received).toHaveLength(3);
        expect(result.content).toBe(piece.repeat(3));
        expect(sink.rows).toHaveLength(1);
        const row = first(sink.rows);
        expect(row).toMatchObject({ outcome: "interrupted", costBasis: "estimate" });
        expect(row.totalEur).toBeGreaterThan(0);
        expect(row.input.meta).toMatchObject({ interrupted: true, stopReason: "budget", finishReason: "interrupted", streaming: true });
        // The row is the budget's debit, and the budget knows it stopped the call.
        expect(budget.exhausted).toBe(true);
        expect(budget.remainingEur).toBeCloseTo(0.05 - row.totalEur, 9);
    });

    it("reads the ambient budget of the work in progress", async () => {
        const { runWithSpendBudget } = await import("../../cost/spendBudget");
        const { gateway, sink } = setup(async () => sseResponse(stream));
        const budget: SpendBudget = { remainingEur: 0.05 };
        const result = await runWithSpendBudget(budget, () => gateway.callStream(OPENROUTER, REQUEST, {}, { tokenPricePerM, usageFallback: fallback }));
        expect(result.kind).toBe("stopped");
        expect(first(sink.rows).input.meta).toMatchObject({ stopReason: "budget" });
    });

    it("a stream that stays under the budget completes as ever and the row is debited", async () => {
        const { gateway, sink } = setup(async () => sseResponse(stream));
        const budget: SpendBudget = { remainingEur: 10 };
        const result = await gateway.callStream(OPENROUTER, REQUEST, {}, { budget, tokenPricePerM, usageFallback: fallback });
        expect(result.kind).toBe("completed");
        expect(first(sink.rows).input.meta).not.toHaveProperty("stopReason");
        expect(budget).not.toHaveProperty("exhausted");
        expect(budget.remainingEur).toBeCloseTo(10 - first(sink.rows).totalEur, 9);
    });

    it("the caller's own stop wins over the budget: no stopReason", async () => {
        const { gateway, sink } = setup(async () => sseResponse(stream));
        const budget: SpendBudget = { remainingEur: 0.05 };
        const result = await gateway.callStream(OPENROUTER, REQUEST, {}, { budget, tokenPricePerM, isStopped: () => true, usageFallback: fallback });
        expect(result.kind).toBe("stopped");
        expect(first(sink.rows).input.meta).not.toHaveProperty("stopReason");
        expect(budget).not.toHaveProperty("exhausted");
    });

    it("SiliconFlow is metered from the price table without a catalog price", async () => {
        // DeepSeek-V3: 1.00 USD per million output tokens: 400k characters of output cost about 0.1 USD.
        const big = Array.from({ length: 40 }, () => sse({ choices: [{ delta: { content: "y".repeat(10_000) } }] }));
        const { gateway, sink } = setup(async () => sseResponse(big));
        const result = await gateway.callStream(SILICONFLOW, REQUEST, {}, { budget: { remainingEur: 0.05 }, usageFallback: fallback });
        expect(result.kind).toBe("stopped");
        expect(first(sink.rows).input.meta).toMatchObject({ stopReason: "budget" });
        // Stopped within the margin: the partial costs less than the budget.
        expect(first(sink.rows).totalEur).toBeLessThan(0.05);
    });

    it("a model with no known per-token price: the meter is inactive, the stream completes and the row says so", async () => {
        const { gateway, sink } = setup(async () => sseResponse(stream));
        const budget: SpendBudget = { remainingEur: 0.0001 };
        const result = await gateway.callStream(OPENROUTER, REQUEST, {}, { budget, usageFallback: fallback });
        expect(result.kind).toBe("completed");
        expect(first(sink.rows).input.meta).toMatchObject({ meterInactive: expect.any(String) });
        expect(budget).not.toHaveProperty("exhausted");
    });

    it("without a budget nothing is metered: the same stream completes and the meta is untouched", async () => {
        const { gateway, sink } = setup(async () => sseResponse(stream));
        const result = await gateway.callStream(OPENROUTER, REQUEST, {}, { tokenPricePerM, usageFallback: fallback });
        expect(result.kind).toBe("completed");
        const meta = first(sink.rows).input.meta as Record<string, unknown>;
        expect(meta).not.toHaveProperty("stopReason");
        expect(meta).not.toHaveProperty("meterInactive");
    });
});
