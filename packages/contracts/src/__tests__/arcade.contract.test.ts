import { describe, expect, it, vi } from "vitest";
import { ARCADE_MODULE_SOURCE, ARCADE_SDK_VERSION, arcadeFitSize, arcadeStickDirections, classifyArcadeGesture, isArcadeFitMode, parseArcadeGameMessage } from "../arcade";
import { buildAndyRuntimeBundle } from "../andyRuntime";

/** A minimal browser for running the runtime in Node: enough DOM for the SDK's own code paths. */
function fakeBrowser(options: { touch?: boolean; framed?: boolean } = {}) {
    type Listener = (event: Record<string, unknown>) => void;
    const listeners: Record<string, Listener[]> = {};
    const posted: Array<Record<string, unknown>> = [];
    const keys: Array<{ type: string; code: string; key: string; keyCode: number }> = [];
    const appended: Array<Record<string, unknown>> = [];

    function element(tag: string): Record<string, unknown> {
        const node: Record<string, unknown> = {
            tag, style: {}, children: [] as unknown[], attributes: {} as Record<string, string>,
            setAttribute(name: string, value: string) { (node.attributes as Record<string, string>)[name] = value; },
            appendChild(child: Record<string, unknown>) { (node.children as unknown[]).push(child); child.parentNode = node; appended.push(child); return child; },
            removeChild() { /* splash removal */ },
            addEventListener() { /* controls are exercised in the browser, not here */ },
        };
        return node;
    }
    const body = element("body");
    (body as { dispatchEvent: unknown }).dispatchEvent = (event: { type: string; code: string; key: string; keyCode: number }) => {
        keys.push({ type: event.type, code: event.code, key: event.key, keyCode: event.keyCode });
        return true;
    };
    const head = element("head");
    const refusals: Array<Record<string, unknown>> = [];
    const document = {
        body, head, documentElement: element("html"), activeElement: null, currentScript: null, readyState: "complete",
        createElement: element,
        getElementById: (id: string) => appended.find((node) => node.id === id) ?? null,
        addEventListener() { /* DOMContentLoaded not needed: body exists */ },
        dispatchEvent(event: { type: string; detail: Record<string, unknown> }) { if (event.type === "andy:refused") refusals.push(event.detail); return true; },
    };
    const parent = { postMessage: (message: Record<string, unknown>) => posted.push(message) };
    const window: Record<string, unknown> = {
        addEventListener: (type: string, fn: Listener) => { (listeners[type] ??= []).push(fn); },
        matchMedia: () => ({ matches: Boolean(options.touch) }),
        innerWidth: 400,
        innerHeight: 800,
    };
    window.parent = options.framed === false ? window : parent;
    class KeyboardEvent {
        type: string; key: string; code: string;
        constructor(type: string, init: { key: string; code: string }) { this.type = type; this.key = init.key; this.code = init.code; }
    }
    const navigator = { maxTouchPoints: options.touch ? 5 : 0 };
    // The Arcade SDK runs as the `arcade` module of the platform runtime bundle, as it is delivered.
    new Function("window", "document", "navigator", "KeyboardEvent", buildAndyRuntimeBundle(["arcade"]).source)(window, document, navigator, KeyboardEvent);
    const fire = (type: string, event: Record<string, unknown>) => (listeners[type] ?? []).forEach((fn) => fn(event));
    return { window, posted, keys, appended, fire, parent, refusals };
}

