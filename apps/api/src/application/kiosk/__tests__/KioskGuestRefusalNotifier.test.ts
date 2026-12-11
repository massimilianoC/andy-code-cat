/**
 * The kiosk owner's notice when guests are refused (C2): the real reason, at most once per kiosk per
 * hour, and never an error for the guest's request.
 */
import { describe, expect, it, vi } from "vitest";
import { KIOSK_GUEST_REFUSAL_NOTICE_MS, KioskGuestRefusalNotifier } from "../KioskGuestRefusalNotifier";
import type { NotificationThrottleRepository } from "../../../domain/repositories/NotificationThrottleRepository";

function memoryThrottle(): NotificationThrottleRepository {
    const held = new Map<string, Date>();
    return {
        async tryAcquire(key, until, now) {
            const current = held.get(key);
            if (current && current.getTime() > now.getTime()) return false;
            held.set(key, until);
            return true;
        },
    };
}

const KIOSK = { id: "k-1", ownerUserId: "owner-1", title: "Sala giochi", settings: { guestMonthlySpendCapEur: 5, guestMonthlyCreations: 30 } } as never;

describe("kiosk guest refusal notice", () => {
    it("tells the owner the real reason, once per kiosk and reason per hour", async () => {
        let now = new Date("2026-12-11T10:00:00Z");
        const emit = vi.fn(async (_input: { message: string }) => undefined);
        const notifier = new KioskGuestRefusalNotifier({ throttle: memoryThrottle(), emit, now: () => now });

        expect(await notifier.notify(KIOSK, "rejected_kiosk_spend_cap")).toBe(true);
        expect(await notifier.notify(KIOSK, "rejected_kiosk_spend_cap")).toBe(false);
        expect(await notifier.notify({ ...(KIOSK as object), id: "k-2" } as never, "rejected_kiosk_spend_cap")).toBe(true);
        expect(emit).toHaveBeenCalledTimes(2);
        expect(emit.mock.calls[0]![0]).toMatchObject({
            userId: "owner-1", projectId: "k-1", audience: "user", sourceEventType: "kiosk_guest_refused",
            metadata: { kioskId: "k-1", reason: "rejected_kiosk_spend_cap" },
        });
        expect(emit.mock.calls[0]![0].message).toContain("5.00 €");

        // Another reason within the hour is news: told (review should-fix 7).
        expect(await notifier.notify(KIOSK, "rejected_balance")).toBe(true);
        expect(emit.mock.calls[2]![0].message).toContain("crediti di servizio");
        expect(await notifier.notify(KIOSK, "rejected_balance")).toBe(false);

        now = new Date(now.getTime() + KIOSK_GUEST_REFUSAL_NOTICE_MS + 1);
        expect(await notifier.notify(KIOSK, "rejected_kiosk_spend_cap")).toBe(true);
        expect(emit).toHaveBeenCalledTimes(4);
    });

    it("says a network cap suspends everyone on that network, never that other visitors can go on", async () => {
        const emit = vi.fn(async (_input: { message: string }) => undefined);
        const notifier = new KioskGuestRefusalNotifier({ throttle: memoryThrottle(), emit, now: () => new Date() });
        await notifier.notify(KIOSK, "rejected_ip_spend_cap", { networkCapEur: 0.5 });
        const message = emit.mock.calls[0]![0].message;
        expect(message).toContain("0.50 €");
        expect(message).toContain("stessa connessione");
        expect(message).not.toContain("Gli altri visitatori possono continuare");
    });

    it("never throws: a notice that cannot be written does not touch the guest's answer", async () => {
        const notifier = new KioskGuestRefusalNotifier({
            throttle: { tryAcquire: async () => { throw new Error("mongo down"); } },
            emit: async () => undefined,
            now: () => new Date(),
        });
        await expect(notifier.notify(KIOSK, "rejected_ip_spend_cap", { networkCapEur: 0.5 })).resolves.toBe(false);
    });
});
