import { describe, expect, it } from "vitest";
import { GetAdminUserAnalytics, type UserUsageSources } from "../GetAdminUserAnalytics";

const NOW = new Date("2026-11-30T12:00:00Z");

/**
 * Activity (runs) from the journal, costs and tokens from the ledger. The journal's own cost
 * figures are deliberately absent from the fakes: this view must not need them.
 */
function sources(over: Partial<UserUsageSources> = {}): UserUsageSources {
    return {
        promptLogs: {
            summarizeByUser: async () => ({ runs: 3 }),
            listRecentByUser: async () => [{
                id: "log-1", projectId: "p-1", userId: "u-1", status: "succeeded", provider: "openrouter", model: "gemini-flash",
                createdAt: new Date("2026-11-29T10:00:00Z"), costEstimate: { amount: 0.99 }, usage: { totalTokens: 30_000 }, inputPrompt: "Un sito per un forno",
            } as never, {
                id: "log-old", projectId: "p-1", userId: "u-1", status: "succeeded", provider: "openrouter", model: "gemini-flash",
                createdAt: new Date("2026-11-02T10:00:00Z"), costEstimate: { amount: 0.3 }, usage: { totalTokens: 9_000 }, inputPrompt: "Prima versione",
            } as never],
            summarizeUserActivity: async (_userId, windowStart) => {
                expect(windowStart.toISOString()).toBe("2026-10-31T12:00:00.000Z");
                return {
                    byProject: [
                        { projectId: "p-1", runs: 2, failedRuns: 1, lastAt: new Date("2026-11-29T10:00:00Z") },
                        { projectId: "p-gone", runs: 1, failedRuns: 0 },
                    ],
                    byMonth: [{ month: "2026-11", runs: 3, failedRuns: 1 }],
                    byDay: [{ day: "2026-11-29", runs: 1, failedRuns: 0 }],
                    window: { runs: 3, failedRuns: 1 },
                    failedRuns: 1,
                    firstAt: new Date("2026-11-01T08:00:00Z"),
                    lastAt: new Date("2026-11-29T10:00:00Z"),
                };
            },
        },
        assets: {
            summarizeGenerationByUser: async () => ({ totalImages: 2, queued: 0, failed: 0 }),
            listRecentGeneratedByUser: async () => [],
        },
        costLedger: {
            usageSummary: async (scope) => {
                expect(scope).toEqual({ userId: "u-1" });
                return {
                    totalEur: 1.7, textEur: 1.5, mediaEur: 0.2, estimatedEur: 0.1, totalTokens: 90_000, textCalls: 4, mediaCalls: 2,
                    topModels: [
                        { kind: "text", provider: "openrouter", model: "gemini-flash", calls: 3, totalEur: 1.5, totalTokens: 90_000, medianEur: 0.5 },
                        { kind: "media", provider: "siliconflow", model: "flux", calls: 2, totalEur: 0.2, totalTokens: 0 },
                    ],
                };
            },
            activityByUser: async () => ({
                byProject: [
                    { projectId: "p-1", totalEur: 1, totalTokens: 60_000, txCount: 2, mediaEur: 0 },
                    { projectId: "p-gone", totalEur: 0.5, totalTokens: 30_000, txCount: 1, mediaEur: 0 },
                    { projectId: "p-2", totalEur: 0.2, totalTokens: 0, txCount: 2, mediaEur: 0.2, lastAt: new Date("2026-11-20T10:00:00Z") },
                ],
                byMonth: [{ month: "2026-11", totalEur: 1.7, totalTokens: 90_000, txCount: 5 }],
                byDay: [
                    { day: "2026-11-20", totalEur: 0.2, totalTokens: 0, txCount: 2 },
                    { day: "2026-11-29", totalEur: 0.5, totalTokens: 30_000, txCount: 1 },
                ],
                window: { totalEur: 1.7, totalTokens: 90_000, txCount: 5 },
            }),
            costsForSources: async (ids) => {
                expect(ids).toEqual({ promptExecutionLogIds: ["log-1", "log-old"], assetIds: [] });
                return { byPromptExecutionLogId: { "log-1": 0.5 }, byAssetId: {} };
            },
        },
        backgroundRuns: { countByStatusForUser: async () => ({ done: 4, failed: 1 }) },
        formSubmissions: { countByProjectForOwner: async () => ({ "p-1": 7 }) },
        ...over,
    };
}

function useCase(s = sources()) {
    return new GetAdminUserAnalytics(
        { findById: async (id: string) => (id === "u-1" ? { id: "u-1", email: "owner@example.test", tokensConsumedLifetime: 120_000 } as never : null) },
        { listForUser: async () => [{ id: "p-1", name: "Forno" }, { id: "p-2", name: "Gioco" }] as never },
        { findActivesByUserId: async () => [{ projectId: "p-1" }] as never },
        s,
        () => NOW,
    );
}