describe("arcade SDK runtime", () => {
    it("announces itself and posts scores within bounds", () => {
        const { window, posted } = fakeBrowser();
        expect(posted[0]).toMatchObject({ source: "andy-arcade", type: "ready", version: ARCADE_SDK_VERSION });
        expect(ARCADE_SDK_VERSION).toBe(5);
        const sdk = window.AndyArcade as { submitScore(n: unknown): void; version: number };
        sdk.submitScore(1234.9);
        sdk.submitScore(-5);
        sdk.submitScore("nope");
        sdk.submitScore(5e12);
        expect(posted.filter((m) => m.type === "score").map((m) => m.score)).toEqual([1234, 1_000_000_000]);
    });

    it("saves, loads and removes through the shell, matching each answer to its request", async () => {
        const { window, posted, fire, parent } = fakeBrowser();
        type Sdk = { save(k: unknown, v: unknown): Promise<boolean>; load(k: string): Promise<unknown>; remove(k: string): Promise<unknown> };
        const sdk = window.AndyArcade as Sdk;
        const saved = sdk.save("slot-1", { level: 2, when: undefined });
        const loaded = sdk.load("slot-1");
        const requests = posted.filter((m) => m.type === "save" || m.type === "load");
        expect(requests).toEqual([
            { source: "andy-arcade", type: "save", key: "slot-1", value: { level: 2 }, id: "s1" },
            { source: "andy-arcade", type: "load", key: "slot-1", id: "s2" },
        ]);
        // Answers arrive out of order; one from another frame is ignored.
        fire("message", { source: {}, data: { source: "andy-arcade-shell", type: "saveResult", id: "s2", ok: true, value: "forged" } });
        fire("message", { source: parent, data: { source: "andy-arcade-shell", type: "saveResult", id: "s2", ok: true, value: { level: 2 } } });
        fire("message", { source: parent, data: { source: "andy-arcade-shell", type: "saveResult", id: "s1", ok: true } });
        await expect(saved).resolves.toBe(true);
        await expect(loaded).resolves.toEqual({ level: 2 });

        const removed = sdk.remove("slot-1");
        fire("message", { source: parent, data: { source: "andy-arcade-shell", type: "saveResult", id: "s3", ok: false, code: "STATE_REVISION_STALE" } });
        await expect(removed).rejects.toMatchObject({ code: "STATE_REVISION_STALE" });
    });

    it("refuses bad saves before they leave the game, and every save outside the shell", async () => {
        const { window, posted } = fakeBrowser();
        type Sdk = { save(k: unknown, v: unknown): Promise<boolean>; load(k: unknown): Promise<unknown> };
        const sdk = window.AndyArcade as Sdk;
        await expect(sdk.save("Bad Key", 1)).rejects.toMatchObject({ code: "STATE_INVALID" });
        await expect(sdk.save("slot", undefined)).rejects.toMatchObject({ code: "STATE_INVALID" });
        await expect(sdk.save("slot", "x".repeat(70_000))).rejects.toMatchObject({ code: "STATE_VALUE_TOO_LARGE" });
        expect(posted.filter((m) => m.type === "save")).toEqual([]);

        const outside = fakeBrowser({ framed: false });
        const published = outside.window.AndyArcade as Sdk;
        await expect(published.load("slot")).rejects.toMatchObject({ code: "STATE_UNAVAILABLE" });
        // Every refusal is also announced, without the values involved.
        expect(outside.refusals).toEqual([{ capability: "state", op: "load", code: "STATE_UNAVAILABLE" }]);
    });

    it("reports script errors and blocked popups to the shell, and says it is alive", async () => {
        vi.useFakeTimers();
        try {
            const { window, posted, fire } = fakeBrowser();
            fire("error", { message: "boom is not defined", lineno: 42 });
            fire("unhandledrejection", { reason: new Error("nope") });
            expect((window.open as (url: string) => unknown)("https://example.com")).toBeNull();
            vi.advanceTimersByTime(2_100);
            expect(posted.filter((m) => m.type === "error")).toEqual([
                { source: "andy-arcade", type: "error", kind: "script", message: "boom is not defined", line: 42 },
                { source: "andy-arcade", type: "error", kind: "script", message: "nope", line: undefined },
                { source: "andy-arcade", type: "error", kind: "blocked", message: "Popup blocked in the Arcade: https://example.com", line: undefined },
            ]);
            expect(posted.filter((m) => m.type === "alive").length).toBe(2);
        } finally {
            vi.useRealTimers();
        }
    });

    it("turns shell key messages into keyboard events, only from the parent frame", () => {
        const { posted, keys, fire, parent } = fakeBrowser();
        fire("message", { source: parent, data: { source: "andy-arcade-shell", type: "key", code: "Space", down: true } });
        fire("message", { source: parent, data: { source: "andy-arcade-shell", type: "key", code: "Space", down: true } });
        fire("message", { source: {}, data: { source: "andy-arcade-shell", type: "key", code: "Enter", down: true } });
        fire("message", { source: parent, data: { source: "andy-arcade-shell", type: "key", code: "KeyQ", down: true } });
        fire("message", { source: parent, data: { source: "andy-arcade-shell", type: "key", code: "Space", down: false } });
        expect(keys).toEqual([
            { type: "keydown", code: "Space", key: " ", keyCode: 32 },
            { type: "keyup", code: "Space", key: " ", keyCode: 32 },
        ]);
        expect(posted.length).toBe(1);
    });

    it("pauses through the game's listener, or by pressing P when the game has none", async () => {
        const legacy = fakeBrowser();
        legacy.fire("message", { source: legacy.parent, data: { source: "andy-arcade-shell", type: "pause" } });
        expect(legacy.keys.map((k) => `${k.type}:${k.code}`)).toEqual(["keydown:KeyP"]);
        await new Promise((resolve) => setTimeout(resolve, 120));
        expect(legacy.keys.map((k) => `${k.type}:${k.code}`)).toEqual(["keydown:KeyP", "keyup:KeyP"]);

        const modern = fakeBrowser();
        const calls: string[] = [];
        const sdk = modern.window.AndyArcade as { on(name: string, fn: () => void): void };
        sdk.on("pause", () => calls.push("pause"));
        sdk.on("resume", () => calls.push("resume"));
        modern.fire("message", { source: modern.parent, data: { source: "andy-arcade-shell", type: "pause" } });
        modern.fire("message", { source: modern.parent, data: { source: "andy-arcade-shell", type: "resume" } });
        expect(calls).toEqual(["pause", "resume"]);
        expect(modern.keys).toEqual([]);
    });

    it("configures touch controls on touch devices only, locks the page and reports the config", () => {
        const phone = fakeBrowser({ touch: true });
        (phone.window.AndyArcade as { configure(o: unknown): void }).configure({ touch: "joystick", buttons: ["a", "b", "z"], orientation: "landscape" });
        expect(phone.posted.find((m) => m.type === "config")?.config).toEqual({ touch: "joystick", buttons: ["a", "b"], orientation: "landscape" });
        const marks = phone.appended.map((node) => (node.attributes as Record<string, string>)["data-andy-arcade"]).filter(Boolean);
        expect(marks).toEqual(expect.arrayContaining(["controls", "joystick", "button-a", "button-b"]));
        expect(phone.appended.some((node) => node.id === "andy-arcade-lock")).toBe(true);

        const desktop = fakeBrowser({ touch: false });
        (desktop.window.AndyArcade as { configure(o: unknown): void }).configure({ touch: "dpad" });
        expect(desktop.appended.some((node) => (node.attributes as Record<string, string>)["data-andy-arcade"] === "controls")).toBe(false);
        expect(desktop.appended.some((node) => node.id === "andy-arcade-lock")).toBe(true);
    });

    it("keeps arrows and Space from scrolling a game that never configured the SDK, but not text fields", () => {
        const keyEvent = (code: string, tagName = "BODY") => {
            let prevented = false;
            return { event: { code, key: code, target: { tagName }, isTrusted: true, repeat: false, preventDefault: () => { prevented = true; } }, prevented: () => prevented };
        };
        const legacy = fakeBrowser();
        const arrow = keyEvent("ArrowDown");
        legacy.fire("keydown", arrow.event);
        expect(arrow.prevented()).toBe(true);
        const typing = keyEvent("Space", "INPUT");
        legacy.fire("keydown", typing.event);
        expect(typing.prevented()).toBe(false);
        const letter = keyEvent("KeyA");
        legacy.fire("keydown", letter.event);
        expect(letter.prevented()).toBe(false);

        const modern = fakeBrowser();
        (modern.window.AndyArcade as { configure(o: unknown): void }).configure({ touch: "dpad" });
        const after = keyEvent("ArrowDown");
        modern.fire("keydown", after.event);
        expect(after.prevented()).toBe(false); // the page lock CSS handles it once configured
    });

    it("letterboxes a fitted canvas, says so once, and stretches it when the shell asks for expand (v5)", () => {
        const { window, posted, fire, parent } = fakeBrowser();
        const sdk = window.AndyArcade as { fit(canvas: unknown, w: number, h: number): void };
        const canvas = { width: 0, height: 0, style: {} as Record<string, string> };
        const other = { width: 0, height: 0, style: {} as Record<string, string> };
        sdk.fit(canvas, 960, 540);
        sdk.fit(other, 200, 200);
        // 400×800 frame: 960×540 scales by 400/960.
        expect(canvas.style).toMatchObject({ width: "400px", height: "225px", position: "fixed" });
        expect(posted.filter((m) => m.type === "fitted")).toEqual([{ source: "andy-arcade", type: "fitted" }]);

        fire("message", { source: parent, data: { source: "andy-arcade-shell", type: "fitMode", mode: "expand" } });
        expect(canvas.style).toMatchObject({ width: "400px", height: "800px" });
        expect(other.style).toMatchObject({ width: "400px", height: "800px" });

        // Not from the parent, or an unknown mode: ignored.
        fire("message", { source: {}, data: { source: "andy-arcade-shell", type: "fitMode", mode: "fit" } });
        fire("message", { source: parent, data: { source: "andy-arcade-shell", type: "fitMode", mode: "zoom" } });
        expect(canvas.style).toMatchObject({ width: "400px", height: "800px" });

        fire("message", { source: parent, data: { source: "andy-arcade-shell", type: "fitMode", mode: "fit" } });
        expect(canvas.style).toMatchObject({ width: "400px", height: "225px" });
    });

    it("stays silent towards a parent on a published page", () => {
        const page = fakeBrowser({ framed: false });
        (page.window.AndyArcade as { submitScore(n: number): void }).submitScore(10);
        expect(page.posted).toEqual([]);
    });

    it("keeps its stick and gesture logic identical to the exported functions", () => {
        const runtimeFn = (name: string) => {
            const match = ARCADE_MODULE_SOURCE.match(new RegExp(`function ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n  \\}`));
            expect(match, name).not.toBeNull();
            return new Function(`${match![0]}; return ${name};`)() as (...args: number[]) => unknown;
        };
        const dirOf = runtimeFn("dirOf");
        const sizeOf = runtimeFn("sizeOf");
        for (const mode of ["fit", "expand"] as const) {
            for (const [vw, vh, w, h] of [[400, 800, 960, 540], [1280, 720, 320, 480], [1023, 767, 640, 480]] as const) {
                expect(sizeOf(mode as unknown as number, vw, vh, w, h)).toEqual(arcadeFitSize(mode, vw, vh, w, h));
            }
        }
        const gestureOf = runtimeFn("gestureOf");
        for (let dx = -60; dx <= 60; dx += 7) {
            for (let dy = -60; dy <= 60; dy += 7) {
                expect(dirOf(dx, dy, 18)).toEqual(arcadeStickDirections(dx, dy, 18));
                for (const ms of [100, 400, 700]) expect(gestureOf(dx, dy, ms)).toEqual(classifyArcadeGesture(dx, dy, ms));
            }
        }
    });
});

