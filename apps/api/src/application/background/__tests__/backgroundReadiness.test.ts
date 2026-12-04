import { describe, expect, it } from "vitest";
import { isWorkerOnline, WORKER_STALE_MS } from "../workerLiveness";

describe("background readiness", () => {
    const now = new Date("2026-12-04T16:00:00Z");
    it("no heartbeat ever: offline", () => {
        expect(isWorkerOnline(null, now)).toBe(false);
    });
    it("recent heartbeat: online", () => {
        expect(isWorkerOnline(new Date(now.getTime() - 5_000), now)).toBe(true);
    });
    it("stale heartbeat: offline", () => {
        expect(isWorkerOnline(new Date(now.getTime() - WORKER_STALE_MS - 1), now)).toBe(false);
    });
});
