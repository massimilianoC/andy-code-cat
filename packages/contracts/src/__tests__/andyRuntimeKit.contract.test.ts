/**
 * The export kit's transport (andyRuntimeKit.ts), run as bundled: inert on a published site,
 * no request from disk, one health probe otherwise, saves with the revision they read.
 */
import { describe, expect, it } from "vitest";
import { applyAndyRuntime, buildAndyRuntimeBundle, resolveAndyRuntimePlan } from "../andyRuntime";

type FakeResponse = { status: number; body?: unknown };
type Handler = (method: string, url: string, body: unknown) => FakeResponse;

function run(options: { transport?: "kit"; protocol: string; handler?: Handler }) {
    const calls: string[] = [];
    const events: Array<{ type: string; detail: unknown }> = [];
    const config = options.transport ? JSON.stringify({ version: "andy-config-v1", transport: "kit", exportedAt: "2026-11-30T12:00:00.000Z" }) : null;
    const script = { getAttribute: (name: string) => (name === "data-andy-config" ? config : null) };
    const document = {
        currentScript: script,
        readyState: "complete",
        documentElement: { lang: "it" },
        body: { appendChild() { /* */ } },
        head: {},
        createElement: () => ({ style: {}, setAttribute() { /* */ }, appendChild() { /* */ }, addEventListener() { /* */ } }),
        addEventListener() { /* */ },
        querySelectorAll: () => [],
        dispatchEvent(event: { type: string; detail: unknown }) { events.push({ type: event.type, detail: event.detail }); return true; },
    };
    const window: Record<string, unknown> = { addEventListener() { /* */ }, matchMedia: () => ({ matches: false }), innerWidth: 800, innerHeight: 600 };
    window.parent = window;
    const fetch = async (url: string, init: { method?: string; body?: string } = {}) => {
        const method = init.method ?? "GET";
        calls.push(`${method} ${url}`);
        const answer: FakeResponse = (options.handler ?? ((): FakeResponse => ({ status: 404 })))(method, url, init.body ? JSON.parse(init.body) : undefined);
        return {
            ok: answer.status >= 200 && answer.status < 300,
            status: answer.status,
            json: async () => { if (answer.body === undefined) throw new Error("no body"); return answer.body; },
        };
    };
    const console = { info() { /* */ }, log() { /* */ } };
    const source = buildAndyRuntimeBundle(["arcade", "kit-transport"]).source;
    new Function("window", "document", "navigator", "KeyboardEvent", "location", "fetch", "console", source)(
        window, document, { maxTouchPoints: 0 }, class {}, { protocol: options.protocol }, fetch, console,
    );
    return { window, calls, events };
}

