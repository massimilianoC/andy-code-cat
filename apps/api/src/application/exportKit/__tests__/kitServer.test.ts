/**
 * The export kit's standalone server, run as shipped: generated source, real `node`, ephemeral
 * port (PROMPT_PIPELINE_AND_CONTRACTS_REVIEW §9.6, §9.8 kit step 1 gates).
 */
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { validateFormSubmission } from "@andy-code-cat/contracts";
import { buildKitServerSource, KIT_FORMS_FILE, KIT_STATE_FILE } from "../kitServer";
import { CONTACT_FORM, dumpLines, request, runKit, writeKit, type RunningKit } from "./kitHarness";

const kits: RunningKit[] = [];
async function start(options: Parameters<typeof writeKit>[0] = {}): Promise<RunningKit> {
    const kit = await runKit(writeKit(options));
    kits.push(kit);
    return kit;
}
afterAll(async () => {
    for (const kit of kits) {
        await kit.stop();
        fs.rmSync(kit.dir, { recursive: true, force: true });
    }
});

const same = (kit: RunningKit) => ({ Origin: kit.base });

/**
 * One table, two hosts: every submission is judged by the platform's validator (the contracts
 * function the submit route uses) and by the kit server, and the answers must agree.
 */
const SUBMISSIONS: Array<Record<string, unknown>> = [
    { name: "Ada", email: "ada@example.com", privacy: true },
    { name: "  Ada  ", email: "ada@example.com", privacy: "on", message: "riga 1\r\nriga 2", topic: "sales", people: "3", day: "2026-02-28", site: "https://example.com/a", phone: "+39 06 1234 5678", at: "09:30" },
    { name: "Ada", email: "ada@example.com", privacy: true, isAdmin: "yes" },
    { name: "A", email: "ada@example.com", privacy: true },
    { name: "x".repeat(21), email: "ada@example.com", privacy: true },
    { name: "Ada", email: "not-an-email", privacy: true },
    { name: "Ada", email: "ada@example.com", privacy: false },
    { name: "Ada", email: "ada@example.com", privacy: true, topic: "other" },
    { name: "Ada", email: "ada@example.com", privacy: true, people: 11 },
    { name: "Ada", email: "ada@example.com", privacy: true, day: "2026-02-30" },
    { name: "Ada", email: "ada@example.com", privacy: true, site: "javascript:alert(1)" },
    { name: "Ada\u0007", email: "ada@example.com", privacy: true },
    { email: "ada@example.com", privacy: true },
    { name: "Ada", email: "ada@example.com", privacy: true, at: "25:00", phone: "abc" },
];

