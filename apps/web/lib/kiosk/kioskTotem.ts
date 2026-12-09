/**
 * Totem mode of a kiosk (docs/specs/KIOSK_MODE.md §6 step B): a kiosk that runs unattended on a
 * physical screen. Pure rules and one timer, kept out of the page so they can be tested with fake
 * timers:
 *
 * - on the shelf, no input for `attractAfterSec` → the attract screen;
 * - in a game, a dialog or a sheet ("engaged"), no input for `resetAfterMin` → a visible countdown of
 *   KIOSK_TOTEM_RESET_COUNTDOWN_SEC seconds, then everything closes and the shelf is back.
 *
 * Any input (key, touch, mouse, gamepad, focus moving into the game's frame, a message of the game)
 * restarts the count and ends the attract screen or the countdown.
 */
import {
    DEFAULT_KIOSK_TOTEM, KIOSK_TOTEM_RESET_COUNTDOWN_SEC, kioskTotemSchema,
    type KioskExperienceDto, type KioskTotemSettings,
} from "@andy-code-cat/contracts";

/** The kiosk's totem settings; missing or not valid (an older API) = off. */
export function kioskTotemOf(experience: Partial<Pick<KioskExperienceDto, "totem">> | null | undefined): KioskTotemSettings {
    const parsed = kioskTotemSchema.safeParse(experience?.totem);
    return parsed.success ? parsed.data : { ...DEFAULT_KIOSK_TOTEM, enabled: false };
}

/** shelf: nothing open · engaged: a game, a dialog (leaderboard, controls, Crea) or a sheet is open. */
export type TotemContext = "shelf" | "engaged";

export type TotemPhase =
    | { kind: "active" }
    | { kind: "attract" }
    | { kind: "countdown"; secondsLeft: number }
    | { kind: "reset" };

export const TOTEM_ACTIVE: TotemPhase = { kind: "active" };

/** What the screen shows after `idleMs` without input, in a context. */
export function totemPhase(settings: KioskTotemSettings, context: TotemContext, idleMs: number): TotemPhase {
    if (!settings.enabled) return TOTEM_ACTIVE;
    if (context === "shelf") return idleMs >= settings.attractAfterSec * 1000 ? { kind: "attract" } : TOTEM_ACTIVE;
    const resetMs = settings.resetAfterMin * 60_000;
    if (idleMs < resetMs) return TOTEM_ACTIVE;
    const endMs = resetMs + KIOSK_TOTEM_RESET_COUNTDOWN_SEC * 1000;
    if (idleMs >= endMs) return { kind: "reset" };
    return { kind: "countdown", secondsLeft: Math.max(1, Math.ceil((endMs - idleMs) / 1000)) };
}

export function samePhase(a: TotemPhase, b: TotemPhase): boolean {
    return a.kind === b.kind && (a.kind !== "countdown" || a.secondsLeft === (b as { secondsLeft: number }).secondsLeft);
}

/** The phase blocks the page underneath (input ends it and is not passed on). */
export function totemPhaseCoversPage(phase: TotemPhase): boolean {
    return phase.kind === "attract" || phase.kind === "countdown";
}

export interface TotemWatcher {
    /** Someone used the screen: the count starts again, the attract screen or countdown ends. */
    input(): void;
    /** The page changed what is open; a change counts as input (the count starts from it). */
    setContext(context: TotemContext): void;
    setSettings(settings: KioskTotemSettings): void;
    phase(): TotemPhase;
    stop(): void;
}

/**
 * One interval, ticking every `tickMs`; `onPhase` is called on every change of phase. On "reset"
 * the caller closes everything; the count then starts again (the next phase is "active").
 */
export function createTotemWatcher(options: {
    settings: KioskTotemSettings;
    context: TotemContext;
    onPhase: (phase: TotemPhase) => void;
    now?: () => number;
    tickMs?: number;
}): TotemWatcher {
    const now = options.now ?? (() => Date.now());
    let settings = options.settings;
    let context = options.context;
    let lastInputAt = now();
    let current: TotemPhase = TOTEM_ACTIVE;

    const evaluate = () => {
        const next = totemPhase(settings, context, now() - lastInputAt);
        if (next.kind === "reset") {
            current = next;
            options.onPhase(next);
            // The reset happened: the count starts from it, as after an input.
            lastInputAt = now();
            current = TOTEM_ACTIVE;
            options.onPhase(current);
            return;
        }
        if (samePhase(next, current)) return;
        current = next;
        options.onPhase(next);
    };

    const timer = setInterval(evaluate, options.tickMs ?? 1000);

    return {
        input() {
            lastInputAt = now();
            evaluate();
        },
        setContext(next) {
            if (next === context) return;
            context = next;
            lastInputAt = now();
            evaluate();
        },
        setSettings(next) {
            settings = next;
            evaluate();
        },
        phase: () => current,
        stop() {
            clearInterval(timer);
        },
    };
}

/** A whole number typed in the Hub, in [min, max]; null when it is not one. */
export function totemNumber(value: string, min: number, max: number): number | null {
    const text = value.trim();
    if (!text) return null;
    const number = Number(text.replace(",", "."));
    if (!Number.isInteger(number) || number < min || number > max) return null;
    return number;
}

/** The whole totem setting after one change (the settings PATCH replaces `totem` as a whole). */
export function totemPatch(current: Partial<KioskTotemSettings> | null | undefined, change: Partial<KioskTotemSettings>): { totem: KioskTotemSettings } {
    return { totem: { ...DEFAULT_KIOSK_TOTEM, ...(current ?? {}), ...change } };
}

/** The page runs as an installed app (PWA): fullscreen or standalone display, or iOS's home screen. */
export function runsAsInstalledApp(win: Pick<Window, "matchMedia"> & { navigator: Navigator & { standalone?: boolean } }): boolean {
    try {
        if (win.matchMedia("(display-mode: fullscreen)").matches || win.matchMedia("(display-mode: standalone)").matches) return true;
    } catch { /* no matchMedia: not installed */ }
    return win.navigator.standalone === true;
}
