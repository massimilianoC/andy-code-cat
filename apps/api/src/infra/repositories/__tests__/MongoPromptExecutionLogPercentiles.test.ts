import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";

process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = "test-access-secret-min-32-chars-!!xyz";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-min-32-chars-!!xy";
process.env.EXPORT_JWT_SECRET = "test-export-secret-min-32-chars-!!xyz";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/placeholder";

let mongod: MongoMemoryServer;

describe("per-model typical and large call cost", () => {
    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        process.env.MONGODB_URI = mongod.getUri();
    });

    afterAll(async () => {
        const { closeDb } = await import("../../db/mongo");
        await closeDb();
        await mongod?.stop();
    });

    it("reports the median and 90th percentile next to the mean-making totals", async () => {
        const { getDb } = await import("../../db/mongo");
        const { MongoPromptExecutionLogRepository } = await import("../MongoPromptExecutionLogRepository");
        const db = await getDb();
        const call = (id: string, cost: number, tokens: number) => ({
            _id: id, userId: "u-1", projectId: "p-1", provider: "openrouter", model: "m-1", status: "succeeded",
            costEstimate: { amount: cost, currency: "EUR" }, usage: { totalTokens: tokens }, createdAt: new Date(),
        });
        // Nine short calls (classify/prefill-like) and one long generation.
        const docs = [...Array.from({ length: 9 }, (_, i) => call(`s-${i}`, 0.001, 1_000)), call("long", 0.5, 40_000)];
        await db.collection("prompt_execution_logs").insertMany(docs as never[]);
        const summary = await new MongoPromptExecutionLogRepository().summarizeByUser("u-1");
        const model = summary.topModels?.[0];
        expect(model).toMatchObject({ runs: 10, medianCost: 0.001, medianTokens: 1_000 });
        expect(model!.totalCost / model!.runs).toBeCloseTo(0.0509, 3); // the mean says neither
        expect(model!.p90Cost).toBeGreaterThanOrEqual(0.001);
        expect(model!.p90Cost).toBeLessThanOrEqual(0.5);
    });
});
