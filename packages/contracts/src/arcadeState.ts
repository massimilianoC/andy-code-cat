import { z } from "zod";

/**
 * Arcade saves (PROJECT_DATA_STORE.md phase D2, `state` kind with the `player_own` policy).
 *
 * A game stores small JSON values under its own keys — a save slot, progress, achievements,
 * settings — for the player who is playing it. The game never talks to the network: it calls
 * `AndyArcade.save/load/remove`, the Arcade shell calls these routes with the player's session.
 * Every write names the revision it read, so two tabs never silently overwrite a save.
 */

/** Lowercase letters, digits, dash and underscore; starts with a letter or digit; max 32. */
export const arcadeStateKeySchema = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,31}$/, "Invalid save key");

export const ARCADE_STATE_LIMITS = {
    /** Serialized JSON size of one value. */
    maxValueBytes: 64 * 1024,
    /** Keys one player keeps for one game. */
    maxKeysPerPlayer: 20,
} as const;

/**
 * `revision` is the one the client read: 0 creates the key and is refused if it already exists;
 * any other value updates it and is refused if someone wrote in between (STATE_REVISION_STALE).
 */
export const putArcadeStateSchema = z.object({
    value: z.unknown().refine((value) => value !== undefined, "A value is required"),
    revision: z.number().int().min(0),
}).strict();

export const deleteArcadeStateQuerySchema = z.object({
    revision: z.coerce.number().int().min(1),
});

export interface ArcadeStateEntryDto {
    key: string;
    revision: number;
    sizeBytes: number;
    updatedAt: string;
}

export interface ArcadeStateValueDto extends ArcadeStateEntryDto {
    value: unknown;
}

export interface ArcadeStateListDto {
    entries: ArcadeStateEntryDto[];
    limits: { maxValueBytes: number; maxKeysPerPlayer: number };
}

/** Error codes a save can answer; the SDK rejects with the same code. */
export const ARCADE_STATE_ERROR_CODES = [
    "STATE_NOT_FOUND",
    "STATE_REVISION_STALE",
    "STATE_VALUE_TOO_LARGE",
    "STATE_KEY_LIMIT",
    "STATE_INVALID",
    "STATE_UNAVAILABLE",
] as const;
export type ArcadeStateErrorCode = (typeof ARCADE_STATE_ERROR_CODES)[number];

/** Size the server counts for a value: its JSON serialization in UTF-8. Undefined when not JSON. */
export function arcadeStateValueBytes(value: unknown): number | undefined {
    let json: string | undefined;
    try {
        json = JSON.stringify(value);
    } catch {
        return undefined;
    }
    if (json === undefined) return undefined;
    return new TextEncoder().encode(json).length;
}
