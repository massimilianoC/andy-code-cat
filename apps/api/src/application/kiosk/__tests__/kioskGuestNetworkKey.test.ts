/** The guest network's key on the ledger (C2 §10.8, review should-fix 8). */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
    process.env.NODE_ENV = "test";
    process.env.JWT_ACCESS_SECRET ??= "test-access-secret-min-32-chars-!!xyz";
    process.env.JWT_REFRESH_SECRET ??= "test-refresh-secret-min-32-chars-!!xy";
    process.env.EXPORT_JWT_SECRET ??= "test-export-secret-min-32-chars-!!xyz";
    process.env.MONGODB_URI ??= "mongodb://127.0.0.1:27017/placeholder";
});

import { kioskGuestNetworkKey } from "../KioskGuestCreation";
import { hashSubmitterIp } from "../../forms/SubmitPublishedForm";

const SALT = "salt-of-this-install";

describe("kioskGuestNetworkKey", () => {
    it("is the same for one network all through one Rome day, so the daily cap sums its rows", () => {
        // 00:30 and 23:30 Rome time on 11 December (UTC+1).
        const morning = kioskGuestNetworkKey(SALT, "203.0.113.7", new Date("2026-12-10T23:30:00Z"));
        const night = kioskGuestNetworkKey(SALT, "203.0.113.7", new Date("2026-12-11T22:30:00Z"));
        expect(morning).toBe(night);
        expect(morning).toMatch(/^[0-9a-f]{64}$/);
    });

    it("changes with the Rome day, so a network's rows cannot be linked across days", () => {
        const before = kioskGuestNetworkKey(SALT, "203.0.113.7", new Date("2026-12-11T22:59:59Z"));
        const after = kioskGuestNetworkKey(SALT, "203.0.113.7", new Date("2026-12-11T23:00:00Z"));
        expect(before).not.toBe(after);
    });

    it("is unrelated to the form-submission hash of the same address and salt, and differs per network and salt", () => {
        const now = new Date("2026-12-11T10:00:00Z");
        const key = kioskGuestNetworkKey(SALT, "203.0.113.7", now);
        expect(key).not.toBe(hashSubmitterIp(SALT, "203.0.113.7"));
        expect(key).not.toBe(kioskGuestNetworkKey(SALT, "203.0.113.8", now));
        expect(key).not.toBe(kioskGuestNetworkKey("another-salt", "203.0.113.7", now));
    });
});