/** A kit server in memory: one player, the platform's revision rules. */
function memoryServer(): Handler {
    const store = new Map<string, { value: unknown; revision: number }>();
    return (method, url, body) => {
        if (url === "./_pf/health") return { status: 200, body: { andyKit: 1, forms: [], state: true } };
        if (url === "./_pf/state") return { status: 200, body: { entries: [...store].map(([key, entry]) => ({ key, revision: entry.revision })) } };
        const match = /^\.\/_pf\/state\/([^?]+)(?:\?revision=(\d+))?$/.exec(url);
        if (!match) return { status: 404, body: { code: "NOT_FOUND" } };
        const key = decodeURIComponent(match[1]!);
        const current = store.get(key);
        if (method === "GET") return current ? { status: 200, body: { key, revision: current.revision, value: current.value } } : { status: 404, body: { code: "STATE_NOT_FOUND" } };
        if (method === "PUT") {
            const { value, revision } = body as { value: unknown; revision: number };
            if (revision === 0 ? current : !current || current.revision !== revision) return { status: 409, body: { code: "STATE_REVISION_STALE" } };
            const next = { value, revision: (current?.revision ?? 0) + 1 };
            store.set(key, next);
            return { status: 200, body: { key, revision: next.revision } };
        }
        if (!current) return { status: 404, body: { code: "STATE_NOT_FOUND" } };
        if (Number(match[2]) !== current.revision) return { status: 409, body: { code: "STATE_REVISION_STALE" } };
        store.delete(key);
        return { status: 204 };
    };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("kit transport", () => {
    it("travels in every bundle with a server capability, so publish and ZIP ship the same bytes", () => {
        const html = "<!doctype html><html><head></head><body><script>AndyArcade.configure({})</script></body></html>";
        expect(resolveAndyRuntimePlan({ sources: [html] })!.modules.map((module) => module.id)).toContain("kit-transport");
        expect(resolveAndyRuntimePlan({ sources: ["<html></html>"], forms: { enabled: true, mode: "mailto", definitions: [] } })!.modules.map((module) => module.id))
            .not.toContain("kit-transport");
        const publish = applyAndyRuntime(html, { delivery: "external-files" });
        const zip = applyAndyRuntime(html, { delivery: "external-files", transport: "kit", exportedAt: "2026-11-30T12:00:00.000Z" });
        expect(zip.files).toEqual(publish.files);
        expect(zip.plan!.transport).toBe("kit");
        expect(zip.plan!.bundle).toEqual(publish.plan!.bundle);
        expect(zip.html).toContain("&quot;transport&quot;:&quot;kit&quot;");
        expect(publish.html).not.toContain("data-andy-config");
    });

    it("is inert on a published site: no probe, no Andy.capabilities", async () => {
        const { window, calls } = run({ protocol: "https:" });
        await settle();
        expect(calls).toEqual([]);
        expect("capabilities" in (window.Andy as object)).toBe(false);
    });

    it("from disk: no request at all, saves reject STATE_UNAVAILABLE and the refusal is announced", async () => {
        const { window, calls, events } = run({ transport: "kit", protocol: "file:" });
        const andy = window.Andy as { capabilities: { transport: string; server: boolean | null; exportedAt: string; ready: Promise<boolean> } };
        expect(andy.capabilities.server).toBe(false);
        expect(await andy.capabilities.ready).toBe(false);
        const sdk = window.AndyArcade as { save(key: string, value: unknown): Promise<unknown> };
        const error = await sdk.save("slot-1", 1).then(() => null, (e: { code?: string }) => e);
        expect(error!.code).toBe("STATE_UNAVAILABLE");
        expect(calls).toEqual([]);
        expect(events.filter((event) => event.type === "andy:refused").map((event) => event.detail)).toEqual([{ capability: "state", op: "save", code: "STATE_UNAVAILABLE" }]);
        expect(andy.capabilities.exportedAt).toBe("2026-11-30T12:00:00.000Z");
    });

    it("on a host without the kit server: one probe, then refusal", async () => {
        const { window, calls } = run({ transport: "kit", protocol: "http:", handler: () => ({ status: 404 }) });
        const andy = window.Andy as { capabilities: { server: boolean | null; ready: Promise<boolean> } };
        expect(andy.capabilities.server).toBeNull();
        expect(await andy.capabilities.ready).toBe(false);
        const sdk = window.AndyArcade as { load(key: string): Promise<unknown> };
        expect(await sdk.load("slot-1").then(() => "ok", (e: { code?: string }) => e.code)).toBe("STATE_UNAVAILABLE");
        expect(calls).toEqual(["GET ./_pf/health"]);
    });

    it("with the kit server: load, save with the revision read, remove, stale writes answered as stale", async () => {
        const handler = memoryServer();
        const { window, calls } = run({ transport: "kit", protocol: "http:", handler });
        const sdk = window.AndyArcade as { save(k: string, v: unknown): Promise<boolean>; load(k: string): Promise<unknown>; remove(k: string): Promise<boolean> };
        expect(await sdk.load("slot-1")).toBeNull();
        expect(await sdk.save("slot-1", { level: 1 })).toBe(true);
        expect(await sdk.save("slot-1", { level: 2 })).toBe(true);
        expect(await sdk.load("slot-1")).toEqual({ level: 2 });
        // Another tab writes in between: this tab's next write is refused, never forced over it.
        handler("PUT", "./_pf/state/slot-1", { value: { level: 99 }, revision: 2 });
        expect(await sdk.save("slot-1", { level: 3 }).then(() => "ok", (e: { code?: string }) => e.code)).toBe("STATE_REVISION_STALE");
        expect(await sdk.load("slot-1")).toEqual({ level: 99 });
        expect(await sdk.remove("slot-1")).toBe(true);
        expect(await sdk.remove("slot-1")).toBe(false);
        expect(calls[0]).toBe("GET ./_pf/health");
        expect(calls[1]).toBe("GET ./_pf/state");
        expect(calls.filter((call) => call === "GET ./_pf/state")).toHaveLength(1);
    });
});
