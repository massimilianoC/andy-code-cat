import { describe, expect, it, vi } from "vitest";
import { SpendModes } from "../SpendModes";
import { effectiveSpendMode, type SpendMode } from "../../../domain/billing/SpendMode";
import type { SpendModeRepository } from "../../../domain/repositories/SpendModeRepository";

function repository(initial: Record<string, SpendMode> = {}) {
    const stored = new Map(Object.entries(initial));
    return {
        stored,
        get: vi.fn(async (accountId: string) => stored.get(accountId) ?? null),
        set: vi.fn(async (accountId: string, mode: SpendMode) => { stored.set(accountId, mode); }),
        deleteByAccount: vi.fn(async (accountId: string) => { stored.delete(accountId); }),
    } satisfies SpendModeRepository & { stored: Map<string, SpendMode> };
}

describe("spend modes", () => {
    it("reads a missing record as unlimited", async () => {
        const modes = new SpendModes({ repository: repository(), forcePrepaid: false, clock: () => 0 });
        expect(await modes.stored("acc")).toBeNull();
        expect(await modes.effective("acc")).toBe("unlimited");
    });

    it("serves the mode from the cache until it expires", async () => {
        const repo = repository({ acc: "prepaid" });
        let now = 0;
        const modes = new SpendModes({ repository: repo, forcePrepaid: false, clock: () => now, cacheTtlMs: 30_000 });
        await modes.effective("acc");
        await modes.effective("acc");
        expect(repo.get).toHaveBeenCalledTimes(1);
        // Another process changed it: seen once the entry expires.
        repo.stored.set("acc", "blocked");
        now = 29_999;
        expect(await modes.effective("acc")).toBe("prepaid");
        now = 30_000;
        expect(await modes.effective("acc")).toBe("blocked");
        expect(repo.get).toHaveBeenCalledTimes(2);
    });

    it("drops the cached mode on a write made by this process", async () => {
        const repo = repository({ acc: "unlimited" });
        const modes = new SpendModes({ repository: repo, forcePrepaid: false, clock: () => 0 });
        expect(await modes.effective("acc")).toBe("unlimited");
        await modes.set("acc", "blocked", "admin");
        expect(await modes.effective("acc")).toBe("blocked");
        expect(repo.set).toHaveBeenCalledWith("acc", "blocked", "admin");
    });

    it("a read that started before a write does not put the old mode back in the cache", async () => {
        const repo = repository({ acc: "unlimited" });
        let releaseOldRead: (mode: SpendMode | null) => void = () => undefined;
        repo.get.mockImplementationOnce(() => new Promise((resolve) => { releaseOldRead = resolve; }));
        const modes = new SpendModes({ repository: repo, forcePrepaid: false, clock: () => 0 });

        const inFlight = modes.effective("acc");
        await modes.set("acc", "blocked", "admin");
        releaseOldRead("unlimited");
        // The in-flight read answers what it read...
        expect(await inFlight).toBe("unlimited");
        // ...but did not cache it: the next read goes to the store and sees the write.
        expect(await modes.effective("acc")).toBe("blocked");
        expect(repo.get).toHaveBeenCalledTimes(2);
    });

    it("a read that started during a write does not cache either", async () => {
        const repo = repository({ acc: "prepaid" });
        let finishWrite: () => void = () => undefined;
        repo.set.mockImplementationOnce(async (id: string, mode: SpendMode) => {
            await new Promise<void>((resolve) => { finishWrite = resolve; });
            repo.stored.set(id, mode);
        });
        const modes = new SpendModes({ repository: repo, forcePrepaid: false, clock: () => 0 });
        const writing = modes.set("acc", "blocked", "admin");
        // Reads the old value while the write is still in progress.
        expect(await modes.effective("acc")).toBe("prepaid");
        finishWrite();
        await writing;
        expect(await modes.effective("acc")).toBe("blocked");
    });

    it("a read that fails after a write began does not fall back to the mode from before the write", async () => {
        const repo = repository({ acc: "unlimited" });
        let now = 0;
        const modes = new SpendModes({ repository: repo, forcePrepaid: false, clock: () => now, cacheTtlMs: 30_000 });
        expect(await modes.effective("acc")).toBe("unlimited");
        now = 40_000; // the entry expired, still inside the 5 min grace
        let failRead: (error: Error) => void = () => undefined;
        repo.get.mockImplementationOnce(() => new Promise((_resolve, reject) => { failRead = reject; }));
        const inFlight = modes.effective("acc");
        await modes.set("acc", "blocked", "admin");
        failRead(new Error("mongo down"));
        await expect(inFlight).rejects.toThrow("mongo down");
    });

    it("lets a failed read throw (the gate refuses), and caches nothing", async () => {
        const repo = repository();
        repo.get.mockRejectedValueOnce(new Error("mongo down"));
        const modes = new SpendModes({ repository: repo, forcePrepaid: false, clock: () => 0 });
        await expect(modes.effective("acc")).rejects.toThrow("mongo down");
        expect(await modes.effective("acc")).toBe("unlimited");
    });

    describe("deadline and last-known mode", () => {
        const never = () => new Promise<never>(() => undefined);

        it("gives up a read that hangs past the deadline and throws when nothing is cached", async () => {
            const repo = repository();
            repo.get.mockImplementation(never);
            const modes = new SpendModes({ repository: repo, forcePrepaid: false, clock: () => 0, readDeadlineMs: 20 });
            const started = Date.now();
            await expect(modes.effective("acc")).rejects.toThrow("spend mode read did not answer within 20 ms");
            expect(Date.now() - started).toBeLessThan(1_000);
        });

        it("uses a last-known mode younger than the grace period when the read fails", async () => {
            const repo = repository({ acc: "blocked" });
            let now = 0;
            const modes = new SpendModes({ repository: repo, forcePrepaid: false, clock: () => now, cacheTtlMs: 30_000, staleGraceMs: 300_000, readDeadlineMs: 20 });
            expect(await modes.effective("acc")).toBe("blocked");
            repo.get.mockImplementation(never);
            now = 60_000;
            expect(await modes.effective("acc")).toBe("blocked");
            repo.get.mockRejectedValueOnce(new Error("not primary"));
            now = 299_999;
            expect(await modes.effective("acc")).toBe("blocked");
        });

        it("refuses once the last-known mode is older than the grace period", async () => {
            const repo = repository({ acc: "prepaid" });
            let now = 0;
            const modes = new SpendModes({ repository: repo, forcePrepaid: false, clock: () => now, staleGraceMs: 300_000, readDeadlineMs: 20 });
            await modes.effective("acc");
            repo.get.mockRejectedValue(new Error("not primary"));
            now = 300_000;
            await expect(modes.effective("acc")).rejects.toThrow("not primary");
        });
    });

    describe("kill switch SPEND_ENFORCEMENT_FORCE_PREPAID", () => {
        it("turns unlimited (stored or missing) into prepaid", () => {
            expect(effectiveSpendMode(null, true)).toBe("prepaid");
            expect(effectiveSpendMode("unlimited", true)).toBe("prepaid");
            expect(effectiveSpendMode("prepaid", true)).toBe("prepaid");
        });

        it("never relaxes blocked", () => {
            expect(effectiveSpendMode("blocked", true)).toBe("blocked");
            expect(effectiveSpendMode("blocked", false)).toBe("blocked");
        });

        it("changes nothing when off", () => {
            expect(effectiveSpendMode(null, false)).toBe("unlimited");
            expect(effectiveSpendMode("prepaid", false)).toBe("prepaid");
        });

        it("is applied on every read, cached or not", async () => {
            const modes = new SpendModes({ repository: repository(), forcePrepaid: true, clock: () => 0 });
            expect(await modes.stored("acc")).toBeNull();
            expect(await modes.effective("acc")).toBe("prepaid");
            expect(modes.forcePrepaid).toBe(true);
        });
    });
});
