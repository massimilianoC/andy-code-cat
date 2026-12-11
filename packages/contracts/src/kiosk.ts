import { z } from "zod";
import { kioskSlugFormatSchema } from "./publish";
import { LEADERBOARD_PLAYER_MAX_CHARS, leaderboardBoardIdSchema, LEADERBOARD_DEFAULT_BOARD_ID, LEADERBOARD_MAX_SCORE } from "./leaderboard";
import { BACKGROUND_RUN_PROMPT_MAX_CHARS, BACKGROUND_RUN_PROMPT_MIN_CHARS } from "./backgroundRun";
import { GENERATOR_EXTRA_MAX_CHARS, GENERATOR_MAX_WHEELS, generatorConfigSchema, type GeneratorConfig } from "./generator";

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
 * kiosk, so the same name is the kiosk's third-level address in subdomain mode (§6 step B).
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

// ── Settings (KIOSK_MODE.md §12) ─────────────────────────────────────────────────────────────────

/** The view a kiosk opens with (§12.1.6): today's Arcade shelf, or the dashboard-like grid. */
export const KIOSK_VIEWS = ["arcade", "libreria"] as const;
export type KioskView = (typeof KIOSK_VIEWS)[number];
/** Arcade's functions as per-kiosk switches (§12.1.7). */
export const KIOSK_FUNCTIONS = ["leaderboards", "surprise", "create", "improve", "saves", "controls"] as const;
export type KioskFunction = (typeof KIOSK_FUNCTIONS)[number];
/** Card fields a kiosk may show besides cover and title, which always show (§12.1.6). */
export const KIOSK_CARD_FIELDS = ["description", "tags", "record", "author", "newBadge", "cost", "date"] as const;
export type KioskCardField = (typeof KIOSK_CARD_FIELDS)[number];
/** Who may create in the kiosk (§12.1.9): only the owner, or guests too at the owner's expense. */
export const KIOSK_ACCESS_MODES = ["owner", "guests"] as const;
export type KioskAccessMode = (typeof KIOSK_ACCESS_MODES)[number];
/** What happens to a guest's creation (§12.8): the owner approves it, or it goes on the shelf at once. */
export const KIOSK_PUBLISH_MODES = ["approve", "immediate"] as const;
export type KioskPublishMode = (typeof KIOSK_PUBLISH_MODES)[number];
/** Where the shelf comes from: hand-picked, or every game of the owner (Arcade, §12.4). */
export const KIOSK_SHELF_SOURCES = ["manual", "allGames"] as const;
export type KioskShelfSource = (typeof KIOSK_SHELF_SOURCES)[number];

/** Reels a kiosk may have on (§12.7: gamepad use); the generator schema keeps 8 as the hard limit. */
export const KIOSK_MAX_REELS_ON = 6;
export const KIOSK_GUEST_MONTHLY_MAX = 500;
export const KIOSK_SPEND_CAP_MAX_EUR = 1000;
export const KIOSK_CREATE_LABEL_MAX_CHARS = 40;

/**
 * Totem mode (KIOSK_MODE.md §6 step B): the kiosk runs unattended on a physical screen. Off by
 * default; a kiosk stored before it existed reads as off (kioskSettingsOf).
 */
export const KIOSK_TOTEM_ATTRACT_MIN_SEC = 15;
export const KIOSK_TOTEM_ATTRACT_MAX_SEC = 600;
export const KIOSK_TOTEM_RESET_MIN_MIN = 1;
export const KIOSK_TOTEM_RESET_MAX_MIN = 30;
/** Seconds of the visible countdown before an idle reset; any input cancels it. */
export const KIOSK_TOTEM_RESET_COUNTDOWN_SEC = 10;

export const kioskTotemSchema = z.object({
    enabled: z.boolean(),
    /** On the shelf with no input for this long, the attract screen starts. */
    attractAfterSec: z.number().int().min(KIOSK_TOTEM_ATTRACT_MIN_SEC).max(KIOSK_TOTEM_ATTRACT_MAX_SEC),
    /** In a game, a dialog or a sheet with no input for this long, everything closes (after a countdown). */
    resetAfterMin: z.number().int().min(KIOSK_TOTEM_RESET_MIN_MIN).max(KIOSK_TOTEM_RESET_MAX_MIN),
    /** Keep the screen on (Screen Wake Lock) while the kiosk is open. */
    wakeLock: z.boolean(),
}).strict();
export type KioskTotemSettings = z.infer<typeof kioskTotemSchema>;

export const DEFAULT_KIOSK_TOTEM: KioskTotemSettings = { enabled: false, attractAfterSec: 60, resetAfterMin: 3, wakeLock: true };

