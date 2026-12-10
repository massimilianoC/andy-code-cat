/**
 * One source of truth for costs (COST_TRANSACTION_LEDGER_SPEC.md §0), end to end.
 *
 * The same fixture — ledger rows written by the real writer (`CostTransactionService`), plus journal
 * rows whose own `costEstimate` figures are deliberately WRONG — is read through every cost reader:
 * the user's "Spesa AI" / Consumi (`/users/me/usage`), the Costs tab, the project analytics, the
 * workspace prompt-usage summary, the superadmin views, and the background-run cost cap. Every
 * reader must return the ledger's figure; none may return the journal's.
 *
 * Runs against MongoMemoryServer — no Docker required (same pattern as costRoutes.e2e.test.ts).
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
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

function signToken(userId: string, roles: string[] = ["user"]): string {
    return jwt.sign({ sub: userId, roles }, TEST_JWT_ACCESS_SECRET, { expiresIn: "1h" });
}

const round6 = (n: number) => Number(n.toFixed(6));

let mongod: MongoMemoryServer;
let app: Express;
let userId: string;
let adminId: string;
let projectId: string;
/** The ledger total of the fixture: every reader must report exactly this. */
let ledgerTotal = 0;
let ledgerTextTotal = 0;
let ledgerMediaTotal = 0;
let ledgerEstimated = 0;
let ledgerTokens = 0;
/** Ledger cost of the rows linked to the background turn's journal row. */
let turnLedgerCost = 0;

const TURN_LOG_ID = "log-turn";
const RUN_ID = "run-1";

