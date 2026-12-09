/**
 * The drainer under the daily cap, with in-memory ports: slots are taken before the hand-off, a
 * refused slot gives the item back, and critical e-mail held by a full day is reported once.
 * No kind is critical yet, so the test adds one to the contracts' list (the drainer reads the map).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EmailOutboxItem } from "../../../domain/email/Email";
import { EmailOutboxDrainer } from "../EmailOutbox";
import { EMAIL_PRIORITY_RANK, emailPriorityOf } from "../../../domain/email/emailPriority";

// Hoisted above the imports by vitest.
vi.mock("@andy-code-cat/contracts", async (importOriginal) => {
    const original = await importOriginal<typeof import("@andy-code-cat/contracts")>();
    return {
        ...original,
        EMAIL_TYPES: [...original.EMAIL_TYPES, "test_security_code"],
        EMAIL_TYPE_PRIORITY: { ...original.EMAIL_TYPE_PRIORITY, test_security_code: "critical" },
    };
});

const KIND = { critical: "test_security_code", transactional: "form_owner_notice", bulk: "cost_statement_closed" } as const;
type Priority = keyof typeof KIND;

function memoryOutbox() {
    const items: Array<EmailOutboxItem & { rank: number }> = [];
    let clock = 0;
    return {
        items,
        add(priority: Priority, name: string, at: Date) {
            clock += 1;
            items.push({
                id: name, type: KIND[priority] as EmailOutboxItem["type"], rank: EMAIL_PRIORITY_RANK[priority], idempotencyKey: name, ownerUserId: "o",
                toMasked: "a***@example.com", toHash: "h", status: "queued", attempts: 0, nextAttemptAt: at,
                createdAt: new Date(at.getTime() + clock), message: { to: "a@example.com", subject: name, text: "t" },
            });
        },
        repo: {
            async claimDue(now: Date, _lease: number, limit: number, maxRank: number) {
                const due = items
                    .filter((item) => item.status === "queued" && item.nextAttemptAt <= now && item.rank <= maxRank)
                    .sort((a, b) => a.rank - b.rank || a.createdAt.getTime() - b.createdAt.getTime())
                    .slice(0, limit);
                for (const item of due) { item.status = "sending"; item.attempts += 1; }
                return due.map((item) => ({ ...item }));
            },
            async releaseClaim(id: string) {
                const item = items.find((candidate) => candidate.id === id)!;
                item.status = "queued";
                item.attempts -= 1;
            },
            async countDue(now: Date, rank: number) {
                return items.filter((item) => item.status === "queued" && item.nextAttemptAt <= now && item.rank === rank).length;
            },
            async markSent(id: string) { items.find((item) => item.id === id)!.status = "sent"; },
            async markFailed(id: string) { items.find((item) => item.id === id)!.status = "failed"; },
            async dropFailedBodies() { return 0; },
        },
    };
}

function memoryDays() {
    const days = new Map<string, { total: number; held: number }>();
    const of = (day: string) => days.get(day) ?? days.set(day, { total: 0, held: 0 }).get(day)!;
    return {
        days,
        repo: {
            async get(day: string) {
                const entry = of(day);
                return { day, total: entry.total, byPriority: { critical: 0, transactional: 0, bulk: 0 }, criticalHeld: entry.held };
            },
            async reserve(day: string, _priority: string, limit: number) {
                const entry = of(day);
                if (entry.total >= limit) return false;
                entry.total += 1;
                return true;
            },
            async noteCriticalHeld(day: string, count: number) {
                const entry = of(day);
                entry.held = Math.max(entry.held, count);
            },
        },
    };
}

const morning = new Date("2026-12-09T08:00:00.000Z");

function setup(cap: number) {
    const outbox = memoryOutbox();
    const days = memoryDays();
    const sent: string[] = [];
    let now = morning;
    const drainer = new EmailOutboxDrainer({
        outbox: outbox.repo,
        dailySends: days.repo,
        dailyCap: async () => cap,
        sender: { send: async (message) => { sent.push(message.subject); return {}; } },
        now: () => now,
    });
    return { outbox, days, sent, drainer, at: (iso: string) => { now = new Date(iso); } };
}

afterEach(() => vi.restoreAllMocks());

describe("EmailOutboxDrainer under the daily cap", () => {
    it("knows the test kind as critical", () => {
        expect(emailPriorityOf(KIND.critical as never)).toBe("critical");
    });

    it("sends critical first, then transactional, and stops bulk at its limit; the rest stays queued", async () => {
        const { outbox, sent, drainer } = setup(10); // limits: critical 10, transactional 8, bulk 6
        for (const name of ["b1", "b2", "b3", "b4", "b5"]) outbox.add("bulk", name, morning);
        for (const name of ["t1", "t2", "t3"]) outbox.add("transactional", name, morning);
        for (const name of ["c1", "c2"]) outbox.add("critical", name, morning);
        expect(await drainer.tick()).toBe(6);
        expect(sent).toEqual(["c1", "c2", "t1", "t2", "t3", "b1"]);
        const left = outbox.items.filter((item) => item.status === "queued");
        expect(left.map((item) => item.id)).toEqual(["b2", "b3", "b4", "b5"]);
        // A refused slot gives the item back untouched: the claim's attempt is undone.
        expect(left.every((item) => item.attempts === 0)).toBe(true);
    });

    it("keeps the reserve for critical mail, then reports held critical mail once per change", async () => {
        const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
        const { outbox, days, sent, drainer } = setup(10);
        for (let i = 1; i <= 9; i += 1) outbox.add("transactional", `t${i}`, morning);
        await drainer.tick();
        expect(sent).toHaveLength(8); // transactional stops at 8, the last 2 slots are critical only
        for (const name of ["c1", "c2", "c3"]) outbox.add("critical", name, morning);
        await drainer.tick();
        expect(sent.slice(8)).toEqual(["c1", "c2"]);
        expect(outbox.items.find((item) => item.id === "c3")!.status).toBe("queued");
        expect(days.days.get("2026-12-09")).toEqual({ total: 10, held: 1 });
        expect(error).toHaveBeenCalledTimes(1);
        expect(error.mock.calls[0]![1]).toMatchObject({ day: "2026-12-09", cap: 10, held: 1, resetsAt: "2026-12-09T23:00:00.000Z" });

        // A full day: nothing is claimed, the same held count is not logged again…
        expect(await drainer.tick()).toBe(0);
        expect(error).toHaveBeenCalledTimes(1);
        // …a larger one is.
        outbox.add("critical", "c4", morning);
        await drainer.tick();
        expect(error).toHaveBeenCalledTimes(2);
        expect(days.days.get("2026-12-09")!.held).toBe(2);
    });

    it("starts the next Europe/Rome day with the held critical mail, then the oldest of each priority", async () => {
        vi.spyOn(console, "error").mockImplementation(() => undefined);
        const { outbox, sent, drainer, at } = setup(6); // limits: critical 6, transactional 5, bulk 4
        for (const name of ["b1", "b2"]) outbox.add("bulk", name, morning);
        for (const name of ["t1", "t2", "t3"]) outbox.add("transactional", name, morning);
        for (const name of ["c1", "c2"]) outbox.add("critical", name, morning);
        await drainer.tick();
        expect(sent).toEqual(["c1", "c2", "t1", "t2", "t3"]);
        for (const name of ["c3", "c4"]) outbox.add("critical", name, morning);
        await drainer.tick();
        expect(sent.slice(5)).toEqual(["c3"]);
        at("2026-12-09T22:59:59.000Z"); // still 9 December in Rome
        expect(await drainer.tick()).toBe(0);
        at("2026-12-09T23:00:00.000Z"); // midnight in Rome: a new day
        await drainer.tick();
        expect(sent.slice(6)).toEqual(["c4", "b1", "b2"]);
        expect(outbox.items.filter((item) => item.status === "queued")).toEqual([]);
    });
});