describe("export kit server — generated file", () => {
    it("imports only node: built-ins and embeds the platform validator", () => {
        const source = buildKitServerSource();
        const imports = [...source.matchAll(/^import .* from "([^"]+)";$/gm)].map((match) => match[1]);
        expect(imports.length).toBeGreaterThan(0);
        expect(imports.every((name) => name!.startsWith("node:"))).toBe(true);
        expect(source).not.toMatch(/\brequire\(/);
        expect(source).toContain(`const validateFormSubmission = ${validateFormSubmission.toString()}`);
        expect(source).not.toMatch(/__[A-Z_]+__/);
    });
});

describe("export kit server — routes", () => {
    let kit: RunningKit;
    beforeAll(async () => { kit = await start(); }, 20_000);

    it("answers the health probe the runtime looks for", async () => {
        const response = await request(kit, "GET", "/_pf/health");
        expect(response.status).toBe(200);
        expect(response.json).toEqual({ andyKit: 1, version: 1, forms: ["contact"], state: true });
    });

    it("serves site/ only: data/ and server/ are never reachable, traversal is refused", async () => {
        expect((await request(kit, "GET", "/")).text).toContain("kit home");
        expect((await request(kit, "GET", "/index.html")).status).toBe(200);
        for (const target of ["/data/secret.json", "/server/server.mjs", "/server/site.json", "/../data/secret.json", "/%2e%2e/data/secret.json", "/..%2fdata%2fsecret.json", "/%2e%2e%2fserver%2fsite.json"]) {
            const response = await request(kit, "GET", target);
            expect(response.status, target).toBe(404);
            expect(response.text, target).not.toContain("private");
        }
    });

    it("judges every submission of the table exactly as the platform validator does", async () => {
        for (const fields of SUBMISSIONS) {
            const expected = validateFormSubmission(CONTACT_FORM, fields);
            const before = dumpLines(kit.dir, KIT_FORMS_FILE).length;
            const response = await request(kit, "POST", "/_pf/forms/contact/submit", { body: { fields }, headers: same(kit) });
            const lines = dumpLines(kit.dir, KIT_FORMS_FILE);
            if (expected.ok) {
                expect(response.status, JSON.stringify(fields)).toBe(201);
                expect(lines).toHaveLength(before + 1);
                expect(lines.at(-1).data.fields).toEqual(expected.values);
            } else {
                expect(response.status, JSON.stringify(fields)).toBe(400);
                expect(response.json).toEqual({ ok: false, code: "FORM_SUBMISSION_INVALID", issues: expected.issues });
                expect(lines).toHaveLength(before);
            }
        }
    });

    it("stores a submission as one importable line of the dump format", async () => {
        const response = await request(kit, "POST", "/_pf/forms/contact/submit", { body: { fields: { name: "Grace", email: "g@example.com", privacy: true } }, headers: same(kit) });
        expect(response.status).toBe(201);
        const line = dumpLines(kit.dir, KIT_FORMS_FILE).at(-1);
        expect(line).toEqual({
            _id: expect.stringMatching(/^[0-9a-f-]{36}$/),
            groupId: "contact",
            createdAt: { $date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/) },
            data: { fields: { name: "Grace", email: "g@example.com", privacy: true }, source: "export-kit", privacyNoticeVersion: "notice-1" },
        });
        expect(kit.output.join("")).not.toContain("Grace");
    });

    it("refuses what the platform refuses, in the same order and with the same codes", async () => {
        const fields = { name: "Ada", email: "ada@example.com", privacy: true };
        expect((await request(kit, "POST", "/_pf/forms/contact/submit", { raw: "name=Ada", headers: { ...same(kit), "Content-Type": "application/x-www-form-urlencoded" } })).json.code).toBe("FORM_SUBMISSION_UNSUPPORTED_MEDIA_TYPE");
        expect((await request(kit, "POST", "/_pf/forms/contact/submit", { body: { fields: { name: "x".repeat(20_000) } }, headers: same(kit) })).status).toBe(413);
        expect((await request(kit, "POST", "/_pf/forms/contact/submit", { body: { fields } })).json.code).toBe("FORM_ORIGIN_REFUSED");
        expect((await request(kit, "POST", "/_pf/forms/contact/submit", { body: { fields }, headers: { Origin: "http://evil.example" } })).status).toBe(403);
        expect((await request(kit, "POST", "/_pf/forms/nope/submit", { body: { fields }, headers: same(kit) })).json.code).toBe("FORM_NOT_FOUND");
        expect((await request(kit, "POST", "/_pf/forms/contact/submit", { body: { fields, extra: 1 }, headers: same(kit) })).status).toBe(400);
        const before = dumpLines(kit.dir, KIT_FORMS_FILE).length;
        const trap = await request(kit, "POST", "/_pf/forms/contact/submit", { body: { fields, hp: "bot" }, headers: same(kit) });
        expect(trap.status).toBe(202);
        expect(dumpLines(kit.dir, KIT_FORMS_FILE)).toHaveLength(before);
    });
});

