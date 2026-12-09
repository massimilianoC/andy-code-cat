/**
 * Totem mode of a kiosk (docs/specs/KIOSK_MODE.md §6 step B): the attract and idle-reset timer, the
 * Hub's helpers, the share links and the PWA manifest.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_KIOSK_TOTEM, KIOSK_TOTEM_RESET_COUNTDOWN_SEC, type KioskTotemSettings } from "@andy-code-cat/contracts";
import { createTotemWatcher, kioskTotemOf, runsAsInstalledApp, totemNumber, totemPatch, totemPhase, totemPhaseCoversPage, type TotemPhase } from "../kioskTotem";
import { kioskShareLinks } from "../kioskHub";
import { isKioskSlugShape, kioskIconSize, kioskIconSvg, kioskShortName, kioskWebManifest } from "../kioskPwa";

const on: KioskTotemSettings = { enabled: true, attractAfterSec: 60, resetAfterMin: 3, wakeLock: true };
const RESET_MS = 3 * 60_000;
const COUNTDOWN_MS = KIOSK_TOTEM_RESET_COUNTDOWN_SEC * 1000;

describe("totemPhase", () => {
    it("is always active when totem mode is off", () => {
        expect(totemPhase({ ...on, enabled: false }, "shelf", 10 * 60_000)).toEqual({ kind: "active" });
        expect(totemPhase({ ...on, enabled: false }, "engaged", 60 * 60_000)).toEqual({ kind: "active" });
    });

    it("shelf: the attract screen after attractAfterSec, never a reset", () => {
        expect(totemPhase(on, "shelf", 59_999)).toEqual({ kind: "active" });
        expect(totemPhase(on, "shelf", 60_000)).toEqual({ kind: "attract" });
        expect(totemPhase(on, "shelf", 60 * 60_000)).toEqual({ kind: "attract" });
    });

    it("engaged: a countdown after resetAfterMin, then the reset; never the attract screen", () => {
        expect(totemPhase(on, "engaged", 60_000)).toEqual({ kind: "active" });
        expect(totemPhase(on, "engaged", RESET_MS - 1)).toEqual({ kind: "active" });
        expect(totemPhase(on, "engaged", RESET_MS)).toEqual({ kind: "countdown", secondsLeft: KIOSK_TOTEM_RESET_COUNTDOWN_SEC });
        expect(totemPhase(on, "engaged", RESET_MS + COUNTDOWN_MS - 500)).toEqual({ kind: "countdown", secondsLeft: 1 });
        expect(totemPhase(on, "engaged", RESET_MS + COUNTDOWN_MS)).toEqual({ kind: "reset" });
    });

    it("only the attract screen and the countdown cover the page", () => {
        expect(totemPhaseCoversPage({ kind: "attract" })).toBe(true);
        expect(totemPhaseCoversPage({ kind: "countdown", secondsLeft: 3 })).toBe(true);
        expect(totemPhaseCoversPage({ kind: "active" })).toBe(false);
    });
});

describe("createTotemWatcher (fake timers)", () => {
    beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-09T10:00:00Z")); });
    afterEach(() => { vi.useRealTimers(); });

    const watch = (settings: KioskTotemSettings, context: "shelf" | "engaged") => {
        const phases: TotemPhase[] = [];
        const watcher = createTotemWatcher({ settings, context, onPhase: (phase) => phases.push(phase) });
        return { watcher, phases, last: () => phases[phases.length - 1] };
    };

    it("starts the attract screen on an idle shelf and ends it on input", () => {
        const { watcher, phases, last } = watch(on, "shelf");
        vi.advanceTimersByTime(59_000);
        expect(phases).toEqual([]);
        vi.advanceTimersByTime(1_000);
        expect(last()).toEqual({ kind: "attract" });
        watcher.input();
        expect(last()).toEqual({ kind: "active" });
        // The count starts again from the input.
        vi.advanceTimersByTime(59_000);
        expect(last()).toEqual({ kind: "active" });
        vi.advanceTimersByTime(1_000);
        expect(last()).toEqual({ kind: "attract" });
        watcher.stop();
    });

    it("input keeps postponing the attract screen", () => {
        const { watcher, phases } = watch(on, "shelf");
        for (let i = 0; i < 10; i += 1) {
            vi.advanceTimersByTime(50_000);
            watcher.input();
        }
        expect(phases).toEqual([]);
        watcher.stop();
    });

    it("engaged: counts down second by second, then resets once and starts over", () => {
        const { watcher, phases, last } = watch(on, "engaged");
        vi.advanceTimersByTime(RESET_MS);
        expect(last()).toEqual({ kind: "countdown", secondsLeft: KIOSK_TOTEM_RESET_COUNTDOWN_SEC });
        vi.advanceTimersByTime(3_000);
        expect(last()).toEqual({ kind: "countdown", secondsLeft: KIOSK_TOTEM_RESET_COUNTDOWN_SEC - 3 });
        vi.advanceTimersByTime(COUNTDOWN_MS);
        expect(phases.filter((phase) => phase.kind === "reset")).toHaveLength(1);
        expect(last()).toEqual({ kind: "active" });
        // The page closed everything: back on the shelf, the attract count starts from the reset.
        watcher.setContext("shelf");
        vi.advanceTimersByTime(60_000);
        expect(last()).toEqual({ kind: "attract" });
        expect(phases.filter((phase) => phase.kind === "reset")).toHaveLength(1);
        watcher.stop();
    });

    it("input during the countdown cancels it", () => {
        const { watcher, phases, last } = watch(on, "engaged");
        vi.advanceTimersByTime(RESET_MS + 4_000);
        expect(last()?.kind).toBe("countdown");
        watcher.input();
        expect(last()).toEqual({ kind: "active" });
        vi.advanceTimersByTime(RESET_MS - 1_000);
        expect(phases.some((phase) => phase.kind === "reset")).toBe(false);
        watcher.stop();
    });

    it("a change of context restarts the count (opening a game is input)", () => {
        const { watcher, last } = watch(on, "shelf");
        vi.advanceTimersByTime(50_000);
        watcher.setContext("engaged");
        vi.advanceTimersByTime(20_000);
        expect(last()).toBeUndefined();
        watcher.setContext("shelf");
        vi.advanceTimersByTime(59_000);
        expect(last()).toBeUndefined();
        vi.advanceTimersByTime(1_000);
        expect(last()).toEqual({ kind: "attract" });
        watcher.stop();
    });

    it("does nothing while off, and stops ticking when stopped", () => {
        const off = watch({ ...on, enabled: false }, "shelf");
        vi.advanceTimersByTime(60 * 60_000);
        expect(off.phases).toEqual([]);
        off.watcher.stop();
        const stopped = watch(on, "shelf");
        stopped.watcher.stop();
        vi.advanceTimersByTime(10 * 60_000);
        expect(stopped.phases).toEqual([]);
    });

    it("follows new settings", () => {
        const { watcher, last } = watch(on, "shelf");
        vi.advanceTimersByTime(20_000);
        watcher.setSettings({ ...on, attractAfterSec: 15 });
        expect(last()).toEqual({ kind: "attract" });
        watcher.setSettings({ ...on, enabled: false });
        expect(last()).toEqual({ kind: "active" });
        watcher.stop();
    });
});

describe("totem settings in the page and the Hub", () => {
    it("reads missing or invalid settings as off", () => {
        expect(kioskTotemOf(null).enabled).toBe(false);
        expect(kioskTotemOf({}).enabled).toBe(false);
        expect(kioskTotemOf({ totem: { enabled: true } as KioskTotemSettings }).enabled).toBe(false);
        expect(kioskTotemOf({ totem: on })).toEqual(on);
    });

    it("bounds the numbers typed in the Hub and patches the whole object", () => {
        expect(totemNumber("30", 15, 600)).toBe(30);
        expect(totemNumber(" 15 ", 15, 600)).toBe(15);
        expect(totemNumber("14", 15, 600)).toBeNull();
        expect(totemNumber("12.5", 1, 30)).toBeNull();
        expect(totemNumber("", 1, 30)).toBeNull();
        expect(totemNumber("abc", 1, 30)).toBeNull();
        expect(totemPatch(undefined, { enabled: true })).toEqual({ totem: { ...DEFAULT_KIOSK_TOTEM, enabled: true } });
        expect(totemPatch(on, { resetAfterMin: 5 })).toEqual({ totem: { ...on, resetAfterMin: 5 } });
    });

    it("knows an installed app by its display mode", () => {
        const win = (modes: string[], standalone?: boolean) => ({
            matchMedia: (query: string) => ({ matches: modes.some((mode) => query.includes(mode)) }) as MediaQueryList,
            navigator: { standalone } as Navigator & { standalone?: boolean },
        });
        expect(runsAsInstalledApp(win(["fullscreen"]))).toBe(true);
        expect(runsAsInstalledApp(win(["standalone"]))).toBe(true);
        expect(runsAsInstalledApp(win([], true))).toBe(true);
        expect(runsAsInstalledApp(win([]))).toBe(false);
    });
});

describe("share links (QR ▾, Hub Info)", () => {
    it("puts the third-level address first and /k/{slug} second when there is one", () => {
        expect(kioskShareLinks({ path: "/k/fiera", publicUrl: "https://fiera.sites.example.com" }, "https://app.example.com"))
            .toEqual({ primary: "https://fiera.sites.example.com", app: "https://app.example.com/k/fiera" });
        expect(kioskShareLinks({ path: "/k/fiera", publicUrl: null }, "https://app.example.com")).toEqual({ primary: "https://app.example.com/k/fiera", app: null });
        expect(kioskShareLinks({ path: null, publicUrl: null }, "https://app.example.com")).toBeNull();
    });
});

describe("the kiosk as an installable app", () => {
    it("has a manifest that opens the kiosk full screen with the platform icon", () => {
        const manifest = kioskWebManifest({ slug: "fiera", title: "Fiera di Bologna 2026", lang: "it" });
        expect(manifest).toMatchObject({
            id: "/k/fiera", name: "Fiera di Bologna 2026", short_name: "Fiera di", start_url: "/k/fiera", scope: "/k/fiera", display: "fullscreen",
            background_color: "#0f1117", theme_color: "#0f1117", lang: "it",
        });
        expect(manifest.icons.map((icon) => `${icon.src} ${icon.sizes} ${icon.purpose}`)).toEqual([
            "/k/fiera/icon/svg any any", "/k/fiera/icon/192 192x192 any", "/k/fiera/icon/512 512x512 any", "/k/fiera/icon/512 512x512 maskable",
        ]);
        expect(kioskWebManifest({ slug: "fiera", title: null, lang: "en" }).name).toBe("fiera");
    });

    it("keeps short names short and accepts only slug-shaped paths and known icon sizes", () => {
        expect(kioskShortName("Arcade")).toBe("Arcade");
        expect(kioskShortName("Supercalifragilistico")).toBe("Supercalifra");
        expect(isKioskSlugShape("fiera-2026")).toBe(true);
        expect(isKioskSlugShape("../etc")).toBe(false);
        expect(kioskIconSize("192")).toBe(192);
        expect(kioskIconSize("512")).toBe(512);
        expect(kioskIconSize("svg")).toBe("svg");
        expect(kioskIconSize("1024")).toBeNull();
        expect(kioskIconSvg(192)).toMatch(/^<svg [^>]*width="192"/);
    });
});
