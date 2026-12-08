import { z } from "zod";
import { customSlugSchema } from "./publish";
import { LEADERBOARD_PLAYER_MAX_CHARS, leaderboardBoardIdSchema, LEADERBOARD_DEFAULT_BOARD_ID, LEADERBOARD_MAX_SCORE } from "./leaderboard";
import { BACKGROUND_RUN_PROMPT_MAX_CHARS, BACKGROUND_RUN_PROMPT_MIN_CHARS } from "./backgroundRun";

/**
 * Kiosk — a curated shelf of published artifacts with an address and three roles
 * (docs/specs/KIOSK_MODE.md §2, §5).
 *
 * - Guest: anyone with the link `/k/{slug}`; sees only the published items, plays, leaves a score.
 * - Editor: a signed-in account the owner added; creates items on the owner's behalf within a
 *   monthly count of creations and improvements. The count is per editor across all the owner's
 *   kiosks (§10.2), so the limit lives with the editor, not with one kiosk.
 * - Owner: the kiosk's creator; everything.
 *
 * The slug shares one namespace with published-site slugs (§10.3): one slug is either a site or a
 * kiosk, so a third-level address can come later without a migration.
 */

export const KIOSK_TITLE_MAX_CHARS = 80;
/** Items on one shelf: a gamepad list stays navigable, the public read stays one bounded query. */
export const KIOSK_MAX_ITEMS = 48;
export const KIOSK_MAX_PER_OWNER = 20;
export const KIOSK_MAX_EDITORS_PER_OWNER = 50;
/** Upper bound the owner can grant per editor and month, for creations and for improvements. */
export const KIOSK_EDITOR_MONTHLY_MAX = 100;
/** Body cap of the public score route (the form-submit stack uses 16 KB for whole forms). */
export const KIOSK_SCORE_MAX_BYTES = 2 * 1024;

export const KIOSK_STATUSES = ["active", "paused"] as const;
export type KioskStatus = (typeof KIOSK_STATUSES)[number];
/** One skin in the MVP (console + phone layout). */
export const KIOSK_SKINS = ["console"] as const;
export type KioskSkin = (typeof KIOSK_SKINS)[number];

/** Path of a kiosk on the app origin. The third-level address comes later (§6 step B). */
export function kioskPath(slug: string): string {
    return `/k/${slug}`;
}

const projectIdSchema = z.string().regex(/^[a-f0-9]{24}$/, "Invalid project id");

export const kioskSlugSchema = customSlugSchema;

export const createKioskSchema = z.object({
    slug: kioskSlugSchema,
    title: z.string().trim().min(1).max(KIOSK_TITLE_MAX_CHARS),
}).strict();
export type CreateKioskInput = z.infer<typeof createKioskSchema>;

export const updateKioskSchema = z.object({
    title: z.string().trim().min(1).max(KIOSK_TITLE_MAX_CHARS).optional(),
    slug: kioskSlugSchema.optional(),
    /** The shelf, in order. Every id must be a live project of the owner. */
    itemIds: z.array(projectIdSchema).max(KIOSK_MAX_ITEMS)
        .refine((ids) => new Set(ids).size === ids.length, "Duplicate items")
        .optional(),
    /** The guide project new items inherit from (§9.1); null clears it. */
    guideProjectId: projectIdSchema.nullable().optional(),
    status: z.enum(KIOSK_STATUSES).optional(),
}).strict().refine((input) => Object.keys(input).length > 0, "Nothing to update");
export type UpdateKioskInput = z.infer<typeof updateKioskSchema>;

const monthlyCountSchema = z.number().int().min(0).max(KIOSK_EDITOR_MONTHLY_MAX);

export const addKioskEditorSchema = z.object({
    /** An existing account: editors are never invited by creating an account. */
    email: z.string().trim().toLowerCase().email().max(254),
    monthlyCreations: monthlyCountSchema,
    monthlyImprovements: monthlyCountSchema,
}).strict();
export type AddKioskEditorInput = z.infer<typeof addKioskEditorSchema>;

export const updateKioskEditorSchema = z.object({
    monthlyCreations: monthlyCountSchema,
    monthlyImprovements: monthlyCountSchema,
}).strict();
export type UpdateKioskEditorInput = z.infer<typeof updateKioskEditorSchema>;

/** "Nuovo gioco" by an editor: the prompt of the background Vibe run started on the owner's behalf. */
export const kioskCreateRunSchema = z.object({
    prompt: z.string().trim().min(BACKGROUND_RUN_PROMPT_MIN_CHARS).max(BACKGROUND_RUN_PROMPT_MAX_CHARS),
    uiLanguage: z.string().min(2).max(10).optional(),
}).strict();
export type KioskCreateRunInput = z.infer<typeof kioskCreateRunSchema>;