describe("arcade SDK helpers", () => {
    it("reads stick directions with a dead zone and stable diagonals", () => {
        expect(arcadeStickDirections(5, 5, 18)).toEqual({ up: false, down: false, left: false, right: false });
        expect(arcadeStickDirections(40, 2, 18)).toEqual({ up: false, down: false, left: false, right: true });
        expect(arcadeStickDirections(30, -30, 18)).toEqual({ up: true, down: false, left: false, right: true });
        expect(arcadeStickDirections(-5, 50, 18)).toEqual({ up: false, down: true, left: false, right: false });
    });

    it("tells taps, swipes and slow drags apart", () => {
        expect(classifyArcadeGesture(3, 2, 120)).toEqual({ type: "tap" });
        expect(classifyArcadeGesture(-80, 10, 200)).toEqual({ type: "swipe", dir: "left" });
        expect(classifyArcadeGesture(5, -60, 200)).toEqual({ type: "swipe", dir: "up" });
        expect(classifyArcadeGesture(80, 0, 1500)).toBeNull();
    });

    it("sizes a fitted canvas by the fit mode", () => {
        expect(arcadeFitSize("fit", 400, 800, 960, 540)).toEqual({ width: 400, height: 225 });
        expect(arcadeFitSize("fit", 1280, 720, 320, 480)).toEqual({ width: 480, height: 720 });
        expect(arcadeFitSize("expand", 1280.6, 720.4, 320, 480)).toEqual({ width: 1280, height: 720 });
        expect(isArcadeFitMode("expand")).toBe(true);
        expect(isArcadeFitMode("cover")).toBe(false);
    });

    it("validates every message a game may post", () => {
        expect(parseArcadeGameMessage({ source: "andy-arcade", type: "config", config: { touch: "swipe", buttons: ["a", "a", "q"], orientation: "sideways" } }))
            .toEqual({ source: "andy-arcade", type: "config", config: { touch: "swipe", buttons: ["a"], orientation: "any" } });
        expect(parseArcadeGameMessage({ source: "andy-arcade", type: "haptic", ms: 5000 })).toEqual({ source: "andy-arcade", type: "haptic", ms: 200 });
        expect(parseArcadeGameMessage({ source: "andy-arcade", type: "ready" })).toEqual({ source: "andy-arcade", type: "ready", version: 1 });
        expect(parseArcadeGameMessage({ source: "andy-arcade", type: "menu" })?.type).toBe("menu");
        expect(parseArcadeGameMessage({ source: "andy-arcade", type: "fitted", extra: 1 })).toEqual({ source: "andy-arcade", type: "fitted" });
        for (const bad of [null, "x", { source: "other", type: "score", score: 1 }, { source: "andy-arcade", type: "score", score: -1 },
            { source: "andy-arcade", type: "score", score: 1.5 }, { source: "andy-arcade", type: "config", config: { touch: "mouse" } },
            { source: "andy-arcade", type: "haptic", ms: -3 }, { source: "andy-arcade", type: "eval" }]) {
            expect(parseArcadeGameMessage(bad)).toBeNull();
        }
    });
});

