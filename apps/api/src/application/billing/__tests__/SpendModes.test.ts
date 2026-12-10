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

    it("lets a failed read throw (the gate refuses), and caches nothing", async () => {
        const repo = repository();
        repo.get.mockRejectedValueOnce(new Error("mongo down"));
        const modes = new SpendModes({ repository: repo, forcePrepaid: false, clock: () => 0 });
        await expect(modes.effective("acc")).rejects.toThrow("mongo down");
        expect(await modes.effective("acc")).toBe("unlimited");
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
