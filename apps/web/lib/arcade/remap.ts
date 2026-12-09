/**
 * Remapping a gamepad, one action at a time (the Arcade's controls screen, also the kiosk's): the
 * pure step of it. Bindings are stored per device in this browser (gamepad.ts, localStorage), never
 * on the server, so /arcade and every kiosk on this device share them.
 */
import { ARCADE_ACTIONS, DEFAULT_BINDINGS, type GamepadBinding, type GamepadBindings } from "./gamepad";

export interface RemapState {
    padIndex: number;
    /** Index in ARCADE_ACTIONS of the action waiting for a button. */
    step: number;
    bindings: GamepadBindings;
}

/** A fresh remapping of one pad: every action from the defaults, starting from the first. */
export function startRemap(padIndex: number): RemapState {
    return { padIndex, step: 0, bindings: { ...DEFAULT_BINDINGS } };
}

/**
 * The button pressed for the current action: the next step, or — after the last action — the
 * bindings to save (the state is then done: null).
 */
export function applyRemapBinding(state: RemapState, binding: GamepadBinding): { next: RemapState | null; completed: GamepadBindings | null } {
    const action = ARCADE_ACTIONS[state.step]!;
    const bindings = { ...state.bindings, [action]: [binding] };
    if (state.step + 1 >= ARCADE_ACTIONS.length) return { next: null, completed: bindings };
    return { next: { ...state, step: state.step + 1, bindings }, completed: null };
}
