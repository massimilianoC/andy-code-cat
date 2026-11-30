import { describe, expect, it, vi } from "vitest";
import { ArcadeSaveBridge, type ArcadeSaveApi } from "../arcadeSaveBridge";

const apiError = (code: string) => Object.assign(new Error(code), { code });

function fakeApi(stored: Record<string, { value: unknown; revision: number }> = {}): ArcadeSaveApi & { calls: string[] } {
    const calls: string[] = [];
    return {
        calls,
        list: vi.fn(async () => ({
            entries: Object.entries(stored).map(([key, entry]) => ({ key, revision: entry.revision, sizeBytes: 1, updatedAt: "" })),
            limits: { maxValueBytes: 65536, maxKeysPerPlayer: 20 },
        })),
        load: vi.fn(async (key: string) => {
            calls.push(`load ${key}`);
            const entry = stored[key];
            if (!entry) throw apiError("STATE_NOT_FOUND");
            return { key, value: entry.value, revision: entry.revision, sizeBytes: 1, updatedAt: "" };
        }),
        put: vi.fn(async (key: string, value: unknown, revision: number) => {
            calls.push(`put ${key}@${revision}`);
            const entry = stored[key];
            if ((entry?.revision ?? 0) !== revision) throw apiError("STATE_REVISION_STALE");
            stored[key] = { value, revision: revision + 1 };
            return { key, revision: revision + 1, sizeBytes: 1, updatedAt: "" };
        }),
        remove: vi.fn(async (key: string, revision: number) => {
            calls.push(`remove ${key}@${revision}`);
            if (stored[key]?.revision !== revision) throw apiError(stored[key] ? "STATE_REVISION_STALE" : "STATE_NOT_FOUND");
            delete stored[key];
        }),
    };
}

describe("ArcadeSaveBridge", () => {
    it("names the revision it knows on every write, starting from the keys already saved", async () => {
        const api = fakeApi({ "slot-1": { value: { level: 1 }, revision: 4 } });
        const bridge = new ArcadeSaveBridge(api);
        expect(await bridge.handle({ type: "save", id: "s1", key: "slot-1", value: { level: 2 } })).toEqual({ type: "saveResult", id: "s1", ok: true });
        expect(await bridge.handle({ type: "save", id: "s2", key: "new", value: 1 })).toEqual({ type: "saveResult", id: "s2", ok: true });
        expect(api.calls).toEqual(["put slot-1@4", "put new@0"]);
    });

    it("runs requests one at a time, so back-to-back autosaves do not collide", async () => {
        const api = fakeApi();
        const bridge = new ArcadeSaveBridge(api);
        const results = await Promise.all([1, 2, 3].map((n) => bridge.handle({ type: "save", id: `s${n}`, key: "auto", value: n })));
        expect(results.every((result) => result.ok)).toBe(true);
        expect(api.calls).toEqual(["put auto@0", "put auto@1", "put auto@2"]);
    });

    it("answers a missing key with null on load and false on remove", async () => {
        const bridge = new ArcadeSaveBridge(fakeApi());
        expect(await bridge.handle({ type: "load", id: "s1", key: "none" })).toEqual({ type: "saveResult", id: "s1", ok: true, value: null });
        expect(await bridge.handle({ type: "remove", id: "s2", key: "none" })).toEqual({ type: "saveResult", id: "s2", ok: true, value: false });
    });

    it("passes a stale write back to the game instead of overwriting, and recovers after a load", async () => {
        const stored = { "slot-1": { value: "mine", revision: 1 } };
        const api = fakeApi(stored);
        const bridge = new ArcadeSaveBridge(api);
        await bridge.handle({ type: "load", id: "s0", key: "slot-1" });
        stored["slot-1"] = { value: "other tab", revision: 2 };
        expect(await bridge.handle({ type: "save", id: "s1", key: "slot-1", value: "late" })).toEqual({ type: "saveResult", id: "s1", ok: false, code: "STATE_REVISION_STALE" });
        expect(stored["slot-1"].value).toBe("other tab");
        expect(await bridge.handle({ type: "load", id: "s2", key: "slot-1" })).toMatchObject({ ok: true, value: "other tab" });
        expect(await bridge.handle({ type: "save", id: "s3", key: "slot-1", value: "merged" })).toMatchObject({ ok: true });
    });

    it("reports an unknown failure as unavailable", async () => {
        const api = fakeApi();
        api.load = vi.fn(async () => { throw new Error("network down"); });
        expect(await new ArcadeSaveBridge(api).handle({ type: "load", id: "s1", key: "x" })).toEqual({ type: "saveResult", id: "s1", ok: false, code: "STATE_UNAVAILABLE" });
    });
});
