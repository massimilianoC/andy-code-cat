import { describe, expect, it } from "vitest";
import { EmailLog, decodeEmailLogCursor } from "../EmailLog";
import { hashEmail } from "../emailAddress";
import type { EmailLogQuery, EmailOutboxItem } from "../../../domain/email/Email";

const base = Date.parse("2026-12-01T10:00:00.000Z");

function item(n: number): EmailOutboxItem {
    return {
        id: `e-${n}`, type: "form_owner_notice", idempotencyKey: `k${n}`, ownerUserId: "o", projectId: "p",
        toMasked: "ow***@example.com", toHash: "h", status: "failed", attempts: 5,
        nextAttemptAt: new Date(base), createdAt: new Date(base - n * 1000), failedAt: new Date(base),
        lastErrorCode: "550",
        message: { to: "owner@example.com", subject: "secret subject", text: "secret body" },
    };
}

describe("EmailLog", () => {
    it("hashes the searched address, pages newest first and never returns a body", async () => {
        const queries: EmailLogQuery[] = [];
        const log = new EmailLog({
            outbox: {
                search: async (query) => { queries.push(query); return [item(1), item(2), item(3)].slice(0, query.limit); },
                requeueFailed: async () => true,
            },
        });
        const page = await log.search({ email: "Owner@Example.com", limit: 2 });
        expect(queries[0]).toMatchObject({ toHash: hashEmail("owner@example.com"), limit: 3 });
        expect(page.items.map((entry) => entry.id)).toEqual(["e-1", "e-2"]);
        expect(page.nextBefore).toBe(`${new Date(base - 2000).toISOString()}_e-2`);
        expect(JSON.stringify(page)).not.toMatch(/secret|owner@example\.com/);
    });

    it("passes the cursor and reports whether a retry was accepted", async () => {
        const queries: EmailLogQuery[] = [];
        const log = new EmailLog({
            outbox: { search: async (query) => { queries.push(query); return []; }, requeueFailed: async (id) => id === "e-1" },
        });
        await log.search({ before: "2026-12-01T09:00:00.000Z_e-9", limit: 10 });
        expect(queries[0]!.before).toEqual({ createdAt: new Date("2026-12-01T09:00:00.000Z"), id: "e-9" });
        expect(await log.retry("e-1")).toEqual({ requeued: true });
        expect(await log.retry("e-2")).toEqual({ requeued: false });
        expect(decodeEmailLogCursor("garbage")).toBeUndefined();
    });
});
