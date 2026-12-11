/**
 * Characterisation tests for the generation core of
 *   POST /v1/projects/:projectId/llm/chat-preview
 *   POST /v1/projects/:projectId/llm/chat-preview/stream
 *
 * Written BEFORE the core was extracted into the `GenerateArtifact` use case
 * (docs/specs/BACKGROUND_RUNS.md §3.1, Phase 0) so the extraction can be proven to change nothing
 * the client or the journal can observe: the response body, the SSE event sequence, the journal
 * row, the cost ledger entry, the interrupted path and the error codes.
 *
 * Only the provider's own `/chat/completions` call is stubbed; every other fetch (catalog
 * discovery) passes through, as in llmRoutesJournalCorrelation.e2e.test.ts.
 */

import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import jwt from "jsonwebtoken";
import { ObjectId } from "mongodb";
import type { Express } from "express";
import type { AddressInfo } from "net";
import type { Server } from "http";

const TEST_JWT_ACCESS_SECRET = "test-access-secret-min-32-chars-!!xyz";
const TEST_JWT_REFRESH_SECRET = "test-refresh-secret-min-32-chars-!!xy";

process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = TEST_JWT_ACCESS_SECRET;
process.env.JWT_REFRESH_SECRET = TEST_JWT_REFRESH_SECRET;
process.env.EXPORT_JWT_SECRET = "test-export-secret-min-32-chars-!!xyz";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/placeholder";
process.env.SILICONFLOW_API_KEY = "test-siliconflow-key";

function signToken(userId: string, roles: string[] = ["user"]): string {
    return jwt.sign({ sub: userId, roles }, TEST_JWT_ACCESS_SECRET, { expiresIn: "1h" });
}

const STRUCTURED_REPLY = {
    chat: {
        summary: "Ho creato una landing page per il forno.",
        bullets: ["Hero con call to action", "Sezione prodotti"],
        nextActions: ["Aggiungi le foto"],
    },
    artifacts: {
        html: "<main><section class=\"hero\"><h1>Forno Rossi</h1><p>Pane fresco ogni mattina.</p></section></main>",
        css: ".hero { padding: 2rem; }",
        js: "",
    },
};
const STRUCTURED_TEXT = JSON.stringify(STRUCTURED_REPLY);

let mongod: MongoMemoryServer;
let app: Express;
let ownerUserId: string;
let otherUserId: string;
let projectId: string;
let realFetch: typeof fetch;

function urlOf(input: unknown): string {
    return typeof input === "string" ? input : String((input as { url?: string })?.url ?? input);
}

function stubProvider(handler: (init: RequestInit | undefined) => Response | Promise<Response>) {
    return vi.spyOn(global, "fetch").mockImplementation(async (input: unknown, init?: unknown) => {
        if (urlOf(input).endsWith("/chat/completions")) {
            return handler(init as RequestInit | undefined);
        }
        return realFetch(input as never, init as never);
    });
}

function jsonProviderReply(content: string, finishReason = "stop") {
    return new Response(JSON.stringify({
        choices: [{ message: { content }, finish_reason: finishReason }],
        usage: { prompt_tokens: 1200, completion_tokens: 300, total_tokens: 1500 },
    }), { status: 200, headers: { "Content-Type": "application/json" } });
}

