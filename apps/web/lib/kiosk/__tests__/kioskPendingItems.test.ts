/**
 * The kiosk's closed open items (docs/specs/KIOSK_MODE.md §11): the guest run ticket in a header,
 * the visitor's runs as the Arcade library's "being written" rows, the Arcade's runs recognised by
 * the default kiosk's id, the shared gamepad remapping, and the kiosk dictionary without dead keys.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ARCADE_PROMPT_PREFIX, KIOSK_GUEST_TICKET_HEADER, computeBackgroundRunProgress } from "@andy-code-cat/contracts";
import { getKioskGuestRun } from "@/lib/api/kiosks";
import { isArcadeRun } from "@/lib/arcade/arcadeRecipe";
import { ARCADE_ACTIONS, DEFAULT_BINDINGS } from "@/lib/arcade/gamepad";
import { applyRemapBinding, startRemap } from "@/lib/arcade/remap";
import { KIOSK_GUEST_RUN_EXPECTED_MS, kioskGuestRunsAsWriting, readKioskGuestRuns } from "../kioskGuest";

afterEach(() => { vi.unstubAllGlobals(); });

describe("a guest run's progress read", () => {
    it("sends the ticket in the X-Kiosk-Ticket header, never in the URL", async () => {
        const fetchMock = vi.fn(async () => new Response(JSON.stringify({ run: { runId: "r1", phase: "working" } }), { status: 200 }));
        vi.stubGlobal("fetch", fetchMock);
        const ticket = "eyJrIjoicnVuIn0.c2lnbmF0dXJl";
        await getKioskGuestRun("sala-giochi", "r1", ticket);
        const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
        expect(url).toMatch(/\/v1\/kiosks\/sala-giochi\/guest-runs\/r1$/);
        expect(url).not.toContain("ticket");
        expect(url).not.toContain(ticket);
        expect((init.headers as Record<string, string>)[KIOSK_GUEST_TICKET_HEADER]).toBe(ticket);
    });
});

describe("the visitor's runs as 'being written' rows", () => {
    const now = Date.parse("2026-12-10T10:00:00Z");

    it("shows only the runs being made, with the proposal's title and nothing a guest is not told", () => {
        const rows = kioskGuestRunsAsWriting([
            { runId: "r1", ticket: "t1", phase: "working", title: "Gatto Spaziale", startedAt: "2026-12-10T09:58:00Z" },
            { runId: "r2", ticket: "t2", phase: "pending", title: "Waiting" },
            { runId: "r3", ticket: "t3", phase: "working" },
            { runId: "r4", ticket: "", phase: "failed" },
        ], now);
        expect(rows.map((row) => row.id)).toEqual(["r1", "r3"]);
        expect(rows[0]).toMatchObject({ id: "r1", projectName: "Gatto Spaziale", status: "generating", prompt: "", projectId: "", costEur: 0 });
        expect(rows[1]).not.toHaveProperty("projectName");
        // The ticket never reaches the row.
        expect(JSON.stringify(rows)).not.toMatch(/"t1"|"t3"/);
    });

    it("estimates the progress from when the page started the run, never past 99%", () => {
        const [twoMinutes] = kioskGuestRunsAsWriting([{ runId: "r1", ticket: "t", phase: "working", startedAt: new Date(now - 2 * 60_000).toISOString() }], now);
        const progress = computeBackgroundRunProgress(twoMinutes!, now);
        expect(progress.percent).toBe(Math.round((2 * 60_000 / KIOSK_GUEST_RUN_EXPECTED_MS) * 100));
        expect(progress.remainingMs).toBe(KIOSK_GUEST_RUN_EXPECTED_MS - 2 * 60_000);
        const [late] = kioskGuestRunsAsWriting([{ runId: "r1", ticket: "t", phase: "working", startedAt: new Date(now - 60 * 60_000).toISOString() }], now);
        expect(computeBackgroundRunProgress(late!, now).percent).toBeLessThanOrEqual(99);
        // A run kept without a start time (an earlier page), or with a clock ahead: starts now.
        for (const startedAt of [undefined, "not a date", new Date(now + 60_000).toISOString()]) {
            const [row] = kioskGuestRunsAsWriting([{ runId: "r", ticket: "t", phase: "working", ...(startedAt ? { startedAt } : {}) }], now);
            expect(row!.startedAt, String(startedAt)).toBe(new Date(now).toISOString());
            expect(computeBackgroundRunProgress(row!, now).percent).toBe(0);
        }
    });

    it("keeps the start time across reloads and drops a malformed one", () => {
        const storage = { getItem: () => JSON.stringify([{ runId: "r", ticket: "t", phase: "working", startedAt: "2026-12-10T09:58:00Z" }, { runId: "s", ticket: "t", phase: "working", startedAt: 42 }]) };
        const [kept, odd] = readKioskGuestRuns("fiera", storage);
        expect(kept?.startedAt).toBe("2026-12-10T09:58:00Z");
        expect(odd?.startedAt).toBeUndefined();
    });
});

describe("the Arcade's runs", () => {
    const arcade = "a".repeat(24);
    const other = "b".repeat(24);

    it("are recognised by the default kiosk's id, whatever the generator writes", () => {
        expect(isArcadeRun({ kioskId: arcade, prompt: "Create a school website." }, arcade)).toBe(true);
        expect(isArcadeRun({ kioskId: other, prompt: `${ARCADE_PROMPT_PREFIX} a platformer.` }, arcade)).toBe(false);
    });

    it("fall back to the Arcade generator's opening line for runs without a kiosk, or while the default kiosk is unknown", () => {
        expect(isArcadeRun({ prompt: `${ARCADE_PROMPT_PREFIX} a platformer.` }, arcade)).toBe(true);
        expect(isArcadeRun({ prompt: "Create a school website." }, arcade)).toBe(false);
        expect(isArcadeRun({ kioskId: other, prompt: `${ARCADE_PROMPT_PREFIX} a platformer.` }, null)).toBe(true);
        expect(isArcadeRun({ kioskId: arcade, prompt: "Create a school website." }, null)).toBe(false);
    });

    it("never include workspace turns", () => {
        expect(isArcadeRun({ kind: "turn", kioskId: arcade, prompt: `${ARCADE_PROMPT_PREFIX} x` }, arcade)).toBe(false);
    });
});

describe("remapping a gamepad (the Arcade's controls screen, also the kiosk's)", () => {
    it("asks every action in order, starting from the defaults, and hands back the bindings after the last", () => {
        let state = startRemap(1);
        expect(state).toEqual({ padIndex: 1, step: 0, bindings: DEFAULT_BINDINGS });
        let completed = null;
        ARCADE_ACTIONS.forEach((_, index) => {
            const result = applyRemapBinding(state, { kind: "button", index: 20 + index });
            if (index < ARCADE_ACTIONS.length - 1) {
                expect(result.completed).toBeNull();
                expect(result.next?.step).toBe(index + 1);
                state = result.next!;
            } else {
                expect(result.next).toBeNull();
                completed = result.completed;
            }
        });
        expect(completed).toEqual(Object.fromEntries(ARCADE_ACTIONS.map((action, index) => [action, [{ kind: "button", index: 20 + index }]])));
        // The defaults themselves are never changed.
        expect(DEFAULT_BINDINGS.up).not.toEqual([{ kind: "button", index: 20 }]);
    });
});

describe("the kiosk dictionary", () => {
    const webRoot = path.resolve(__dirname, "../../..");
    const flat = (value: unknown, prefix = ""): string[] => Object.entries(value as Record<string, unknown>).flatMap(([key, child]) => {
        const name = prefix ? `${prefix}.${key}` : key;
        return child && typeof child === "object" ? flat(child, name) : [name];
    });
    const sources = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
        const full = path.join(dir, name);
        if (statSync(full).isDirectory()) return name === "__tests__" || name === "node_modules" ? [] : sources(full);
        return /\.tsx?$/.test(name) ? [full] : [];
    });

    it("has every kiosk key the code names, in both languages, and none of the retired editors' screens", () => {
        const named = new Set<string>();
        for (const file of ["app", "components", "lib"].flatMap((dir) => sources(path.join(webRoot, dir)))) {
            for (const match of readFileSync(file, "utf8").matchAll(/["'`](kiosk(?:Hub|Guest|Totem)?\.[A-Za-z0-9_.]+[A-Za-z0-9_])["'`]/g)) named.add(match[1]!);
        }
        expect(named.size).toBeGreaterThan(50);
        for (const lang of ["it", "en"]) {
            const keys = new Set(flat(JSON.parse(readFileSync(path.join(webRoot, "i18n", `${lang}.json`), "utf8"))));
            const missing = [...named].filter((key) => !keys.has(key) && !keys.has(`${key}_one`));
            expect(missing, lang).toEqual([]);
            expect([...keys].filter((key) => /^kiosk\.(owner|editor|runStatus|status)\./.test(key)), lang).toEqual([]);
        }
    });
});