/**
 * A guest's score, posted by the kiosk shell after the game sent it (Arcade SDK `submitScore`).
 * `hp` is the honeypot: a field no person fills; filled, the score is answered as stored and dropped.
 */
export const kioskScoreSubmitSchema = z.object({
    boardId: leaderboardBoardIdSchema.default(LEADERBOARD_DEFAULT_BOARD_ID),
    player: z.string()
        .trim()
        .min(1)
        .max(LEADERBOARD_PLAYER_MAX_CHARS)
        .regex(/^[\p{L}\p{N} ._-]+$/u, "Letters, digits, spaces and . _ - only"),
    score: z.number().int().min(0).max(LEADERBOARD_MAX_SCORE),
    hp: z.string().max(200).optional(),
}).strict();
export type KioskScoreSubmitInput = z.input<typeof kioskScoreSubmitSchema>;

export const KIOSK_ERROR_CODES = [
    "KIOSK_NOT_FOUND",
    "KIOSK_SLUG_TAKEN",
    "KIOSK_LIMIT_REACHED",
    "KIOSK_ITEM_INVALID",
    "KIOSK_ITEM_NOT_FOUND",
    "KIOSK_GUIDE_INVALID",
    "KIOSK_EDITOR_ACCOUNT_NOT_FOUND",
    "KIOSK_EDITOR_SELF",
    "KIOSK_EDITOR_EXISTS",
    "KIOSK_EDITOR_NOT_FOUND",
    "KIOSK_EDITORS_LIMIT_REACHED",
    "KIOSK_NOT_EDITOR",
    "KIOSK_EDITOR_QUOTA_REACHED",
    "KIOSK_PAUSED",
    "KIOSK_SCORES_UNAVAILABLE",
    "KIOSK_SCORE_INVALID",
    "KIOSK_SCORE_TOO_LARGE",
    "KIOSK_SCORE_UNSUPPORTED_MEDIA_TYPE",
    "KIOSK_ORIGIN_REFUSED",
    "KIOSK_RATE_LIMITED",
    "KIOSK_TEMPORARILY_UNAVAILABLE",
] as const;
export type KioskErrorCode = (typeof KIOSK_ERROR_CODES)[number];

// ── DTOs ────────────────────────────────────────────────────────────────────────────────────────

/** The owner's view of one kiosk. */
export interface KioskDto {
    id: string;
    slug: string;
    title: string;
    status: KioskStatus;
    skin: KioskSkin;
    /** MVP: the owner's brand themes the shell (§5 "brand: owner"). */
    brand: "owner";
    itemIds: string[];
    guideProjectId: string | null;
    /** `/k/{slug}` on the app origin. */
    path: string;
    createdAt: string;
    updatedAt: string;
}

/** An editor of the owner: one limit for all the owner's kiosks (§10.2). */
export interface KioskEditorDto {
    userId: string;
    email: string;
    monthlyCreations: number;
    monthlyImprovements: number;
    /** What this editor started in the current month (UTC), across all the owner's kiosks. */
    usage: { month: string; creations: number; improvements: number };
}

/** One item a guest sees: a published project of the owner, at its published address. */
export interface KioskPublicItemDto {
    projectId: string;
    title: string;
    synopsis: string;
    tags: string[];
    /** Public cover image (`/p/media/{assetId}`), origin-relative; null when the project has none. */
    coverUrl: string | null;
    /** The published address (resolvePublicSiteUrl); origin-relative ones resolve against the API origin. */
    publicUrl: string;
    /** The published version declares a leaderboard (artifactProfile capability): guest scores are on. */
    leaderboard: boolean;
}

export interface KioskPublicDto {
    slug: string;
    title: string;
    skin: KioskSkin;
    /** Shell colours from the owner's brand (guide palette first, then the account's), at most 5 hex values. */
    theme: { colors: string[] };
    items: KioskPublicItemDto[];
}

/** A kiosk run started by the signed-in editor (or the owner), for the editor's own progress view. */
export interface KioskRunDto {
    id: string;
    kind: "create" | "improve";
    projectId: string;
    projectName?: string;
    status: string;
    createdAt: string;
    finishedAt?: string;
    error?: { code: string; message: string };
}

/** What the signed-in visitor may do on this kiosk. */
export interface KioskViewerDto {
    role: "owner" | "editor" | "guest";
    /** Editors: their monthly limits and what they used; the owner has no limit. */
    quota?: { month: string; creations: { used: number; limit: number }; improvements: { used: number; limit: number } };
    /** The visitor's kiosk runs of the last days, newest first (editors and owner). */
    runs: KioskRunDto[];
}