describe("export kit server — limits and saves", () => {
    it("limits submissions per address (20 in 10 minutes)", async () => {
        const kit = await start();
        const statuses: number[] = [];
        for (let i = 0; i < 21; i++) {
            statuses.push((await request(kit, "POST", "/_pf/forms/contact/submit", { body: { fields: { name: "Ada", email: "a@example.com", privacy: true } }, headers: same(kit) })).status);
        }
        expect(statuses.slice(0, 20).every((status) => status === 201)).toBe(true);
        expect(statuses[20]).toBe(429);
    }, 20_000);

    it("keeps saves per browser, with the platform's revision rules, limits and codes", async () => {
        const kit = await start();
        const first = await request(kit, "GET", "/_pf/state");
        expect(first.json).toEqual({ entries: [], limits: { maxValueBytes: 65536, maxKeysPerPlayer: 20 } });
        const cookie = String(first.headers["set-cookie"]).split(";")[0]!;
        expect(String(first.headers["set-cookie"])).toMatch(/HttpOnly; SameSite=Strict; Path=\//);
        const as = { ...same(kit), Cookie: cookie };

        const created = await request(kit, "PUT", "/_pf/state/slot-1", { body: { value: { level: 3 }, revision: 0 }, headers: as });
        expect(created.status).toBe(200);
        expect(created.json).toMatchObject({ key: "slot-1", revision: 1 });
        expect((await request(kit, "PUT", "/_pf/state/slot-1", { body: { value: { level: 4 }, revision: 0 }, headers: as })).json.code).toBe("STATE_REVISION_STALE");
        expect((await request(kit, "PUT", "/_pf/state/slot-1", { body: { value: { level: 4 }, revision: 1 }, headers: as })).json).toMatchObject({ revision: 2 });
        expect((await request(kit, "GET", "/_pf/state/slot-1", { headers: as })).json).toMatchObject({ key: "slot-1", revision: 2, value: { level: 4 } });

        // Another browser does not see it.
        expect((await request(kit, "GET", "/_pf/state/slot-1")).json.code).toBe("STATE_NOT_FOUND");
        // Writes come from the site's own pages only.
        expect((await request(kit, "PUT", "/_pf/state/slot-1", { body: { value: 1, revision: 2 }, headers: { Cookie: cookie } })).status).toBe(403);

        expect((await request(kit, "PUT", "/_pf/state/BAD%20KEY", { body: { value: 1, revision: 0 }, headers: as })).json.code).toBe("STATE_INVALID");
        expect((await request(kit, "PUT", "/_pf/state/big", { body: { value: "x".repeat(66_000), revision: 0 }, headers: as })).json.code).toBe("STATE_VALUE_TOO_LARGE");
        for (let i = 2; i <= 20; i++) expect((await request(kit, "PUT", `/_pf/state/k${i}`, { body: { value: i, revision: 0 }, headers: as })).status).toBe(200);
        expect((await request(kit, "PUT", "/_pf/state/k21", { body: { value: 21, revision: 0 }, headers: as })).json.code).toBe("STATE_KEY_LIMIT");

        expect((await request(kit, "DELETE", "/_pf/state/slot-1?revision=1", { headers: as })).json.code).toBe("STATE_REVISION_STALE");
        expect((await request(kit, "DELETE", "/_pf/state/slot-1?revision=2", { headers: as })).status).toBe(204);
        expect((await request(kit, "DELETE", "/_pf/state/slot-1?revision=2", { headers: as })).json.code).toBe("STATE_NOT_FOUND");
        await request(kit, "PUT", "/_pf/state/slot-1", { body: { value: { level: 9 }, revision: 0 }, headers: as });

        // The dump file holds one line per (player, key), in the data dump's format.
        const lines = dumpLines(kit.dir, KIT_STATE_FILE);
        expect(lines).toHaveLength(20);
        const slot = lines.find((line) => line.groupId === "slot-1");
        expect(slot).toEqual({
            _id: expect.any(String),
            groupId: "slot-1",
            createdAt: { $date: expect.any(String) },
            data: { player: expect.stringMatching(/^visitor:[0-9a-f]{64}$/), revision: 1, sizeBytes: 11, value: { level: 9 } },
        });
        expect(JSON.stringify(lines)).not.toContain(cookie.split("=")[1]);

        // A restarted server reads the saves back.
        await kit.stop();
        const again = await runKit(kit.dir);
        kits.push(again);
        expect((await request(again, "GET", "/_pf/state/slot-1", { headers: { Cookie: cookie } })).json).toMatchObject({ revision: 1, value: { level: 9 } });
    }, 30_000);

    it("answers STATE_UNAVAILABLE when the version has no Arcade saves, and the health says so", async () => {
        const kit = await start({ state: false, forms: [] });
        expect((await request(kit, "GET", "/_pf/health")).json).toEqual({ andyKit: 1, version: 1, forms: [], state: false });
        expect((await request(kit, "GET", "/_pf/state")).json.code).toBe("STATE_UNAVAILABLE");
        expect((await request(kit, "POST", "/_pf/forms/contact/submit", { body: { fields: {} }, headers: same(kit) })).json.code).toBe("FORM_NOT_FOUND");
        expect(fs.existsSync(path.join(kit.dir, KIT_FORMS_FILE))).toBe(false);
    });
});