describe("Cost ledger as the single source of truth — every reader agrees", () => {
    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        process.env.MONGODB_URI = mongod.getUri();

        const { createApp } = await import("../../../../app");
        const { getDb } = await import("../../../../infra/db/mongo");
        const { CostTransactionService } = await import("../../../../application/cost/CostTransactionService");
        const { ResourceType } = await import("../../../../domain/entities/CostTransaction");

        app = createApp();
        const db = await getDb();

        const userOid = new ObjectId();
        const adminOid = new ObjectId();
        const projectOid = new ObjectId();
        userId = userOid.toHexString();
        adminId = adminOid.toHexString();
        projectId = projectOid.toHexString();

        await db.collection("users").insertMany([
            { _id: userOid, email: "owner@example.test", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["user"], createdAt: new Date() },
            { _id: adminOid, email: "admin@example.test", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["user", "superadmin"], createdAt: new Date() },
        ]);
        await db.collection("projects").insertOne({ _id: projectOid, ownerUserId: userOid, name: "Forno", createdAt: new Date() });

        // One rate table for the fixture, so the expected figures are computable by hand.
        await db.collection("platform_config").deleteMany({});
        const service = CostTransactionService.instance;
        service.setActiveRateCard({
            version: 1,
            effectiveFrom: new Date(0),
            createdAt: new Date(0),
            source: "seed",
            computeEurPerMs: 0,
            storageEurPerGbMonth: 0,
            usdToEurRate: 0.9,
            platformMarkupPct: 0.1,
            infraCostPct: 0.05,
            textEurPer1kTokens: 0.005,
            imageEurPerAsset: 0.1,
            videoEurPerAsset: 0.2,
        } as never);

        // Journal rows: activity. Their `costEstimate` figures are wrong on purpose (999 €) —
        // a reader that still sums the journal fails every assertion below.
        const now = new Date();
        await db.collection("prompt_execution_logs").insertMany([
            {
                _id: "log-chat" as never, taskKey: "chat", projectId, userId, status: "succeeded", provider: "openrouter", model: "vendor/chat",
                pipelineStage: "generate", inputPrompt: "Un sito per un forno", usage: { totalTokens: 4000 },
                costEstimate: { currency: "EUR", amount: 999 }, durationMs: 10, createdAt: now,
            },
            {
                _id: TURN_LOG_ID as never, taskKey: "chat", projectId, userId, status: "succeeded", provider: "openrouter", model: "vendor/chat",
                pipelineStage: "focused_edit", inputPrompt: "Titolo più grande", usage: { totalTokens: 1000 }, idempotencyKey: `bgturn-${RUN_ID}`,
                costEstimate: { currency: "EUR", amount: 999 }, durationMs: 10, createdAt: now,
            },
        ]);

        // Ledger rows, written by the one writer, covering every basis and both kinds.
        const rows = await Promise.all([
            // The provider's own figure (OpenRouter `usage.cost`).
            service.recordAsync({
                userId, projectId, resourceType: ResourceType.LLM_CHAT, resourceSubtype: "vendor/chat",
                providerCostUsd: 0.02, providerCostSource: "provider",
                units: { promptTokens: 3000, completionTokens: 1000, totalTokens: 4000 },
                sourceRef: { promptExecutionLogId: "log-chat" }, meta: { provider: "openrouter", model: "vendor/chat" },
            }),
            // The background turn's generation.
            service.recordAsync({
                userId, projectId, resourceType: ResourceType.LLM_CHAT, resourceSubtype: "vendor/chat",
                providerCostUsd: 0.01, providerCostSource: "provider",
                units: { totalTokens: 1000 },
                sourceRef: { promptExecutionLogId: TURN_LOG_ID }, meta: { provider: "openrouter", model: "vendor/chat" },
            }),
            // A per-model price table figure (SiliconFlow reports no charge).
            service.recordAsync({
                userId, projectId, resourceType: ResourceType.LLM_PREPROMPT, resourceSubtype: "vendor/classify",
                providerCostUsd: 0.001, providerCostSource: "price-table",
                units: { totalTokens: 500 }, meta: { provider: "siliconflow", model: "vendor/classify" },
            }),
            // Nothing priced it: the flat rate, marked as an estimate.
            service.recordAsync({
                userId, projectId, resourceType: ResourceType.LLM_BACKGROUND, resourceSubtype: "local/model",
                units: { totalTokens: 2000 }, meta: { provider: "lmstudio", model: "local/model" },
            }),
            // An image.
            service.recordAsync({
                userId, projectId, resourceType: ResourceType.IMAGE_GEN, resourceSubtype: "vendor/flux",
                providerCostUsd: 0.015, providerCostSource: "price-table",
                units: { imageCount: 1 }, sourceRef: { assetId: "asset-1" }, meta: { provider: "siliconflow", model: "vendor/flux" },
            }),
            // The image-prompt suggestion: a text call in an image flow, now on the ledger.
            service.recordAsync({
                userId, projectId, resourceType: ResourceType.IMAGE_SUGGEST, resourceSubtype: "vendor/chat",
                providerCostUsd: 0.0005, units: { totalTokens: 300 }, meta: { provider: "openrouter", model: "vendor/chat" },
            }),
        ]);

        ledgerTotal = round6(rows.reduce((sum, row) => sum + row.totalEur, 0));
        ledgerMediaTotal = round6(rows.filter((row) => row.resourceType === "image.gen").reduce((sum, row) => sum + row.totalEur, 0));
        ledgerTextTotal = round6(ledgerTotal - ledgerMediaTotal);
        ledgerEstimated = round6(rows.filter((row) => row.costBasis === "estimate").reduce((sum, row) => sum + row.totalEur, 0));
        ledgerTokens = rows.reduce((sum, row) => sum + (row.units.totalTokens ?? 0), 0);
        turnLedgerCost = rows[1]!.totalEur;
    });

    afterAll(async () => {
        const { getDb } = await import("../../../../infra/db/mongo");
        const db = await getDb();
        await db.client.close(true);
        await mongod.stop();
    });

    it("the fixture covers every basis and prices them with the one rate table", async () => {
        const { getDb } = await import("../../../../infra/db/mongo");
        const db = await getDb();
        const bases = await db.collection("cost_transactions").distinct("costBasis");
        expect(bases.sort()).toEqual(["estimate", "price-table", "provider"]);
        // 0.02 USD × 0.9 = 0.018; ×1.05 infra; ×1.1 markup
        const chat = await db.collection("cost_transactions").findOne({ "sourceRef.promptExecutionLogId": "log-chat" });
        expect(chat?.totalEur).toBeCloseTo(0.018 * 1.05 * 1.1, 6);
        expect(chat?.actorUserId).toBe(userId);
        expect(ledgerEstimated).toBeGreaterThan(0);
        expect(ledgerTotal).toBeGreaterThan(0);
    });

    it("Spesa AI / Consumi (/users/me/usage) reports the ledger's totals", async () => {
        const res = await request(app).get("/v1/users/me/usage").set("Authorization", `Bearer ${signToken(userId)}`);
        expect(res.status).toBe(200);
        expect(res.body.totals.totalCost).toBeCloseTo(ledgerTotal, 6);
        expect(res.body.totals.llmCost).toBeCloseTo(ledgerTextTotal, 6);
        expect(res.body.totals.imageCost).toBeCloseTo(ledgerMediaTotal, 6);
        expect(res.body.totals.estimatedCost).toBeCloseTo(ledgerEstimated, 6);
        expect(res.body.totals.totalTokens).toBe(ledgerTokens);
        // "Spesa AI · 30 giorni" (KpiStrip) is the window bucket.
        expect(res.body.activity.window.totalCost).toBeCloseTo(ledgerTotal, 6);
        const project = res.body.activity.byProject.find((row: { projectId: string }) => row.projectId === projectId);
        expect(project.totalCost).toBeCloseTo(ledgerTotal, 6);
        expect(project.imageCost).toBeCloseTo(ledgerMediaTotal, 6);
        // Runs come from the journal.
        expect(res.body.totals.llmRuns).toBe(2);
        // The recent chat request shows its ledger row, not the journal's 999.
        const chat = res.body.recentRequests.find((row: { id: string }) => row.id === "log-chat");
        expect(chat.costEur).toBeCloseTo(0.018 * 1.05 * 1.1, 6);
    });

    it("the Costs tab and the user cost summary read the same total", async () => {
        const project = await request(app)
            .get(`/v1/projects/${projectId}/cost`)
            .set("Authorization", `Bearer ${signToken(userId)}`)
            .set("x-project-id", projectId);
        expect(project.status).toBe(200);
        expect(project.body.summary.totalEur).toBeCloseTo(ledgerTotal, 6);
        expect(project.body.summary.estimatedEur).toBeCloseTo(ledgerEstimated, 6);

        const mine = await request(app).get("/v1/users/me/cost").set("Authorization", `Bearer ${signToken(userId)}`);
        expect(mine.status).toBe(200);
        expect(mine.body.summary.totalEur).toBeCloseTo(ledgerTotal, 6);
    });

    it("the project analytics (Hub, workspace) and the workspace header summary read the same total", async () => {
        const analytics = await request(app)
            .get(`/v1/projects/${projectId}/assets/analytics`)
            .set("Authorization", `Bearer ${signToken(userId)}`)
            .set("x-project-id", projectId);
        expect(analytics.status).toBe(200);
        expect(analytics.body.totals.totalCost).toBeCloseTo(ledgerTotal, 6);
        expect(analytics.body.totals.imageCost).toBeCloseTo(ledgerMediaTotal, 6);
        expect(analytics.body.topModels.map((m: { model: string }) => m.model)).toContain("vendor/flux");

        const summary = await request(app)
            .get(`/v1/projects/${projectId}/llm/prompt-usage-summary`)
            .set("Authorization", `Bearer ${signToken(userId)}`)
            .set("x-project-id", projectId);
        expect(summary.status).toBe(200);
        expect(summary.body.totalCost).toBeCloseTo(ledgerTotal, 6);
        expect(summary.body.totalTokens).toBe(ledgerTokens);
        expect(summary.body.runs).toBe(2);
    });

    it("the superadmin views read the same total", async () => {
        const admin = signToken(adminId, ["user", "superadmin"]);

        const userView = await request(app).get(`/v1/admin/users/${userId}/analytics`).set("Authorization", `Bearer ${admin}`);
        expect(userView.status).toBe(200);
        expect(userView.body.totals.totalCost).toBeCloseTo(ledgerTotal, 6);

        const platform = await request(app).get("/v1/admin/ai-analytics").set("Authorization", `Bearer ${admin}`);
        expect(platform.status).toBe(200);
        expect(platform.body.totals.totalCost).toBeCloseTo(ledgerTotal, 6);

        const projectView = await request(app).get(`/v1/admin/projects/${projectId}/ai-analytics`).set("Authorization", `Bearer ${admin}`);
        expect(projectView.status).toBe(200);
        expect(projectView.body.totals.totalCost).toBeCloseTo(ledgerTotal, 6);

        const dashboard = await request(app).get("/v1/admin/cost/dashboard").set("Authorization", `Bearer ${admin}`);
        expect(dashboard.status).toBe(200);
        expect(dashboard.body.summary.totalEur).toBeCloseTo(ledgerTotal, 6);
    });

    it("the background-run cost cap measures the same ledger: a Vibe run its project, a turn its own call", async () => {
        const { CostTransactionService } = await import("../../../../application/cost/CostTransactionService");
        const { MongoCostTransactionRepository } = await import("../../../../infra/repositories/MongoCostTransactionRepository");
        const { MongoPromptExecutionLogRepository } = await import("../../../../infra/repositories/MongoPromptExecutionLogRepository");
        const { VibeBackgroundRunSteps } = await import("../../../../application/background/VibeBackgroundRunSteps");
        const { WorkspaceTurnRunSteps } = await import("../../../../application/background/WorkspaceTurnRunSteps");

        const ledgerRows = new MongoCostTransactionRepository();
        const costLedger = { flush: () => CostTransactionService.instance.flush(), sumCost: ledgerRows.sumCost.bind(ledgerRows) };
        const journal = new MongoPromptExecutionLogRepository();
        const run = { id: RUN_ID, projectId, userId } as never;
        const ctx = { run, workerId: "w-1", signal: new AbortController().signal };

        const vibe = new VibeBackgroundRunSteps({ journal, costLedger } as never);
        expect(await vibe.measureCostEur(ctx)).toBeCloseTo(ledgerTotal, 6);

        const turn = new WorkspaceTurnRunSteps({ journal, costLedger } as never);
        expect(await turn.measureCostEur(ctx)).toBeCloseTo(turnLedgerCost, 6);
    });

    it("a call recorded in the background is in the cap's measurement once the cap flushes", async () => {
        const { CostTransactionService } = await import("../../../../application/cost/CostTransactionService");
        const { ResourceType } = await import("../../../../domain/entities/CostTransaction");
        const { MongoCostTransactionRepository } = await import("../../../../infra/repositories/MongoCostTransactionRepository");
        const { VibeBackgroundRunSteps } = await import("../../../../application/background/VibeBackgroundRunSteps");

        const ledgerRows = new MongoCostTransactionRepository();
        const costLedger = { flush: () => CostTransactionService.instance.flush(), sumCost: ledgerRows.sumCost.bind(ledgerRows) };
        const priced = CostTransactionService.instance.price({
            userId, projectId, resourceType: ResourceType.LLM_CHAT, providerCostUsd: 0.1, units: { totalTokens: 10 },
        });
        await CostTransactionService.instance.recordAsync(priced);
        const vibe = new VibeBackgroundRunSteps({ costLedger } as never);
        const measured = await vibe.measureCostEur({ run: { id: RUN_ID, projectId, userId } as never, workerId: "w-1", signal: new AbortController().signal });
        expect(measured).toBeCloseTo(ledgerTotal + priced.totalEur, 6);
    });
});