function sseProviderReply(content: string, thinking = "Penso alla struttura.") {
    const encoder = new TextEncoder();
    const chunks = [
        { choices: [{ delta: { reasoning_content: thinking } }] },
        { choices: [{ delta: { content: content.slice(0, 40) } }] },
        { choices: [{ delta: { content: content.slice(40) }, finish_reason: "stop" }] },
        { choices: [], usage: { prompt_tokens: 1200, completion_tokens: 300, total_tokens: 1500 } },
    ];
    const body = new ReadableStream<Uint8Array>({
        start(controller) {
            for (const chunk of chunks) controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`));
            controller.enqueue(encoder.encode("data: [DONE]\n\n"));
            controller.close();
        },
    });
    return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

function parseSse(text: string): Array<Record<string, unknown>> {
    return text
        .split("\n\n")
        .map((block) => block.trim())
        .filter((block) => block.startsWith("data:"))
        .map((block) => JSON.parse(block.slice(5).trim()) as Record<string, unknown>);
}

/** Strip the values that legitimately differ between two runs of the same request. */
function stable(result: Record<string, unknown>) {
    const { durationMs, promptExecutionId, ...rest } = result;
    expect(typeof durationMs).toBe("number");
    expect(typeof promptExecutionId).toBe("string");
    // The project id is generated per run and appears inside promptConfigId.
    return JSON.parse(JSON.stringify(rest).split(projectId).join("<projectId>")) as Record<string, unknown>;
}

async function db() {
    const { getDb } = await import("../../../../infra/db/mongo");
    return getDb();
}

/** The ledger rows of the generation journalled under `idempotencyKey`. */
async function ledgerRowsOf(idempotencyKey: string) {
    const database = await db();
    const { CostTransactionService } = await import("../../../../application/cost/CostTransactionService");
    await CostTransactionService.instance.flush();
    const journal = await database.collection("prompt_execution_logs").findOne({ idempotencyKey });
    expect(journal).toBeTruthy();
    return database.collection("cost_transactions")
        .find({ "sourceRef.promptExecutionLogId": String(journal!._id) })
        .toArray();
}

/**
 * The part of a ledger row that customer totals and statements are made of, as the generation
 * wrote it before the provider gateway (C0): pinned so the migration provably keeps it.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function ledgerShape(tx: Record<string, any>) {
    return {
        resourceType: tx.resourceType,
        resourceSubtype: tx.resourceSubtype,
        units: tx.units,
        providerCostUsd: tx.providerCostUsd,
        costBasis: tx.costBasis,
        totalEur: tx.totalEur,
        sourceRefKeys: Object.keys(tx.sourceRef ?? {}).sort(),
        meta: {
            provider: tx.meta?.provider,
            model: tx.meta?.model,
            finishReason: tx.meta?.finishReason,
            isFocusedMode: tx.meta?.isFocusedMode,
            streaming: tx.meta?.streaming,
            interrupted: tx.meta?.interrupted,
        },
        status: tx.status,
    };
}

/** A provider attempt's identity and end (C0): one row per attempt, stored under its attempt id. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function attemptOf(tx: Record<string, any>) {
    return {
        outcome: tx.outcome,
        costBasis: tx.costBasis,
        totalEur: tx.totalEur,
        storedUnderAttemptId: typeof tx.attemptId === "string" && String(tx._id) === tx.attemptId,
    };
}

/** The rows of the provider attempts this project made after `since`. */
async function attemptRowsSince(since: Date) {
    const database = await db();
    const { CostTransactionService } = await import("../../../../application/cost/CostTransactionService");
    await CostTransactionService.instance.flush();
    return database.collection("cost_transactions").find({ projectId, createdAt: { $gt: since } }).toArray();
}

function sseStreamOf(chunks: unknown[]) {
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
        start(controller) {
            for (const chunk of chunks) controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`));
            controller.enqueue(encoder.encode("data: [DONE]\n\n"));
            controller.close();
        },
    });
    return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

async function streamRequest(payload: Record<string, unknown>) {
    return request(app)
        .post(`/v1/projects/${projectId}/llm/chat-preview/stream`)
        .set("Authorization", `Bearer ${signToken(ownerUserId)}`)
        .set("x-project-id", projectId)
        .send(payload)
        .buffer(true)
        .parse((response, callback) => {
            let data = "";
            response.on("data", (chunk: Buffer) => { data += chunk.toString(); });
            response.on("end", () => callback(null, data));
        });
}