describe("GetAdminUserAnalytics", () => {
    it("takes every cost and token figure from the ledger, and the runs from the journal", async () => {
        const result = await useCase().execute("u-1");

        expect(result.totals).toMatchObject({
            totalCost: 1.7, llmCost: 1.5, imageCost: 0.2, estimatedCost: 0.1, totalTokens: 90_000, llmRuns: 3, imageRuns: 2,
        });
        expect(result.topModels[0]).toMatchObject({ kind: "llm", model: "gemini-flash", runs: 3, totalCost: 1.5, medianCost: 0.5 });
        expect(result.topModels[1]).toMatchObject({ kind: "image", model: "flux", totalTokens: undefined });
        expect(result.activity).toMatchObject({
            firstAt: "2026-11-01T08:00:00.000Z",
            lastAt: "2026-11-29T10:00:00.000Z",
            failedRuns: 1,
            windowDays: 30,
            window: { runs: 3, failedRuns: 1, totalCost: 1.7, totalTokens: 90_000 },
            byMonth: [{ month: "2026-11", runs: 3, totalCost: 1.7 }],
        });
        expect(result.counts).toEqual({ projects: 2, liveSites: 1, formSubmissions: 7, backgroundRuns: { done: 4, failed: 1 } });
    });

    it("shows each recent request at its ledger cost; a request older than the link keeps its own figure", async () => {
        const { recentRequests } = await useCase().execute("u-1");
        expect(recentRequests.find((r) => r.id === "log-1")?.costEur).toBe(0.5);
        expect(recentRequests.find((r) => r.id === "log-old")?.costEur).toBe(0.3);
    });

    it("joins a day that had costs but no journalled generation", async () => {
        const { byDay } = (await useCase().execute("u-1")).activity;
        expect(byDay).toHaveLength(30);
        expect(byDay.find((d) => d.day === "2026-11-20")).toEqual({ day: "2026-11-20", runs: 0, failedRuns: 0, totalCost: 0.2, totalTokens: 0 });
        expect(byDay.find((d) => d.day === "2026-11-29")).toEqual({ day: "2026-11-29", runs: 1, failedRuns: 0, totalCost: 0.5, totalTokens: 30_000 });
    });

    it("lists every owned project and keeps the costs of deleted ones, most expensive first", async () => {
        const { byProject } = (await useCase().execute("u-1")).activity;
        expect(byProject.map((row) => row.projectId)).toEqual(["p-1", "p-gone", "p-2"]);
        expect(byProject[0]).toMatchObject({ projectName: "Forno", live: true, formSubmissions: 7, runs: 2, failedRuns: 1, totalCost: 1, totalTokens: 60_000 });
        expect(byProject[1]).toMatchObject({ projectName: undefined, live: false, totalCost: 0.5 });
        expect(byProject[2]).toMatchObject({ projectName: "Gioco", runs: 0, imageCost: 0.2, totalCost: 0.2, lastAt: "2026-11-20T10:00:00.000Z" });
    });

    it("keeps a soft-deleted project with its name and costs, flagged, and does not count it as owned", async () => {
        const result = await new GetAdminUserAnalytics(
            { findById: async () => ({ id: "u-1", email: "owner@example.test" }) as never },
            {
                listForUser: async (_id: string, options?: { includeDeleted?: boolean }) => [
                    { id: "p-1", name: "Forno" },
                    ...(options?.includeDeleted ? [{ id: "p-gone", name: "Vecchio sito", deletedAt: new Date("2026-12-01") }] : []),
                ] as never,
            },
            { findActivesByUserId: async () => [] as never },
            sources(),
            () => NOW,
        ).execute("u-1");

        const gone = result.activity.byProject.find((row) => row.projectId === "p-gone");
        expect(gone).toMatchObject({ projectName: "Vecchio sito", deleted: true, totalCost: 0.5 });
        expect(result.activity.byProject.find((row) => row.projectId === "p-1")?.deleted).toBeUndefined();
        expect(result.counts.projects).toBe(1);
    });

    it("answers 404 for an unknown user", async () => {
        await expect(useCase().execute("nobody")).rejects.toMatchObject({ statusCode: 404 });
    });
});

describe("fillDays", () => {
    it("lists every day of the window up to today, with zeros where nothing ran", async () => {
        const { fillDays } = await import("../GetAdminUserAnalytics");
        const days = fillDays([{ day: "2026-12-01", runs: 2, failedRuns: 0, totalCost: 0.5, totalTokens: 10 }], new Date("2026-11-28T15:00:00Z"), 3);
        expect(days.map((d) => [d.day, d.runs])).toEqual([["2026-11-29", 0], ["2026-11-30", 0], ["2026-12-01", 2]]);
    });
});
