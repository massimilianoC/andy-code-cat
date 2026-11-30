import { ARCADE_STATE_ERROR_CODES } from "./arcadeState";

/**
 * Error model of the platform runtime (docs/specs/ANDY_RUNTIME.md §4, SDK_PLAN_REVIEW §2.4).
 *
 * - Asynchronous operations reject with an `Error` whose `code` is in this closed list; they never
 *   resolve a failure object.
 * - Codes keep the capability prefix the server already uses (`STATE_*`, later `DATA_*`, `SITE_*`,
 *   `SOUND_*`); there is no translation table.
 * - Every refusal, synchronous or asynchronous, emits `andy:refused` on `document` with
 *   `{ capability, op, code }` — never the values involved.
 */
export const ANDY_REFUSED_EVENT = "andy:refused";

/** Capabilities that can refuse an operation, as they appear in `andy:refused`. */
export const ANDY_CAPABILITIES = ["state", "forms"] as const;
export type AndyCapability = (typeof ANDY_CAPABILITIES)[number];

export const ANDY_ERROR_CODES = [
    ...ARCADE_STATE_ERROR_CODES,
    "FORMS_UNAVAILABLE",
] as const;
export type AndyErrorCode = (typeof ANDY_ERROR_CODES)[number];

export interface AndyRefusalDetail {
    capability: AndyCapability;
    op: string;
    code: AndyErrorCode;
}
