/**
 * Journal hygiene of the generate path and the task route (PROMPT_FLOW_MAP.md §7.2 step 1).
 *
 *   - the generate journal row says what shaped Layer C: `usedMoodboard` / `usedUserProfile` are
 *     the facts, not a hard-coded `false`;
 *   - a focused edit is journalled as its own stage, `focused_edit`, as the model lock names it;
 *   - a provider call that never answered writes no ledger row;
 *   - the conversation task route no longer books a client-reported cost on the ledger.
 *
 * Only the provider's own `/chat/completions` call is stubbed (to a failure: the pending row is
 * written and awaited before it), like llmRoutesJournalCorrelation.e2e.test.ts.
 */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import jwt from "jsonwebtoken";
import { ObjectId } from "mongodb";
import type { Express } from "express";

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

let mongod: MongoMemoryServer;
let app: Express;
let ownerUserId: string;
let projectId: string;
let realFetch: typeof fetch;

async function chatPreview(body: Record<string, unknown>) {
    const fetchSpy = vi.spyOn(global, "fetch").mockImplementation(async (input: unknown, init?: unknown) => {
        const url = typeof input === "string" ? input : String((input as { url?: string })?.url ?? input);
        if (url.endsWith("/chat/completions")) {
            return new Response(JSON.stringify({ error: "stubbed provider failure" }), { status: 500, headers: { "Content-Type": "application/json" } });
        }
        return realFetch(input as never, init as never);
    });
    try {
        return await request(app)
            .post(`/v1/projects/${projectId}/llm/chat-preview`)
            .set("Authorization", `Bearer ${signToken(ownerUserId)}`)
            .set("x-project-id", projectId)
            .send(body);
    } finally {
        fetchSpy.mockRestore();
    }
}

async function db() {
    const { getDb } = await import("../../../../infra/db/mongo");
    return getDb();
}

describe("journal hygiene of the generate path", () => {
    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        process.env.MONGODB_URI = mongod.getUri();

        const { createApp } = await import("../../../../app");
        app = createApp();
        const database = await db();

        const ownerOid = new ObjectId();
        const projectOid = new ObjectId();
        ownerUserId = ownerOid.toHexString();
        projectId = projectOid.toHexString();

        await database.collection("users").insertOne({
            _id: ownerOid, email: "hygiene-owner@example.com", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["user"], createdAt: new Date(),
        });
        await database.collection("projects").insertOne({
            _id: projectOid, ownerUserId: ownerOid, name: "Hygiene", presetId: "landing", createdAt: new Date(),
        });
        // A project moodboard with style content: Layer C is built from it.
        await database.collection("project_moodboards").insertOne({
            _id: "mb-1" as never, projectId, userId: ownerUserId, inheritFromUser: true,
            visualTags: ["rustic", "warm"], paletteTags: ["terracotta"], styleNotes: "Hand-made, morning light.",
            createdAt: new Date(), updatedAt: new Date(),
        });
        await database.collection("conversations").insertOne({
            _id: "conv-1" as never, projectId, userId: ownerUserId, title: "Hygiene",
            messages: [{ id: "msg-1", role: "user", content: "Ciao", createdAt: new Date(), backgroundTasks: [{ id: "task-1", type: "chat", status: "running", createdAt: new Date() }] }],
            createdAt: new Date(), updatedAt: new Date(),
        });

        realFetch = global.fetch;
    }, 30_000);

    afterAll(async () => {
        const database = await db();
        await database.client.close(true);
        await mongod.stop();
    });

    it("journals what shaped Layer C, and a failed provider call writes no ledger row", async () => {
        const res = await chatPreview({ message: "Una landing per un forno." });
        expect(res.status).toBe(502);

        const database = await db();
        const row = await database.collection("prompt_execution_logs").findOne({ projectId, inputPrompt: "Una landing per un forno." });
        expect(row?.pipelineStage).toBe("generate");
        expect(row?.contextMeta?.usedMoodboard).toBe(true);
        expect(row?.contextMeta?.usedUserProfile).toBe(false);

        const { CostTransactionService } = await import("../../../../application/cost/CostTransactionService");
        await CostTransactionService.instance.flush();
        expect(await database.collection("cost_transactions").countDocuments({ projectId })).toBe(0);
    }, 30_000);

    it("journals a focused edit as the focused_edit stage", async () => {
        const res = await chatPreview({
            message: "Titolo più grande.",
            currentArtifacts: { html: "<main><h1 id=\"t\">Forno</h1></main>", css: "", js: "" },
            focusContext: {
                mode: "preview-element",
                targetType: "html",
                selectedElement: { stableNodeId: "n-1", selector: "#t", tag: "h1", classes: [], outerHtml: "<h1 id=\"t\">Forno</h1>" },
            },
        });
        expect(res.status).toBe(502);

        const database = await db();
        const row = await database.collection("prompt_execution_logs").findOne({ projectId, inputPrompt: "Titolo più grande." });
        expect(row?.pipelineStage).toBe("focused_edit");
    }, 30_000);

    it("the conversation task route no longer books a client-reported cost", async () => {
        const res = await request(app)
            .patch(`/v1/projects/${projectId}/conversations/conv-1/messages/msg-1/tasks/task-1`)
            .set("Authorization", `Bearer ${signToken(ownerUserId)}`)
            .set("x-project-id", projectId)
            .send({
                status: "completed",
                tokenUsage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
                costEstimate: {
                    currency: "EUR", amount: 42,
                    breakdown: { tokenCost: 42, imageCost: 0, videoCost: 0 },
                    unitRates: { textEurPer1kTokens: 0, imageEurPerAsset: 0, videoEurPerAsset: 0 },
                },
            });
        expect(res.status).toBe(200);

        const { CostTransactionService } = await import("../../../../application/cost/CostTransactionService");
        await CostTransactionService.instance.flush();
        const database = await db();
        expect(await database.collection("cost_transactions").countDocuments({ projectId })).toBe(0);
    });
});