function uniqueEnumList<const T extends readonly [string, ...string[]]>(values: T) {
    return z.array(z.enum(values)).max(values.length).refine((list) => new Set(list).size === list.length, "Duplicate values");
}

export const kioskSettingsSchema = z.object({
    view: z.enum(KIOSK_VIEWS),
    /** The guest may switch between the two views (only when the Libreria view is controller-ready). */
    guestCanSwitchView: z.boolean(),
    cardFields: uniqueEnumList(KIOSK_CARD_FIELDS),
    functions: uniqueEnumList(KIOSK_FUNCTIONS),
    shelfSource: z.enum(KIOSK_SHELF_SOURCES),
    access: z.enum(KIOSK_ACCESS_MODES),
    publishMode: z.enum(KIOSK_PUBLISH_MODES),
    /** Guest creations per UTC month, across all guests of this kiosk. */
    guestMonthlyCreations: z.number().int().min(0).max(KIOSK_GUEST_MONTHLY_MAX),
    /** Guest spending per UTC month (EUR), read from the cost ledger rows carrying this kiosk's id. */
    guestMonthlySpendCapEur: z.number().min(0).max(KIOSK_SPEND_CAP_MAX_EUR),
    /** Text of the call to action; empty = the default ("Crea nuovo"). */
    createLabel: z.string().trim().max(KIOSK_CREATE_LABEL_MAX_CHARS),
    /** The kiosk's own copy of a library generator (§12.7); null = the library default (Arcade's). */
    generator: generatorConfigSchema
        .refine((config) => config.wheels.length <= KIOSK_MAX_REELS_ON, `At most ${KIOSK_MAX_REELS_ON} reels`)
        .nullable(),
    /** Totem mode: attract loop, idle reset, wake lock (§6 step B). */
    totem: kioskTotemSchema,
}).strict();
export type KioskSettings = z.infer<typeof kioskSettingsSchema>;

/**
 * A new kiosk: the Libreria view, every function on (ready for a demo; Sorprendimi says what it
 * costs), only the owner creates until Accesso opens it to guests, guest creations need approval.
 */
export const DEFAULT_KIOSK_SETTINGS: KioskSettings = {
    view: "libreria",
    guestCanSwitchView: false,
    cardFields: ["description", "tags"],
    functions: [...KIOSK_FUNCTIONS],
    shelfSource: "manual",
    access: "owner",
    publishMode: "approve",
    guestMonthlyCreations: 20,
    guestMonthlySpendCapEur: 10,
    createLabel: "",
    generator: null,
    totem: { ...DEFAULT_KIOSK_TOTEM },
};

/** Arcade, the account's default kiosk (§12.8): every function on, every game of the owner. */
export const ARCADE_KIOSK_SETTINGS: KioskSettings = {
    ...DEFAULT_KIOSK_SETTINGS,
    view: "arcade",
    cardFields: ["description", "tags", "record", "newBadge"],
    functions: [...KIOSK_FUNCTIONS],
    shelfSource: "allGames",
};

export const kioskSettingsPatchSchema = kioskSettingsSchema.partial().strict()
    .refine((patch) => Object.keys(patch).length > 0, "Nothing to update");
export type KioskSettingsPatch = z.infer<typeof kioskSettingsPatchSchema>;

/**
 * The settings of a stored kiosk: each stored field that is still valid, the base for the rest. A
 * kiosk stored before settings existed, or with a field a later version dropped, reads as the base.
 */
export function kioskSettingsOf(stored: unknown, base: KioskSettings = DEFAULT_KIOSK_SETTINGS): KioskSettings {
    const out: Record<string, unknown> = { ...base };
    if (stored && typeof stored === "object") {
        const shape = kioskSettingsSchema.shape as Record<string, z.ZodTypeAny>;
        for (const [key, value] of Object.entries(stored as Record<string, unknown>)) {
            const field = shape[key];
            if (!field) continue;
            const parsed = field.safeParse(value);
            if (parsed.success) out[key] = parsed.data;
        }
    }
    return out as KioskSettings;
}

// ── Guest creation (KIOSK_MODE.md §12.6 K4, §12.7) ──────────────────────────────────────────────
//
// A guest of a kiosk whose access is "guests" creates at the owner's expense: Sorprendimi (Andy's
// proposal) and the run start are anonymous, paid calls, so their bodies are small, strict and
// bounded here, and the caps (monthly count, monthly spending) are the kiosk's.

/** Body cap of the guest creation routes: the reels' values plus the brief, with room. */
export const KIOSK_GUEST_BODY_MAX_BYTES = 16 * 1024;
/** A signed ticket (`payload.signature`, base64url): reuse of a proposal's draft, a run's progress. */
export const KIOSK_GUEST_TICKET_MAX_CHARS = 512;

