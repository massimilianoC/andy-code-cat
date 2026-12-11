/**
 * The per-network daily cap of kiosk guests (C2 §10.8) is off unless the installation sets it: a
 * totem, a school or an office behind one NAT is one network, and a default cap would refuse every
 * guest there after about one creation a day (independent review of B2, 2026-12-11).
 */
import { afterEach, describe, expect, it, vi } from "vitest";

const BASE_ENV = {
    NODE_ENV: "test",
    JWT_ACCESS_SECRET: "test-access-secret-min-32-chars-!!xyz",
    JWT_REFRESH_SECRET: "test-refresh-secret-min-32-chars-!!xy",
    EXPORT_JWT_SECRET: "test-export-secret-min-32-chars-!!xyz",
    MONGODB_URI: "mongodb://127.0.0.1:27017/placeholder",
};

describe("KIOSK_GUEST_IP_DAILY_CAP_EUR", () => {
    afterEach(() => {
        vi.unstubAllEnvs();
        vi.resetModules();
    });

    it("defaults to 0 (off)", async () => {
        for (const [key, value] of Object.entries(BASE_ENV)) vi.stubEnv(key, value);
        vi.stubEnv("KIOSK_GUEST_IP_DAILY_CAP_EUR", undefined);
        vi.resetModules();
        const { env } = await import("../config");
        expect(env.KIOSK_GUEST_IP_DAILY_CAP_EUR).toBe(0);
    });

    it("takes the value the installation sets", async () => {
        for (const [key, value] of Object.entries(BASE_ENV)) vi.stubEnv(key, value);
        vi.stubEnv("KIOSK_GUEST_IP_DAILY_CAP_EUR", "0.5");
        vi.resetModules();
        const { env } = await import("../config");
        expect(env.KIOSK_GUEST_IP_DAILY_CAP_EUR).toBe(0.5);
    });
});
