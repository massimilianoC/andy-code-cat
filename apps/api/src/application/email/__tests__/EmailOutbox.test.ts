import { describe, expect, it } from "vitest";
import { EmailOutboxDrainer, EmailQueue, EMAIL_RETRY_DELAYS_MS } from "../EmailOutbox";
import { EmailSendError, type EmailOutboxItem } from "../../../domain/email/Email";
import { hashEmail, isPlainEmail, maskEmail } from "../emailAddress";

const now = new Date("2026-12-01T10:00:00.000Z");

function item(attempts: number, withBody = true): EmailOutboxItem {
    return {
        id: "e-1", type: "form_owner_notice", idempotencyKey: "k", ownerUserId: "o", projectId: "p",
        toMasked: "ow***@example.com", toHash: "h", status: "sending", attempts, nextAttemptAt: now, createdAt: now,
        ...(withBody ? { message: { to: "owner@example.com", subject: "s", text: "t" } } : {}),
    };
}

function outbox(items: EmailOutboxItem[]) {
    const log: Array<[string, ...unknown[]]> = [];
    return {
        log,
        repo: {
            claimDue: async () => items,
            releaseClaim: async (id: string) => { log.push(["released", id]); },
            countDue: async () => 0,
            dropFailedBodies: async () => 0,
            markSent: async (id: string, messageId?: string) => { log.push(["sent", id, messageId]); },
            markFailed: async (id: string, error: { code: string }, retryAt: Date | null) => { log.push(["failed", id, error.code, retryAt]); },
            markExpired: async (id: string) => { log.push(["expired", id]); },
            expireSecrets: async () => 0,
        },
    };
}

/** A day far below the cap: every slot is granted. */
const underCap = {
    dailyCap: async () => 90,
    dailySends: {
        get: async (day: string) => ({ day, total: 0, byPriority: { critical: 0, transactional: 0, bulk: 0 }, criticalHeld: 0 }),
        reserve: async () => true,
        noteCriticalHeld: async () => undefined,
    },
};

describe("EmailOutboxDrainer", () => {
    it("marks a delivered message sent", async () => {
        const { log, repo } = outbox([item(1)]);
        await new EmailOutboxDrainer({ ...underCap, outbox: repo, sender: { send: async () => ({ messageId: "<m@x>" }) }, now: () => now }).tick();
        expect(log).toEqual([["sent", "e-1", "<m@x>"]]);
    });

    it("retries a temporary failure with backoff, gives up after the last delay", async () => {
        const temporary = { send: async () => { throw new EmailSendError("421", true, "try later"); } };
        const first = outbox([item(1)]);
        await new EmailOutboxDrainer({ ...underCap, outbox: first.repo, sender: temporary, now: () => now }).tick();
        expect(first.log).toEqual([["failed", "e-1", "421", new Date(now.getTime() + EMAIL_RETRY_DELAYS_MS[0]!)]]);
        const last = outbox([item(EMAIL_RETRY_DELAYS_MS.length + 1)]);
        await new EmailOutboxDrainer({ ...underCap, outbox: last.repo, sender: temporary, now: () => now }).tick();
        expect(last.log).toEqual([["failed", "e-1", "421", null]]);
    });

    it("does not retry a permanent rejection or a message without body", async () => {
        const rejected = outbox([item(1)]);
        await new EmailOutboxDrainer({ ...underCap, outbox: rejected.repo, sender: { send: async () => { throw new EmailSendError("550", false, "no"); } }, now: () => now }).tick();
        expect(rejected.log).toEqual([["failed", "e-1", "550", null]]);
        const empty = outbox([item(1, false)]);
        await new EmailOutboxDrainer({ ...underCap, outbox: empty.repo, sender: { send: async () => ({}) }, now: () => now }).tick();
        expect(empty.log).toEqual([["failed", "e-1", "NO_BODY", null]]);
    });
});

describe("EmailOutboxDrainer and mails that carry a secret", () => {
    const secretItem = (expiresAt: Date): EmailOutboxItem => ({ ...item(1), type: "account_password_reset", secretExpiresAt: expiresAt });

    it("sends a token mail while its token is valid", async () => {
        const { log, repo } = outbox([secretItem(new Date(now.getTime() + 60_000))]);
        await new EmailOutboxDrainer({ ...underCap, outbox: repo, sender: { send: async () => ({ messageId: "<m@x>" }) }, now: () => now }).tick();
        expect(log).toEqual([["sent", "e-1", "<m@x>"]]);
    });

    it("marks a token mail expired instead of sending a dead link, without taking a slot", async () => {
        const { log, repo } = outbox([secretItem(now)]);
        let handedOver = 0;
        let reserved = 0;
        const dailySends = { ...underCap.dailySends, reserve: async () => { reserved += 1; return true; } };
        await new EmailOutboxDrainer({ ...underCap, dailySends, outbox: repo, sender: { send: async () => { handedOver += 1; return {}; } }, now: () => now }).tick();
        expect(log).toEqual([["expired", "e-1"]]);
        expect(handedOver).toBe(0);
        expect(reserved).toBe(0);
    });

    it("expires the queued token mails at every tick", async () => {
        let expiredAt: Date | undefined;
        const { repo } = outbox([]);
        await new EmailOutboxDrainer({
            ...underCap,
            outbox: { ...repo, expireSecrets: async (at: Date) => { expiredAt = at; return 2; } },
            sender: { send: async () => ({}) },
            now: () => now,
        }).tick();
        expect(expiredAt).toEqual(now);
    });
});

describe("EmailQueue", () => {
    const message = { type: "form_owner_notice" as const, idempotencyKey: "k", ownerUserId: "o", projectId: "p", message: { to: "a@b.it", subject: "s", text: "t" } };

    it("queues under the hourly cap and refuses above it", async () => {
        const repo = (count: number, inserted = true) => ({ countSince: async () => count, enqueue: async () => inserted });
        expect(await new EmailQueue({ outbox: repo(29), perProjectPerHour: 30, now: () => now }).enqueue(message)).toBe("queued");
        expect(await new EmailQueue({ outbox: repo(30), perProjectPerHour: 30, now: () => now }).enqueue(message)).toBe("capped");
        expect(await new EmailQueue({ outbox: repo(0, false), perProjectPerHour: 30, now: () => now }).enqueue(message)).toBe("duplicate");
    });
});

describe("e-mail addresses", () => {
    it("masks, hashes case-insensitively and accepts plain addresses only", () => {
        expect(maskEmail("massimo@example.com")).toBe("ma***@example.com");
        expect(hashEmail("A@B.it")).toBe(hashEmail("a@b.it"));
        expect(isPlainEmail("a@b.it")).toBe(true);
        expect(isPlainEmail("Ada <a@b.it>")).toBe(false);
        expect(isPlainEmail("a@b.it, c@d.it")).toBe(false);
    });
});