describe("parseArcadeGameMessage — saves", () => {
    const base = { source: "andy-arcade" };
    it("accepts well-formed save, load and remove requests", () => {
        expect(parseArcadeGameMessage({ ...base, type: "save", id: "s1", key: "slot-1", value: { a: 1 } })).toEqual({ ...base, type: "save", id: "s1", key: "slot-1", value: { a: 1 } });
        expect(parseArcadeGameMessage({ ...base, type: "load", id: "s2", key: "progress" })).toEqual({ ...base, type: "load", id: "s2", key: "progress" });
        expect(parseArcadeGameMessage({ ...base, type: "remove", id: "s3", key: "progress", value: "ignored" })).toEqual({ ...base, type: "remove", id: "s3", key: "progress" });
    });
    it("drops bad ids, keys and values", () => {
        expect(parseArcadeGameMessage({ ...base, type: "load", id: 1, key: "slot" })).toBeNull();
        expect(parseArcadeGameMessage({ ...base, type: "load", id: "x1", key: "slot" })).toBeNull();
        expect(parseArcadeGameMessage({ ...base, type: "load", id: "s1", key: "../slot" })).toBeNull();
        expect(parseArcadeGameMessage({ ...base, type: "save", id: "s1", key: "slot" })).toBeNull();
        expect(parseArcadeGameMessage({ ...base, type: "save", id: "s1", key: "slot", value: "x".repeat(70_000) })).toBeNull();
    });
});

describe("parseArcadeGameMessage — alive and errors", () => {
    it("accepts alive and bounded error reports", () => {
        expect(parseArcadeGameMessage({ source: "andy-arcade", type: "alive" })).toEqual({ source: "andy-arcade", type: "alive" });
        expect(parseArcadeGameMessage({ source: "andy-arcade", type: "error", kind: "blocked", message: "x".repeat(400), line: 3 }))
            .toEqual({ source: "andy-arcade", type: "error", kind: "blocked", message: "x".repeat(300), line: 3 });
        expect(parseArcadeGameMessage({ source: "andy-arcade", type: "error", kind: "other", message: "m", line: -1 }))
            .toEqual({ source: "andy-arcade", type: "error", kind: "script", message: "m" });
        expect(parseArcadeGameMessage({ source: "andy-arcade", type: "error" })).toBeNull();
    });
});