const guestKeySchema = z.string().regex(/^[a-z][a-zA-Z0-9_-]{0,31}$/);
const guestTicketSchema = z.string().min(16).max(KIOSK_GUEST_TICKET_MAX_CHARS).regex(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
const guestLanguageSchema = z.string().min(2).max(10).regex(/^[A-Za-z-]+$/);
/** The honeypot: a field no person fills; filled, the request is answered and nothing is done. */
const guestHoneypotSchema = z.string().max(200).optional();

/**
 * Sorprendimi for a guest: the drawn option of each reel and the guest's own text (the seed). The
 * server builds the proposal's request from the kiosk's generator (generatorProposalPrompt), so a
 * guest never sends a prompt here. `proposalTicket` (from an earlier proposal) reuses its draft.
 */
export const kioskGuestProposalSchema = z.object({
    values: z.record(guestKeySchema, guestKeySchema)
        .refine((values) => Object.keys(values).length <= GENERATOR_MAX_WHEELS, "Too many reels"),
    seed: z.string().max(GENERATOR_EXTRA_MAX_CHARS).default(""),
    uiLanguage: guestLanguageSchema.optional(),
    proposalTicket: guestTicketSchema.optional(),
    hp: guestHoneypotSchema,
}).strict();
export type KioskGuestProposalInput = z.input<typeof kioskGuestProposalSchema>;

/**
 * A guest's run: what the composer was set to, never a prompt. The server builds the prompt with the
 * kiosk's generator (generatorRun, the composer's own composition) and pins the preset its format
 * row names; every value must be an option of the generator (unknown → 400). `brief` is the guest's
 * own text; `surprised` (the dice were thrown) and `proposed` (Andy wrote the brief) decide the
 * surprise line. `proposalTicket` names the proposal whose draft the run uses.
 */
export const kioskGuestRunSchema = z.object({
    values: z.record(guestKeySchema, guestKeySchema)
        .refine((values) => Object.keys(values).length <= GENERATOR_MAX_WHEELS, "Too many reels"),
    brief: z.string().max(GENERATOR_EXTRA_MAX_CHARS).default(""),
    surprised: z.boolean().default(false),
    proposed: z.boolean().default(false),
    uiLanguage: guestLanguageSchema.optional(),
    proposalTicket: guestTicketSchema.optional(),
    hp: guestHoneypotSchema,
}).strict();
export type KioskGuestRunInput = z.input<typeof kioskGuestRunSchema>;

export const KIOSK_GUEST_ERROR_CODES = [
    /** The kiosk does not let guests create now (access, the create function, paused). */
    "KIOSK_GUEST_CREATION_OFF",
    /** Sorprendimi is switched off on this kiosk. */
    "KIOSK_GUEST_SURPRISE_OFF",
    /** Kept for pages opened before C2 (2026-12-11): the API now answers KIOSK_GUEST_UNAVAILABLE instead. */
    "KIOSK_GUEST_QUOTA_REACHED",
    /** Kept for pages opened before C2 (2026-12-11): the API now answers KIOSK_GUEST_UNAVAILABLE instead. */
    "KIOSK_GUEST_SPEND_CAP_REACHED",
    /**
     * A cap of the kiosk (spending, per-network spending, monthly creations) or the owner's prepaid
     * credit refused the guest (C2): a neutral answer that never says the operator ran out; the owner
     * is told the real reason.
     */
    "KIOSK_GUEST_UNAVAILABLE",
    "KIOSK_GUEST_PRESET_REFUSED",
    "KIOSK_GUEST_TICKET_INVALID",
    "KIOSK_GUEST_INVALID",
    "KIOSK_GUEST_TOO_LARGE",
    "KIOSK_GUEST_UNSUPPORTED_MEDIA_TYPE",
    "KIOSK_GUEST_PROPOSAL_FAILED",
    "KIOSK_GUEST_RUN_NOT_FOUND",
    /** The owner's runs in flight are at their limit: a guest may try again later. */
    "KIOSK_GUEST_BUSY",
    /** The approval queue (or the hand-picked shelf) has no room: nothing was started. */
    "KIOSK_GUEST_QUEUE_FULL",
] as const;
export type KioskGuestErrorCode = (typeof KIOSK_GUEST_ERROR_CODES)[number];

/** Andy's proposal for a guest, and the ticket that lets the run use its draft (short-lived). */
export interface KioskGuestProposalDto {
    title: string;
    summary: string;
    ticket: string;
}

/**
 * The request header that carries a guest run's ticket when its progress is read
 * (GET /v1/kiosks/:slug/guest-runs/:runId). A header, not the query string, so access logs that
 * record the URL never record the ticket (no access log format prints this header).
 */
export const KIOSK_GUEST_TICKET_HEADER = "X-Kiosk-Ticket";

/** A guest's run as started: what the guest's progress view reads it by. */
export interface KioskGuestRunDto {
    runId: string;
    /** Signed, bound to this run and kiosk: the only key to its progress. */
    ticket: string;
    /** Publish mode "approve": the item waits for the owner before it reaches the shelf. */
    awaitsApproval: boolean;
}

/**
 * working: being made · pending: waiting for the owner's approval · ready: guests see it now ·
 * rejected: the owner rejected it (recorded on the kiosk, never inferred) · unavailable: done, but
 * guests do not see it (not on the shelf, not published, or approved and later taken off the
 * shelf) · failed: the run did not finish.
 */
export const KIOSK_GUEST_RUN_PHASES = ["working", "pending", "ready", "rejected", "unavailable", "failed"] as const;
export type KioskGuestRunPhase = (typeof KIOSK_GUEST_RUN_PHASES)[number];

/**
 * The state of a guest's run, read only with its ticket (so a page reads only the runs it started):
 * the guest page's banner and its "being written" rows. Never the prompt, the costs or the owner's data.
 */
export interface KioskGuestRunStateDto {
    runId: string;
    phase: KioskGuestRunPhase;
    /** The item's name: the proposal's title while it is made (when it came from one), then the brief's. */
    title?: string;
}

/**
 * Path of a kiosk on the app origin. In subdomain mode a kiosk also has a third-level address
 * (`KioskDto.publicUrl`, §6 step B), which leads here.
 */
export function kioskPath(slug: string): string {
    return `/k/${slug}`;
}

/** The kiosk's web app manifest (PWA, §6 step B), on the app origin next to the page. */
export function kioskManifestPath(slug: string): string {
    return `/k/${slug}/manifest.webmanifest`;
}

const projectIdSchema = z.string().regex(/^[a-f0-9]{24}$/, "Invalid project id");

export const kioskSlugSchema = kioskSlugFormatSchema;

const shelfIdsSchema = z.array(projectIdSchema).max(KIOSK_MAX_ITEMS)
    .refine((ids) => new Set(ids).size === ids.length, "Duplicate items");

export const createKioskSchema = z.object({
    slug: kioskSlugSchema,
    title: z.string().trim().min(1).max(KIOSK_TITLE_MAX_CHARS),
}).strict();
export type CreateKioskInput = z.infer<typeof createKioskSchema>;

export const updateKioskSchema = z.object({
    title: z.string().trim().min(1).max(KIOSK_TITLE_MAX_CHARS).optional(),
    slug: kioskSlugSchema.optional(),
    /** The shelf, in order. Every id must be a live project of the owner. */
    itemIds: shelfIdsSchema.optional(),
    /**
     * The shelf the client edited (sent with `itemIds`): the change is applied only while the stored
     * shelf still equals it, else 409 KIOSK_SHELF_CHANGED (an item appended meanwhile is kept).
     */
    itemIdsBase: shelfIdsSchema.optional(),
    /** The guide project new items inherit from (§9.1); null clears it. */
    guideProjectId: projectIdSchema.nullable().optional(),
    status: z.enum(KIOSK_STATUSES).optional(),
    /** Changed settings only; the rest are kept. */
    settings: kioskSettingsSchema.partial().strict().optional(),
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
    "KIOSK_DEFAULT_UNDELETABLE",
    /** The shelf changed since the Hub read it (a guest's item, another tab): reload, then edit. */
    "KIOSK_SHELF_CHANGED",
    /** The kiosk's leaderboards function is off: no score is read or taken. */
    "KIOSK_LEADERBOARDS_OFF",
] as const;

/** The default kiosk's title when it is created (the owner may rename it). */
export const DEFAULT_KIOSK_TITLE = "Arcade";
export type KioskErrorCode = (typeof KIOSK_ERROR_CODES)[number];

// ── DTOs ────────────────────────────────────────────────────────────────────────────────────────

/** The owner's view of one kiosk. */
export interface KioskDto {
    id: string;
    /** Null for a kiosk without an address yet (Arcade, until the owner publishes it). */
    slug: string | null;
    /** The account's default kiosk: the one the app bar's Arcade button starts. */
    isDefault: boolean;
    settings: KioskSettings;
    title: string;
    status: KioskStatus;
    skin: KioskSkin;
    /** MVP: the owner's brand themes the shell (§5 "brand: owner"). */
    brand: "owner";
    itemIds: string[];
    /** Guest creations waiting for the owner's approval (publish mode "approve"): never on the shelf. */
    pendingItemIds: string[];
    guideProjectId: string | null;
    /**
     * The kiosk's cover: an image of its own media, set in the Kiosk Hub's Media section
     * (`PUT /v1/projects/:id/cover`, kiosk-aware). Absent for none. For the kiosk card and, later,
     * the attract screen (KIOSK_MODE.md §11).
     */
    coverAssetId?: string;
    /** `/k/{slug}` on the app origin; null without a slug. */
    path: string | null;
    /**
     * The third-level address `https://{slug}.{publicDomain}` (subdomain mode, §6 step B), which
     * leads to `path`; null in path mode, without a slug, or when the installation cannot offer it.
     */
    publicUrl: string | null;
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
    /** Card fields (§12.1.6), sent only when the kiosk shows them. */
    author?: string;
    /** ISO date of the live deployment. */
    publishedAt?: string;
    /** Best score on the item's default board. */
    record?: { player: string; score: number } | null;
    /** Published in the last 7 days. */
    isNew?: boolean;
    /** What the item cost to make, EUR (the ledger's total for the project). */
    costEur?: number;
}

/** What a guest's view shows and allows, from the kiosk's settings (never its caps or counts). */
export interface KioskExperienceDto {
    view: KioskView;
    guestCanSwitchView: boolean;
    cardFields: KioskCardField[];
    functions: KioskFunction[];
    /** The call to action ("" = the default text). */
    createLabel: string;
    /** A guest may create now: access "guests", create on, the kiosk active. Caps are checked at start. */
    guestCanCreate: boolean;
    /** The kiosk's generator for the composer and Sorprendimi; null = the library default. */
    generator: GeneratorConfig | null;
    /** Totem mode (attract loop, idle reset, wake lock); `enabled: false` = an ordinary page. */
    totem: KioskTotemSettings;
}

export interface KioskPublicDto {
    slug: string;
    title: string;
    skin: KioskSkin;
    experience: KioskExperienceDto;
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

/**
 * The owner's work in progress in a kiosk (KIOSK_MODE.md §11, "In sviluppo"): read only through the
 * signed-in owner route (`GET /v1/users/me/kiosks/:kioskId/in-progress`), never part of
 * `KioskPublicDto`. `draft`: a version exists and is not live; `update`: live, with a newer version
 * not yet published.
 */
export const KIOSK_IN_PROGRESS_STATES = ["draft", "update"] as const;
export type KioskInProgressState = (typeof KIOSK_IN_PROGRESS_STATES)[number];

export interface KioskInProgressItemDto {
    projectId: string;
    title: string;
    synopsis: string;
    /** The project's featured image (`/p/media/{assetId}`), origin-relative; null when it has none. */
    coverUrl: string | null;
    state: KioskInProgressState;
    /** ISO date of the version being worked on (the project's active version). */
    updatedAt: string;
}

// ── Owner hub ──────────────────────────────────────────────────────────────────────────────────
// The Kiosk Hub (KIOSK_MODE.md §12.6 K2): the owner's edits and the approval queue.

/**
 * The owner's PATCH of a kiosk: the shared update, and `slug: null` takes the address away (the
 * kiosk is then reachable by nobody but its owner, as Arcade before it is published).
 */
export const kioskOwnerUpdateSchema = updateKioskSchema.innerType()
    .extend({ slug: kioskSlugSchema.nullable().optional() })
    .strict()
    .refine((input) => Object.keys(input).length > 0, "Nothing to update")
    // `itemIdsBase` only makes sense with the `itemIds` it is the base of.
    .refine((input) => !input.itemIdsBase || Boolean(input.itemIds), { message: "itemIdsBase goes with itemIds", path: ["itemIdsBase"] });
export type KioskOwnerUpdateInput = z.infer<typeof kioskOwnerUpdateSchema>;

/** Refusals of the approval queue (POST …/pending/:projectId/approve|reject). */
export const KIOSK_APPROVAL_ERROR_CODES = [
    /** The project is not waiting for approval in this kiosk. */
    "KIOSK_PENDING_NOT_FOUND",
    /** The shelf already holds KIOSK_MAX_ITEMS items: remove one, then approve. */
    "KIOSK_SHELF_FULL",
    /** Approving publishes the creation; the publish was refused (`details.reason`): it stays queued. */
    "KIOSK_APPROVAL_PUBLISH_FAILED",
] as const;
export type KioskApprovalErrorCode = (typeof KIOSK_APPROVAL_ERROR_CODES)[number];