describe("chat-preview generation core — characterisation", () => {
    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        process.env.MONGODB_URI = mongod.getUri();
        const { createApp } = await import("../../../../app");
        app = createApp();
        const database = await db();

        const ownerOid = new ObjectId();
        const otherOid = new ObjectId();
        const projectOid = new ObjectId();
        await database.collection("users").insertMany([
            { _id: ownerOid, email: "char-owner@example.com", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["user"], createdAt: new Date() },
            { _id: otherOid, email: "char-other@example.com", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["user"], createdAt: new Date() },
        ]);
        await database.collection("projects").insertOne({
            _id: projectOid,
            ownerUserId: ownerOid,
            name: "Characterisation project",
            presetId: "landing",
            createdAt: new Date(),
        });
        ownerUserId = ownerOid.toHexString();
        otherUserId = otherOid.toHexString();
        projectId = projectOid.toHexString();
        realFetch = global.fetch;
    }, 60_000);

    afterEach(() => {
        vi.restoreAllMocks();
    });

    afterAll(async () => {
        const database = await db();
        await database.client.close(true);
        await mongod.stop();
    });

    it("403 for a project the caller does not own, before any provider call", async () => {
        const spy = stubProvider(() => jsonProviderReply(STRUCTURED_TEXT));
        const res = await request(app)
            .post(`/v1/projects/${projectId}/llm/chat-preview`)
            .set("Authorization", `Bearer ${signToken(otherUserId)}`)
            .set("x-project-id", projectId)
            .send({ message: "Una landing" });
        expect(res.status).toBe(403);
        expect(spy.mock.calls.filter(([input]) => urlOf(input).endsWith("/chat/completions"))).toHaveLength(0);
    });

    it("400 for an invalid body", async () => {
        const res = await request(app)
            .post(`/v1/projects/${projectId}/llm/chat-preview`)
            .set("Authorization", `Bearer ${signToken(ownerUserId)}`)
            .set("x-project-id", projectId)
            .send({ message: "" });
        expect(res.status).toBe(400);
    });

    it("non-stream: result, journal row, cost ledger and execution log", async () => {
        let providerBody: Record<string, unknown> | undefined;
        stubProvider((init) => {
            providerBody = JSON.parse(String(init?.body ?? "{}"));
            return jsonProviderReply(STRUCTURED_TEXT);
        });
        const res = await request(app)
            .post(`/v1/projects/${projectId}/llm/chat-preview`)
            .set("Authorization", `Bearer ${signToken(ownerUserId)}`)
            .set("x-project-id", projectId)
            .send({ message: "Una landing per un forno", idempotencyKey: "char-single-1", temperature: 0.4 });

        expect(res.status).toBe(200);
        expect(providerBody?.stream).toBeUndefined();
        expect(providerBody?.temperature).toBe(0.4);
        expect(Array.isArray(providerBody?.messages)).toBe(true);

        const body = res.body as Record<string, unknown>;
        expect(body.structuredParseValid).toBe(true);
        expect(body.finishReason).toBe("stop");
        expect(body.usage).toEqual({ promptTokens: 1200, completionTokens: 300, totalTokens: 1500 });
        expect((body.structured as { artifacts: { html: string } }).artifacts.html).toContain("Forno Rossi");
        expect(stable(body)).toMatchSnapshot();

        const database = await db();
        const row = await database.collection("prompt_execution_logs").findOne({ idempotencyKey: "char-single-1" });
        expect(row?.status).toBe("succeeded");
        expect(row?.taskKey).toBe("chat");
        expect(row?.pipelineStage).toBe("generate");
        expect(row?.rawResponse).toBe(STRUCTURED_TEXT);
        expect(row?.reasoningTrace).toBeUndefined();
        expect(String(row?._id)).toBe(body.promptExecutionId);

        // The ledger write is fire-and-forget: give it a moment.
        await vi.waitFor(async () => {
            const tx = await database.collection("cost_transactions").findOne({ projectId, "meta.streaming": false });
            expect(tx?.resourceType).toBe("llm.chat");
        }, { timeout: 10_000 });
    });

    it("non-stream: a duplicate idempotency key is refused with 409 and no second provider call", async () => {
        const spy = stubProvider(() => jsonProviderReply(STRUCTURED_TEXT));
        const res = await request(app)
            .post(`/v1/projects/${projectId}/llm/chat-preview`)
            .set("Authorization", `Bearer ${signToken(ownerUserId)}`)
            .set("x-project-id", projectId)
            .send({ message: "Una landing per un forno", idempotencyKey: "char-single-1" });
        expect(res.status).toBe(409);
        expect(res.body.code).toBe("DUPLICATE_REQUEST");
        expect(spy.mock.calls.filter(([input]) => urlOf(input).endsWith("/chat/completions"))).toHaveLength(0);
    });

    it("non-stream: provider failure is 502 LLM_PROVIDER_REQUEST_FAILED and the journal row is failed", async () => {
        stubProvider(() => new Response(JSON.stringify({ error: "boom" }), { status: 500, headers: { "Content-Type": "application/json" } }));
        const res = await request(app)
            .post(`/v1/projects/${projectId}/llm/chat-preview`)
            .set("Authorization", `Bearer ${signToken(ownerUserId)}`)
            .set("x-project-id", projectId)
            .send({ message: "Una landing", idempotencyKey: "char-single-fail" });
        expect(res.status).toBe(502);
        expect(res.body.code).toBe("LLM_PROVIDER_REQUEST_FAILED");
        const database = await db();
        await vi.waitFor(async () => {
            const row = await database.collection("prompt_execution_logs").findOne({ idempotencyKey: "char-single-fail" });
            expect(row?.status).toBe("failed");
        }, { timeout: 10_000 });
    });

    it("non-stream: an empty provider reply is 502 LLM_PROVIDER_EMPTY_RESPONSE", async () => {
        stubProvider(() => jsonProviderReply(""));
        const res = await request(app)
            .post(`/v1/projects/${projectId}/llm/chat-preview`)
            .set("Authorization", `Bearer ${signToken(ownerUserId)}`)
            .set("x-project-id", projectId)
            .send({ message: "Una landing" });
        expect(res.status).toBe(502);
        expect(res.body.code).toBe("LLM_PROVIDER_EMPTY_RESPONSE");
    });

    it("non-stream: an unparseable reply is a parse failure, not an artifact", async () => {
        stubProvider(() => jsonProviderReply("Mi dispiace, non posso."));
        const res = await request(app)
            .post(`/v1/projects/${projectId}/llm/chat-preview`)
            .set("Authorization", `Bearer ${signToken(ownerUserId)}`)
            .set("x-project-id", projectId)
            .send({ message: "Una landing" });
        expect(res.status).toBe(200);
        expect(res.body.structuredParseValid).toBe(false);
        expect(res.body.generationParseError).toBe(true);
        expect(stable(res.body)).toMatchSnapshot();
    });

    it("stream: SSE sequence thinking → answer → done, same result as the single call", async () => {
        let providerBody: Record<string, unknown> | undefined;
        stubProvider((init) => {
            providerBody = JSON.parse(String(init?.body ?? "{}"));
            return sseProviderReply(STRUCTURED_TEXT);
        });
        const res = await request(app)
            .post(`/v1/projects/${projectId}/llm/chat-preview/stream`)
            .set("Authorization", `Bearer ${signToken(ownerUserId)}`)
            .set("x-project-id", projectId)
            .send({ message: "Una landing per un forno", idempotencyKey: "char-stream-1", temperature: 0.4 })
            .buffer(true)
            .parse((response, callback) => {
                let data = "";
                response.on("data", (chunk: Buffer) => { data += chunk.toString(); });
                response.on("end", () => callback(null, data));
            });

        expect(res.status).toBe(200);
        expect(res.headers["content-type"]).toContain("text/event-stream");
        expect(providerBody?.stream).toBe(true);
        const events = parseSse(res.body as string);
        expect(events.map((event) => event.type)).toEqual(["thinking", "answer", "answer", "media_progress", "done"]);
        expect(events[0]).toEqual({ type: "thinking", content: "Penso alla struttura." });
        expect(events.slice(1, 3).map((event) => event.content).join("")).toBe(STRUCTURED_TEXT);

        expect(events[3]).toMatchSnapshot();
        const result = events[4]!.result as Record<string, unknown>;
        expect(result.structuredParseValid).toBe(true);
        expect(result.usage).toEqual({ promptTokens: 1200, completionTokens: 300, totalTokens: 1500 });
        expect(stable(result)).toMatchSnapshot();

        const database = await db();
        const row = await database.collection("prompt_execution_logs").findOne({ idempotencyKey: "char-stream-1" });
        expect(row?.status).toBe("succeeded");
        expect(row?.rawResponse).toBe(STRUCTURED_TEXT);
        expect(row?.reasoningTrace).toBeNull();
        await vi.waitFor(async () => {
            const tx = await database.collection("cost_transactions").findOne({ projectId, "meta.streaming": true });
            expect(tx?.resourceType).toBe("llm.chat");
        }, { timeout: 10_000 });
    });

    it("stream: a provider 429 before the stream starts is a plain HTTP 429", async () => {
        stubProvider(() => new Response("rate limited", { status: 429 }));
        const res = await request(app)
            .post(`/v1/projects/${projectId}/llm/chat-preview/stream`)
            .set("Authorization", `Bearer ${signToken(ownerUserId)}`)
            .set("x-project-id", projectId)
            .send({ message: "Una landing", idempotencyKey: "char-stream-429" });
        expect(res.status).toBe(429);
        expect(res.body.code).toBe("LLM_PROVIDER_RATE_LIMIT");
        const database = await db();
        await vi.waitFor(async () => {
            const row = await database.collection("prompt_execution_logs").findOne({ idempotencyKey: "char-stream-429" });
            expect(row?.status).toBe("failed");
        }, { timeout: 10_000 });
    });

    it("stream: a truncated call keeps the reasoning trace", async () => {
        stubProvider(() => {
            const encoder = new TextEncoder();
            const body = new ReadableStream<Uint8Array>({
                start(controller) {
                    controller.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: "Ragiono a lungo." } }] })}\n\n`));
                    controller.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: STRUCTURED_TEXT }, finish_reason: "length" }] })}\n\n`));
                    controller.close();
                },
            });
            return new Response(body, { status: 200 });
        });
        const res = await request(app)
            .post(`/v1/projects/${projectId}/llm/chat-preview/stream`)
            .set("Authorization", `Bearer ${signToken(ownerUserId)}`)
            .set("x-project-id", projectId)
            .send({ message: "Una landing", idempotencyKey: "char-stream-length" })
            .buffer(true)
            .parse((response, callback) => {
                let data = "";
                response.on("data", (chunk: Buffer) => { data += chunk.toString(); });
                response.on("end", () => callback(null, data));
            });
        const events = parseSse(res.body as string);
        expect(events.at(-1)?.type).toBe("done");
        const database = await db();
        const row = await database.collection("prompt_execution_logs").findOne({ idempotencyKey: "char-stream-length" });
        expect(row?.finishReason).toBe("length");
        expect(row?.reasoningTrace).toBe("Ragiono a lungo.");
    });

    it("stream: a client that disconnects mid-stream aborts the provider call and leaves an interrupted row", async () => {
        let providerSignal: AbortSignal | undefined;
        stubProvider((init) => {
            providerSignal = init?.signal ?? undefined;
            const encoder = new TextEncoder();
            const body = new ReadableStream<Uint8Array>({
                start(controller) {
                    controller.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: "Inizio." } }] })}\n\n`));
                    controller.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: "{\"chat\":" } }] })}\n\n`));
                    // never closes: only an abort ends this body
                    providerSignal?.addEventListener("abort", () => {
                        controller.error(Object.assign(new Error("aborted"), { name: "AbortError" }));
                    });
                },
            });
            return new Response(body, { status: 200 });
        });

        // 127.0.0.1, never the wildcard: no port shared with another worker's server (loopbackListenSetup.ts).
        const server: Server = await new Promise<Server>((resolve) => { const listening = app.listen(0, "127.0.0.1", () => resolve(listening)); });
        try {
            const port = (server.address() as AddressInfo).port;
            const client = new AbortController();
            const response = await realFetch(`http://127.0.0.1:${port}/v1/projects/${projectId}/llm/chat-preview/stream`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${signToken(ownerUserId)}`,
                    "x-project-id": projectId,
                },
                body: JSON.stringify({ message: "Una landing", idempotencyKey: "char-stream-abort" }),
                signal: client.signal,
            });
            expect(response.status).toBe(200);
            const reader = response.body!.getReader();
            await reader.read();
            client.abort();
            await reader.cancel().catch(() => undefined);

            await vi.waitFor(() => expect(providerSignal?.aborted).toBe(true), { timeout: 10_000 });
            const database = await db();
            await vi.waitFor(async () => {
                const row = await database.collection("prompt_execution_logs").findOne({ idempotencyKey: "char-stream-abort" });
                expect(row?.status).toBe("failed");
                expect(row?.finishReason).toBe("interrupted");
                expect(row?.rawResponse).toBe("{\"chat\":");
                expect(row?.reasoningTrace).toBe("Inizio.");
            }, { timeout: 10_000 });
            // The interrupted call is on the ledger, priced on the partial reply ("{\"chat\":" = 2
            // estimated tokens) and the estimated prompt, as before the gateway.
            const journal = await database.collection("prompt_execution_logs").findOne({ idempotencyKey: "char-stream-abort" });
            const rows = await vi.waitFor(async () => {
                const found = await ledgerRowsOf("char-stream-abort");
                expect(found).toHaveLength(1);
                return found;
            }, { timeout: 10_000 });
            const promptTokens = Math.ceil((String(journal?.renderedSystemPrompt).length + String(journal?.renderedUserPrompt).length) / 4);
            const units = { promptTokens, completionTokens: 2, totalTokens: promptTokens + 2 };
            const { CostTransactionService } = await import("../../../../application/cost/CostTransactionService");
            const repriced = CostTransactionService.instance.price({
                userId: ownerUserId, projectId, resourceType: "llm.chat", resourceSubtype: String(journal?.model), units,
            });
            expect(ledgerShape(rows[0]!)).toEqual({
                resourceType: "llm.chat",
                resourceSubtype: journal?.model,
                units,
                providerCostUsd: 0,
                costBasis: "estimate",
                totalEur: repriced.totalEur,
                sourceRefKeys: ["conversationId", "promptExecutionLogId"],
                meta: {
                    provider: journal?.provider,
                    model: journal?.model,
                    finishReason: "interrupted",
                    isFocusedMode: false, // C0: the gateway row carries the call's context (absent before)
                    streaming: true,
                    interrupted: true,
                },
                status: "settled",
            });
            expect(attemptOf(rows[0]!)).toMatchObject({ outcome: "interrupted", storedUnderAttemptId: true });
        } finally {
            await new Promise<void>((resolve) => server.close(() => resolve()));
        }
    });

    describe("ledger row of a generation", () => {
        it("non-stream success", async () => {
            stubProvider(() => jsonProviderReply(STRUCTURED_TEXT));
            const res = await request(app)
                .post(`/v1/projects/${projectId}/llm/chat-preview`)
                .set("Authorization", `Bearer ${signToken(ownerUserId)}`)
                .set("x-project-id", projectId)
                .send({ message: "Una landing per un forno", idempotencyKey: "char-ledger-single" });
            expect(res.status).toBe(200);
            const rows = await vi.waitFor(async () => {
                const found = await ledgerRowsOf("char-ledger-single");
                expect(found).toHaveLength(1);
                return found;
            }, { timeout: 10_000 });
            expect(ledgerShape(rows[0]!)).toEqual({
                resourceType: "llm.chat",
                resourceSubtype: res.body.model,
                units: { promptTokens: 1200, completionTokens: 300, totalTokens: 1500 },
                providerCostUsd: 0,
                costBasis: "estimate",
                totalEur: 0.008663,
                sourceRefKeys: ["conversationId", "promptExecutionLogId"],
                meta: {
                    provider: res.body.provider,
                    model: res.body.model,
                    finishReason: "stop",
                    isFocusedMode: false,
                    streaming: false, // C0: the gateway says so (absent before)
                    interrupted: undefined,
                },
                status: "settled",
            });
            // The cost shown is the row's.
            expect(res.body.costEstimate).toMatchObject({ amount: 0.008663, source: "flat-rate" });
            expect(attemptOf(rows[0]!)).toMatchObject({ outcome: "succeeded", storedUnderAttemptId: true });
        });

        it("stream success with the provider's own cost", async () => {
            stubProvider(() => sseStreamOf([
                { choices: [{ delta: { content: STRUCTURED_TEXT }, finish_reason: "stop" }] },
                { choices: [], usage: { prompt_tokens: 1000, completion_tokens: 250, total_tokens: 1250, cost: "0.0123" } },
            ]));
            const res = await streamRequest({ message: "Una landing per un forno", idempotencyKey: "char-ledger-stream" });
            const events = parseSse(res.body as string);
            expect(events.at(-1)?.type).toBe("done");
            const rows = await vi.waitFor(async () => {
                const found = await ledgerRowsOf("char-ledger-stream");
                expect(found).toHaveLength(1);
                return found;
            }, { timeout: 10_000 });
            const result = events.at(-1)?.result as Record<string, unknown>;
            expect(ledgerShape(rows[0]!)).toEqual({
                resourceType: "llm.chat",
                resourceSubtype: result.model,
                units: { promptTokens: 1000, completionTokens: 250, totalTokens: 1250 },
                providerCostUsd: 0.0123,
                costBasis: "provider",
                totalEur: 0.01307,
                sourceRefKeys: ["conversationId", "promptExecutionLogId"],
                meta: {
                    provider: result.provider,
                    model: result.model,
                    finishReason: "stop",
                    isFocusedMode: false,
                    streaming: true,
                    interrupted: undefined,
                },
                status: "settled",
            });
            expect(result.costEstimate).toMatchObject({ amount: 0.01307, source: "provider", providerCostUsd: 0.0123 });
            expect(result.usage).toEqual({ promptTokens: 1000, completionTokens: 250, totalTokens: 1250 });
            expect(attemptOf(rows[0]!)).toMatchObject({ outcome: "succeeded", storedUnderAttemptId: true });
        });

        it("stream success without reported usage (estimated)", async () => {
            stubProvider(() => sseStreamOf([
                { choices: [{ delta: { content: STRUCTURED_TEXT }, finish_reason: "stop" }] },
            ]));
            const res = await streamRequest({ message: "Una landing per un forno", idempotencyKey: "char-ledger-stream-nousage" });
            const events = parseSse(res.body as string);
            expect(events.at(-1)?.type).toBe("done");
            const rows = await vi.waitFor(async () => {
                const found = await ledgerRowsOf("char-ledger-stream-nousage");
                expect(found).toHaveLength(1);
                return found;
            }, { timeout: 10_000 });
            const result = events.at(-1)?.result as Record<string, unknown>;
            // No usage reported: the prompt sent and the reply are estimated at 4 characters a token.
            const sent = (result.promptingTrace as { messagesSentToLlm: Array<{ content: string }> }).messagesSentToLlm;
            const promptTokens = Math.ceil(sent.reduce((sum, message) => sum + message.content.length, 0) / 4);
            const units = { promptTokens, completionTokens: Math.ceil(STRUCTURED_TEXT.length / 4), totalTokens: 0 };
            units.totalTokens = units.promptTokens + units.completionTokens;
            const shape = ledgerShape(rows[0]!);
            expect(shape).toEqual({
                resourceType: "llm.chat",
                resourceSubtype: result.model,
                units,
                providerCostUsd: 0,
                costBasis: "estimate",
                totalEur: (result.costEstimate as { amount: number }).amount,
                sourceRefKeys: ["conversationId", "promptExecutionLogId"],
                meta: {
                    provider: result.provider,
                    model: result.model,
                    finishReason: "stop",
                    isFocusedMode: false,
                    streaming: true,
                    interrupted: undefined,
                },
                status: "settled",
            });
            expect(shape.totalEur).toBeGreaterThan(0);
            expect(result.costEstimate).toMatchObject({ source: "flat-rate" });
            expect(result.usage).toEqual(units);
            expect(attemptOf(rows[0]!)).toMatchObject({ outcome: "succeeded", storedUnderAttemptId: true });
        });
    });

    // C0: every provider attempt has exactly one row; the ones below used to write none.
    describe("ledger row of a provider attempt that did not produce a generation", () => {
        const failedRow = { outcome: "failed", costBasis: "none", totalEur: 0, storedUnderAttemptId: true };

        it("non-stream: a provider error is still 502 and writes one failed row at €0", async () => {
            stubProvider(() => new Response(JSON.stringify({ error: "boom" }), { status: 500, headers: { "Content-Type": "application/json" } }));
            const since = new Date();
            const res = await request(app)
                .post(`/v1/projects/${projectId}/llm/chat-preview`)
                .set("Authorization", `Bearer ${signToken(ownerUserId)}`)
                .set("x-project-id", projectId)
                .send({ message: "Una landing", idempotencyKey: "char-gap-single-500" });
            expect(res.status).toBe(502);
            expect(res.body.code).toBe("LLM_PROVIDER_REQUEST_FAILED");
            const rows = await ledgerRowsOf("char-gap-single-500");
            expect(rows.map(attemptOf)).toEqual([failedRow]);
            expect(rows[0]!.meta).toMatchObject({ httpStatus: 500, errorKind: "http", streaming: false });
            expect(await attemptRowsSince(since)).toHaveLength(1);
        });

        it("non-stream: a network error is answered as before and writes one failed row at €0", async () => {
            stubProvider(() => { throw new TypeError("fetch failed"); });
            const since = new Date();
            const res = await request(app)
                .post(`/v1/projects/${projectId}/llm/chat-preview`)
                .set("Authorization", `Bearer ${signToken(ownerUserId)}`)
                .set("x-project-id", projectId)
                .send({ message: "Una landing", idempotencyKey: "char-gap-single-network" });
            expect(res.status).toBe(500);
            const rows = await ledgerRowsOf("char-gap-single-network");
            expect(rows.map(attemptOf)).toEqual([failedRow]);
            expect(rows[0]!.meta).toMatchObject({ errorKind: "network" });
            expect(await attemptRowsSince(since)).toHaveLength(1);
        });

        it("non-stream: an empty 2xx reply is still 502 EMPTY_RESPONSE, and the paid call is on the ledger", async () => {
            stubProvider(() => jsonProviderReply(""));
            const res = await request(app)
                .post(`/v1/projects/${projectId}/llm/chat-preview`)
                .set("Authorization", `Bearer ${signToken(ownerUserId)}`)
                .set("x-project-id", projectId)
                .send({ message: "Una landing", idempotencyKey: "char-gap-single-empty" });
            expect(res.status).toBe(502);
            expect(res.body.code).toBe("LLM_PROVIDER_EMPTY_RESPONSE");
            const rows = await ledgerRowsOf("char-gap-single-empty");
            expect(rows).toHaveLength(1);
            expect(ledgerShape(rows[0]!)).toMatchObject({
                units: { promptTokens: 1200, completionTokens: 300, totalTokens: 1500 },
                costBasis: "estimate",
                totalEur: 0.008663,
            });
            expect(attemptOf(rows[0]!)).toMatchObject({ outcome: "succeeded", storedUnderAttemptId: true });
        });

        it("stream: a provider 429 is still a plain HTTP 429 and writes one failed row at €0", async () => {
            stubProvider(() => new Response("rate limited", { status: 429 }));
            const res = await request(app)
                .post(`/v1/projects/${projectId}/llm/chat-preview/stream`)
                .set("Authorization", `Bearer ${signToken(ownerUserId)}`)
                .set("x-project-id", projectId)
                .send({ message: "Una landing", idempotencyKey: "char-gap-stream-429" });
            expect(res.status).toBe(429);
            expect(res.body.code).toBe("LLM_PROVIDER_RATE_LIMIT");
            const rows = await ledgerRowsOf("char-gap-stream-429");
            expect(rows.map(attemptOf)).toEqual([failedRow]);
            expect(rows[0]!.meta).toMatchObject({ httpStatus: 429, errorKind: "http", streaming: true });
        });

        it("stream: a connection failure is still 502 CONNECTION_FAILED and writes one failed row at €0", async () => {
            stubProvider(() => { throw new TypeError("fetch failed"); });
            const res = await request(app)
                .post(`/v1/projects/${projectId}/llm/chat-preview/stream`)
                .set("Authorization", `Bearer ${signToken(ownerUserId)}`)
                .set("x-project-id", projectId)
                .send({ message: "Una landing", idempotencyKey: "char-gap-stream-network" });
            expect(res.status).toBe(502);
            expect(res.body.code).toBe("LLM_PROVIDER_CONNECTION_FAILED");
            const rows = await ledgerRowsOf("char-gap-stream-network");
            expect(rows.map(attemptOf)).toEqual([failedRow]);
        });

        it("stream: a read error mid-stream is still an SSE error event, and the partial work is on the ledger", async () => {
            stubProvider(() => {
                const encoder = new TextEncoder();
                let sent = false;
                const body = new ReadableStream<Uint8Array>({
                    pull(controller) {
                        if (!sent) {
                            sent = true;
                            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: "{\"chat\":" } }] })}\n\n`));
                            return;
                        }
                        controller.error(new Error("socket hang up"));
                    },
                });
                return new Response(body, { status: 200 });
            });
            const res = await streamRequest({ message: "Una landing", idempotencyKey: "char-gap-stream-read-error" });
            const events = parseSse(res.body as string);
            expect(events.map((event) => event.type)).toEqual(["answer", "error"]);
            expect(events[1]).toMatchObject({ type: "error", message: "socket hang up" });
            expect(typeof events[1]!.durationMs).toBe("number");

            const database = await db();
            const journal = await database.collection("prompt_execution_logs").findOne({ idempotencyKey: "char-gap-stream-read-error" });
            expect(journal?.status).toBe("failed");
            expect(journal?.errorMessage).toBe("socket hang up");
            const rows = await ledgerRowsOf("char-gap-stream-read-error");
            expect(rows).toHaveLength(1);
            expect(attemptOf(rows[0]!)).toMatchObject({ outcome: "interrupted", costBasis: "estimate", storedUnderAttemptId: true });
            expect(rows[0]!.units.completionTokens).toBe(2);
            expect(rows[0]!.totalEur).toBeGreaterThan(0);
            expect(rows[0]!.meta).toMatchObject({ errorKind: "read-error", interrupted: true, streaming: true });
        });

        it("stream: a client gone before the provider answers ends quietly and writes one interrupted row at €0", async () => {
            let providerSignal: AbortSignal | undefined;
            stubProvider((init) => new Promise<Response>((_resolve, reject) => {
                providerSignal = init?.signal ?? undefined;
                providerSignal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
            }));
            const since = new Date();
            // 127.0.0.1, never the wildcard: no port shared with another worker's server (loopbackListenSetup.ts).
            const server: Server = await new Promise<Server>((resolve) => { const listening = app.listen(0, "127.0.0.1", () => resolve(listening)); });
            try {
                const port = (server.address() as AddressInfo).port;
                const client = new AbortController();
                const pending = realFetch(`http://127.0.0.1:${port}/v1/projects/${projectId}/llm/chat-preview/stream`, {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        Authorization: `Bearer ${signToken(ownerUserId)}`,
                        "x-project-id": projectId,
                    },
                    body: JSON.stringify({ message: "Una landing", idempotencyKey: "char-gap-stream-aborted" }),
                    signal: client.signal,
                }).catch(() => undefined);
                await vi.waitFor(() => expect(providerSignal).toBeDefined(), { timeout: 10_000 });
                client.abort();
                await pending;
                await vi.waitFor(() => expect(providerSignal?.aborted).toBe(true), { timeout: 10_000 });
                const rows = await vi.waitFor(async () => {
                    const found = await attemptRowsSince(since);
                    expect(found).toHaveLength(1);
                    return found;
                }, { timeout: 10_000 });
                expect(attemptOf(rows[0]!)).toEqual({ outcome: "interrupted", costBasis: "unknown", totalEur: 0, storedUnderAttemptId: true });
                expect(rows[0]!.meta).toMatchObject({ errorKind: "aborted", streaming: true });
            } finally {
                await new Promise<void>((resolve) => server.close(() => resolve()));
            }
        });
    });
});
