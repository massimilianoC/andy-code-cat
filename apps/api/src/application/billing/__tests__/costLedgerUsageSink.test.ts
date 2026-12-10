import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
    process.env.NODE_ENV = "test";
    process.env.JWT_ACCESS_SECRET ??= "test-access-secret-min-32-chars-!!xyz";
    process.env.JWT_REFRESH_SECRET ??= "test-refresh-secret-min-32-chars-!!xy";
    process.env.EXPORT_JWT_SECRET ??= "test-export-secret-min-32-chars-!!xyz";
    process.env.MONGODB_URI ??= "mongodb://127.0.0.1:27017/placeholder";
});

import { costLedgerUsageSink } from "../costLedgerUsageSink";
import { CostTransactionService } from "../../cost/CostTransactionService";
import { ResourceType } from "../../../domain/entities/CostTransaction";
import type { UsageAttemptRow } from "../../../domain/billing/ports/UsageSink";

function serviceWith(create: (tx: Record<string, unknown>) => Promise<unknown>) {
    const repo = { create: vi.fn(create) };
    return { repo, service: new CostTransactionService(repo as never, { active: async () => null, ensureSeeded: async () => undefined } as never) };
}

function rowOf(service: CostTransactionService): UsageAttemptRow {
    const input = {
        userId: "u", projectId: "p", resourceType: ResourceType.LLM_CHAT, providerCostUsd: 0.01,
        attemptId: "a-1", outcome: "succeeded" as const, actionId: "act-1", occurredAt: new Date("2026-12-10T09:00:00Z"),
    };
    return { ...service.price(input), input };
}

describe("costLedgerUsageSink", () => {
    it("writes the attempt through recordAttempt: attempt fields and time on the row", async () => {
        const { repo, service } = serviceWith(async (tx) => ({ id: "x", ...tx }));
        await costLedgerUsageSink(() => service).write(rowOf(service));
        expect(repo.create).toHaveBeenCalledOnce();
        expect(repo.create.mock.calls[0]![0]).toMatchObject({
            attemptId: "a-1", outcome: "succeeded", actionId: "act-1", costBasis: "provider",
            createdAt: new Date("2026-12-10T09:00:00Z"),
        });
    });

    it("rejects when the ledger write fails, so the gateway can spool the row", async () => {
        const { service } = serviceWith(async () => { throw new Error("mongo down"); });
        await expect(costLedgerUsageSink(() => service).write(rowOf(service))).rejects.toThrow("mongo down");
    });
});
