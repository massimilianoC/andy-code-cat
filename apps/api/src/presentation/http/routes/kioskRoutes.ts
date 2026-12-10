/**
 * Kiosks — HTTP surface (docs/specs/KIOSK_MODE.md §5).
 *
 * Public (no account; mounted before the global JSON parser and before any router that applies
 * authMiddleware to every /v1 request):
 *   GET  /v1/kiosks/:slug                                      the shelf a guest sees
 *   GET  /v1/kiosks/:slug/items/:itemId/leaderboard         an item's top scores
 *   POST /v1/kiosks/:slug/items/:itemId/scores              a guest's score
 *   POST /v1/kiosks/:slug/guest-proposals                   Sorprendimi for a guest (KIOSK_MODE §12.6 K4)
 *   POST /v1/kiosks/:slug/guest-runs                        a guest's creation
 *   GET  /v1/kiosks/:slug/guest-runs/:runId                 its progress, with the run's signed ticket
 *                                                              in the X-Kiosk-Ticket header (never the URL;
 *                                                              `?ticket=` is still read for one release)
 *
 * Signed in (the owner creates inside a kiosk through POST /v1/background-runs with `kioskId`):
 *   GET|POST            /v1/users/me/kiosks                    the owner's kiosks
 *   GET|PATCH|DELETE    /v1/users/me/kiosks/:kioskId
 *   POST                /v1/users/me/kiosks/:kioskId/pending/:itemId/approve|reject
 *                                                              the approval queue of guest creations
 *
 * The score route is the anonymous form-submit stack (publishedFormSubmitRoutes.ts) applied to one
 * number: rate limits per IP and per kiosk before any work, JSON only, Origin of the app, a 2 KB
 * body, a honeypot, and the client IP stored only as a salted hash. It is called by the kiosk page
 * on the app origin (the game reaches it only through the page, by postMessage), so the Origin it
 * accepts is an app origin, never the published sites' origin.
 *
 * `:itemId` is a project id, named for what it is here: an item of the kiosk named by `:slug`. These
 * routes carry no account and no x-project-id header; the kiosk is their scope (ReadPublicKiosk.item),
 * not the project-path scope of the signed-in project routes.
 *
 * The guest creation routes are the critical tier (anonymous calls the owner pays for). They carry
 * the score route's stack with their own, tighter limits — per IP and per kiosk, counted before any
 * work, a refused request included — JSON only, an app Origin/Referer, a 16 KB body, a strict
 * envelope and a honeypot; KioskGuestCreation adds the kiosk's switches, its monthly count (reserved
 * atomically) and its monthly spending cap (the ledger). A refusal answers a code, never what was
 * sent, and never the owner's state (a full run queue reads KIOSK_GUEST_BUSY).
 */
import express, { Router, type NextFunction, type Request, type Response } from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import {
    KIOSK_GUEST_BODY_MAX_BYTES,
    KIOSK_GUEST_ERROR_CODES,
    KIOSK_GUEST_TICKET_HEADER,
    KIOSK_SCORE_MAX_BYTES,
    createKioskSchema,
    kioskGuestProposalSchema,
    kioskGuestRunSchema,
    kioskScoreSubmitSchema,
    kioskSlugSchema,
    listLeaderboardQuerySchema,
    kioskOwnerUpdateSchema,
    type KioskErrorCode,
    type KioskGuestErrorCode,
} from "@andy-code-cat/contracts";
import { env } from "../../../config";
import { KioskScores } from "../../../application/kiosk/KioskScores";
import { ManageLeaderboard } from "../../../application/leaderboard/ManageLeaderboard";
import { resolveFormIpHashSalt } from "../../../application/forms/SubmitPublishedForm";
import { appHostnames } from "../../../application/publish/publicSiteAddress";
import { composeKioskGuestCreation, composeManageKiosks, composeReadKioskInProgress, composeReadPublicKiosk } from "../../../composition/composeKiosk";
import { MongoLeaderboardRepository } from "../../../infra/repositories/MongoLeaderboardRepository";
import { authMiddleware } from "../middlewares/authMiddleware";
import type { RequestWithContext } from "../types";

export interface KioskScoreLimits {
    /** Score posts per window from one client IP, across every kiosk. */
    perIp: number;
    /** Score posts per window addressed to one kiosk, from any IP. */
    perKiosk: number;
    windowMs: number;
}

/** In-memory counters, as the form-submit route (single API instance; a second one needs a shared store). */
export const DEFAULT_KIOSK_SCORE_LIMITS: KioskScoreLimits = {
    perIp: 60,
    perKiosk: 600,
    windowMs: 10 * 60_000,
};

/**
 * The public read of one kiosk (GET /v1/kiosks/:slug), besides the per-IP read limit: every guest
 * page polls it every minute, and each read resolves up to KIOSK_MAX_ITEMS deployments, so one kiosk
 * (a crowd, or many IPs) has a ceiling of its own.
 */
export interface KioskReadLimits {
    perKiosk: number;
    windowMs: number;
}

export const DEFAULT_KIOSK_READ_LIMITS: KioskReadLimits = {
    perKiosk: 600,
    windowMs: 60_000,
};

/**
 * Guest creation (proposals and runs): far tighter than scores, each a paid model call. The kiosk's
 * own monthly count and spending cap are the real budget; these stop bursts before any work.
 */
export interface KioskGuestLimits {
    /** Proposals (Sorprendimi) per window from one client IP, across every kiosk. */
    proposalsPerIp: number;
    /** Run starts per window from one client IP, across every kiosk. */
    runsPerIp: number;
    /** Proposals and run starts per window addressed to one kiosk, from any IP. */
    perKiosk: number;
    windowMs: number;
}

export const DEFAULT_KIOSK_GUEST_LIMITS: KioskGuestLimits = {
    proposalsPerIp: 20,
    runsPerIp: 5,
    perKiosk: 120,
    windowMs: 60 * 60_000,
};

const PROJECT_ID_RE = /^[a-f0-9]{24}$/;
/** A background run's id (randomUUID). */
const RUN_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const GUEST_CODES = new Set<string>(KIOSK_GUEST_ERROR_CODES);

type KioskRefusalCode = KioskErrorCode | KioskGuestErrorCode;

const MESSAGES: Partial<Record<KioskRefusalCode, string>> = {
    KIOSK_NOT_FOUND: "Not found",
    KIOSK_SCORES_UNAVAILABLE: "This item keeps no scores",
    KIOSK_SCORE_INVALID: "Invalid score",
    KIOSK_SCORE_TOO_LARGE: "Score submission too large",
    KIOSK_SCORE_UNSUPPORTED_MEDIA_TYPE: "Scores must be application/json",
    KIOSK_ORIGIN_REFUSED: "Scores are accepted only from the kiosk page",
    KIOSK_RATE_LIMITED: "Too many scores, try again later",
    KIOSK_TEMPORARILY_UNAVAILABLE: "Temporarily unavailable",
    KIOSK_GUEST_CREATION_OFF: "Guests cannot create in this kiosk",
    KIOSK_GUEST_SURPRISE_OFF: "Sorprendimi is off in this kiosk",
    KIOSK_GUEST_QUOTA_REACHED: "This kiosk's creations for this month are used up",
    KIOSK_GUEST_SPEND_CAP_REACHED: "This kiosk's monthly budget for guests is used up",
    KIOSK_GUEST_UNAVAILABLE: "Il servizio è momentaneamente non disponibile, riprova più tardi.",
    KIOSK_GUEST_PRESET_REFUSED: "This kiosk does not make that kind of item",
    KIOSK_GUEST_TICKET_INVALID: "This proposal has expired",
    KIOSK_GUEST_INVALID: "Invalid request",
    KIOSK_GUEST_TOO_LARGE: "Request too large",
    KIOSK_GUEST_UNSUPPORTED_MEDIA_TYPE: "Requests must be application/json",
    KIOSK_GUEST_PROPOSAL_FAILED: "Andy could not write a proposal now",
    KIOSK_GUEST_RUN_NOT_FOUND: "Not found",
    KIOSK_GUEST_BUSY: "Andy is busy, try again in a few minutes",
    KIOSK_GUEST_QUEUE_FULL: "This kiosk cannot take more creations now",
    KIOSK_LEADERBOARDS_OFF: "Leaderboards are off in this kiosk",
};

/** A refused score read or write: a function switched off is 403, anything else not found. */
const scoreRefusalStatus = (code: string) => (code === "KIOSK_LEADERBOARDS_OFF" ? 403 : 404);

/** Refusals of the public routes: a code, never an echo of what was sent; logs carry slug, item and code. */
function refuse(req: Request, res: Response, status: number, code: KioskRefusalCode) {
    console.warn("[kiosk-public] refused", {
        slug: String(req.params.slug ?? "").slice(0, 32),
        projectId: String(req.params.itemId ?? "").slice(0, 24),
        status,
        code,
    });
    res.status(status).setHeader("Cache-Control", "no-store").json({ error: MESSAGES[code] ?? code, code });
}

/**
 * Origin, else Referer, must name an app host (CORS_ORIGIN). Without any configured app host
 * (local development) it must name the host the request arrived on. A request with neither header
 * is not the kiosk page: refused.
 */
export function fromAppOrigin(req: Request, appHosts: readonly string[]): boolean {
    const claimed = req.get("origin") ?? req.get("referer");
    if (!claimed) return false;
    try {
        const url = new URL(claimed);
        if (url.protocol !== "http:" && url.protocol !== "https:") return false;
        const host = url.hostname.toLowerCase();
        return appHosts.length > 0 ? appHosts.includes(host) : host === (req.hostname ?? "").toLowerCase();
    } catch {
        // "null" (sandboxed frames, opaque origins) and malformed values.
        return false;
    }
}

/** The public routes: mount before express.json() and before every router that applies authMiddleware. */
export function createKioskPublicRoutes(options: { limits?: KioskScoreLimits; guestLimits?: KioskGuestLimits; readLimits?: KioskReadLimits } = {}): Router {
    const router = Router();
    const limits = options.limits ?? DEFAULT_KIOSK_SCORE_LIMITS;
    const guestLimits = options.guestLimits ?? DEFAULT_KIOSK_GUEST_LIMITS;
    const readLimits = options.readLimits ?? DEFAULT_KIOSK_READ_LIMITS;
    const read = composeReadPublicKiosk();
    const guestCreation = composeKioskGuestCreation({ read });
    const scores = new KioskScores({
        read,
        leaderboard: new ManageLeaderboard(new MongoLeaderboardRepository()),
        ipHashSalt: resolveFormIpHashSalt(env),
    });
    const appHosts = appHostnames(env.CORS_ORIGIN);

    const readLimiter = rateLimit({
        windowMs: 60_000,
        limit: 120,
        standardHeaders: true,
        legacyHeaders: false,
        handler: (req, res) => refuse(req, res, 429, "KIOSK_RATE_LIMITED"),
    });
    const readPerKioskLimiter = rateLimit({
        windowMs: readLimits.windowMs,
        limit: readLimits.perKiosk,
        standardHeaders: true,
        legacyHeaders: false,
        keyGenerator: (req) => `kiosk-read:${String(req.params.slug ?? "").slice(0, 32)}`,
        handler: (req, res) => refuse(req, res, 429, "KIOSK_RATE_LIMITED"),
    });
    const perIpLimiter = rateLimit({
        windowMs: limits.windowMs,
        limit: limits.perIp,
        standardHeaders: true,
        legacyHeaders: false,
        handler: (req, res) => refuse(req, res, 429, "KIOSK_RATE_LIMITED"),
    });
    const perKioskLimiter = rateLimit({
        windowMs: limits.windowMs,
        limit: limits.perKiosk,
        standardHeaders: true,
        legacyHeaders: false,
        keyGenerator: (req) => `kiosk:${String(req.params.slug ?? "").slice(0, 32)}`,
        handler: (req, res) => refuse(req, res, 429, "KIOSK_RATE_LIMITED"),
    });
    const parseJson = express.json({ limit: KIOSK_SCORE_MAX_BYTES, type: "application/json", strict: true });

    /** Shape of the path before any lookup: a bad slug or project id is a plain 404. */
    function validPath(req: Request, res: Response, next: NextFunction) {
        const slugOk = kioskSlugSchema.safeParse(String(req.params.slug ?? "")).success;
        const projectOk = req.params.itemId === undefined || PROJECT_ID_RE.test(String(req.params.itemId));
        if (!slugOk || !projectOk) {
            refuse(req, res, 404, "KIOSK_NOT_FOUND");
            return;
        }
        next();
    }

    function requireJson(req: Request, res: Response, next: NextFunction) {
        if (!req.is("application/json")) {
            refuse(req, res, 415, "KIOSK_SCORE_UNSUPPORTED_MEDIA_TYPE");
            return;
        }
        next();
    }

    function requireAppOrigin(req: Request, res: Response, next: NextFunction) {
        if (!fromAppOrigin(req, appHosts)) {
            refuse(req, res, 403, "KIOSK_ORIGIN_REFUSED");
            return;
        }
        next();
    }

    /** body-parser errors can quote the body: mapped to a code, never forwarded. */
    function parseBody(req: Request, res: Response, next: NextFunction) {
        parseJson(req, res, (error?: unknown) => {
            if (error) {
                const type = (error as { type?: string }).type;
                refuse(req, res, type === "entity.too.large" ? 413 : 400, type === "entity.too.large" ? "KIOSK_SCORE_TOO_LARGE" : "KIOSK_SCORE_INVALID");
                return;
            }
            next();
        });
    }

    // ── Guest creation (critical tier) ───────────────────────────────────────────────────────
    const guestLimiter = (limit: number, key: (req: Request) => string) => rateLimit({
        windowMs: guestLimits.windowMs,
        limit,
        standardHeaders: true,
        legacyHeaders: false,
        keyGenerator: key,
        handler: (req, res) => refuse(req, res, 429, "KIOSK_RATE_LIMITED"),
    });
    // ipKeyGenerator groups an IPv6 address by its /56 subnet, so rotating addresses inside one
    // network cannot dodge the per-IP limits.
    const ipKey = (prefix: string) => (req: Request) => `${prefix}:${ipKeyGenerator(req.ip ?? "")}`;
    const proposalsPerIp = guestLimiter(guestLimits.proposalsPerIp, ipKey("guest-proposal"));
    const runsPerIp = guestLimiter(guestLimits.runsPerIp, ipKey("guest-run"));
    // One budget per kiosk for proposals and runs together: a crowd (or a botnet) on one kiosk.
    const guestPerKiosk = guestLimiter(guestLimits.perKiosk, (req) => `guest-kiosk:${String(req.params.slug ?? "").slice(0, 32)}`);
    const parseGuestJson = express.json({ limit: KIOSK_GUEST_BODY_MAX_BYTES, type: "application/json", strict: true });

    function requireGuestJson(req: Request, res: Response, next: NextFunction) {
        if (!req.is("application/json")) {
            refuse(req, res, 415, "KIOSK_GUEST_UNSUPPORTED_MEDIA_TYPE");
            return;
        }
        next();
    }

    function parseGuestBody(req: Request, res: Response, next: NextFunction) {
        parseGuestJson(req, res, (error?: unknown) => {
            if (error) {
                const tooLarge = (error as { type?: string }).type === "entity.too.large";
                refuse(req, res, tooLarge ? 413 : 400, tooLarge ? "KIOSK_GUEST_TOO_LARGE" : "KIOSK_GUEST_INVALID");
                return;
            }
            next();
        });
    }

    /** The use case's refusals by their code; the run start's own (limits, worker) never reach a guest as they are. */
    function guestFailure(req: Request, res: Response, error: unknown) {
        const { code, statusCode } = error as { code?: string; statusCode?: number };
        if (code === "KIOSK_NOT_FOUND") refuse(req, res, 404, "KIOSK_NOT_FOUND");
        else if (code && GUEST_CODES.has(code) && statusCode) refuse(req, res, statusCode, code as KioskGuestErrorCode);
        else if (statusCode === 429) refuse(req, res, 429, "KIOSK_GUEST_BUSY");
        else {
            console.error("[kiosk-public] guest creation failed", { slug: String(req.params.slug).slice(0, 32), code: code ?? null, error: error instanceof Error ? error.name : "unknown" });
            refuse(req, res, 503, "KIOSK_TEMPORARILY_UNAVAILABLE");
        }
    }

    router.post(
        "/kiosks/:slug/guest-proposals",
        proposalsPerIp,
        guestPerKiosk,
        validPath,
        requireGuestJson,
        requireAppOrigin,
        parseGuestBody,
        async (req: Request, res: Response) => {
            const envelope = kioskGuestProposalSchema.safeParse(req.body);
            if (!envelope.success) {
                refuse(req, res, 400, "KIOSK_GUEST_INVALID");
                return;
            }
            if (envelope.data.hp) {
                console.warn("[kiosk-public] honeypot", { slug: String(req.params.slug).slice(0, 32) });
                res.status(202).setHeader("Cache-Control", "no-store").json({ ok: true });
                return;
            }
            try {
                const { hp: _hp, ...input } = envelope.data;
                // The guest's network, as the per-IP limits group it: hashed by the use case, never stored.
                const proposal = await guestCreation.propose(String(req.params.slug), { ...input, network: ipKeyGenerator(req.ip ?? "") });
                res.status(200).setHeader("Cache-Control", "no-store").json({ proposal });
            } catch (error) {
                guestFailure(req, res, error);
            }
        },
    );

    router.post(
        "/kiosks/:slug/guest-runs",
        runsPerIp,
        guestPerKiosk,
        validPath,
        requireGuestJson,
        requireAppOrigin,
        parseGuestBody,
        async (req: Request, res: Response) => {
            const envelope = kioskGuestRunSchema.safeParse(req.body);
            if (!envelope.success) {
                refuse(req, res, 400, "KIOSK_GUEST_INVALID");
                return;
            }
            if (envelope.data.hp) {
                console.warn("[kiosk-public] honeypot", { slug: String(req.params.slug).slice(0, 32) });
                res.status(202).setHeader("Cache-Control", "no-store").json({ ok: true });
                return;
            }
            try {
                const { hp: _hp, ...input } = envelope.data;
                const run = await guestCreation.start(String(req.params.slug), { ...input, network: ipKeyGenerator(req.ip ?? "") });
                res.status(201).setHeader("Cache-Control", "no-store").json({ run });
            } catch (error) {
                guestFailure(req, res, error);
            }
        },
    );

    router.get("/kiosks/:slug/guest-runs/:runId", readLimiter, validPath, async (req: Request, res: Response) => {
        const runId = String(req.params.runId ?? "");
        // The header (kept out of access logs). The query parameter is the pages opened before
        // 2026.12.10: accepted for one release, then removed (KIOSK_MODE.md §11, security notes).
        const ticket = req.get(KIOSK_GUEST_TICKET_HEADER) ?? (typeof req.query.ticket === "string" ? req.query.ticket : "");
        if (!RUN_ID_RE.test(runId) || !ticket || ticket.length > 512) {
            refuse(req, res, 404, "KIOSK_GUEST_RUN_NOT_FOUND");
            return;
        }
        try {
            const run = await guestCreation.state(String(req.params.slug), runId, ticket);
            res.setHeader("Cache-Control", "no-store");
            res.json({ run });
        } catch (error) {
            guestFailure(req, res, error);
        }
    });

    router.get("/kiosks/:slug", readLimiter, readPerKioskLimiter, validPath, async (req: Request, res: Response) => {
        try {
            const kiosk = await read.execute(String(req.params.slug));
            // Proposals' drafts no run took in time go (the guest page reads this every minute).
            void guestCreation.sweepDraftsOf(String(req.params.slug)).catch(() => undefined);
            // Short: the shelf changes when the owner publishes, and it is read on every visit.
            res.setHeader("Cache-Control", "no-cache");
            res.json({ kiosk });
        } catch (error) {
            const code = (error as { code?: string }).code;
            if (code === "KIOSK_NOT_FOUND") refuse(req, res, 404, "KIOSK_NOT_FOUND");
            else {
                console.error("[kiosk-public] read failed", { slug: String(req.params.slug).slice(0, 32), error: error instanceof Error ? error.name : "unknown" });
                refuse(req, res, 503, "KIOSK_TEMPORARILY_UNAVAILABLE");
            }
        }
    });

    router.get("/kiosks/:slug/items/:itemId/leaderboard", readLimiter, validPath, async (req: Request, res: Response) => {
        const query = listLeaderboardQuerySchema.safeParse(req.query);
        if (!query.success) {
            refuse(req, res, 400, "KIOSK_SCORE_INVALID");
            return;
        }
        try {
            const result = await scores.top(String(req.params.slug), String(req.params.itemId), query.data.boardId, query.data.limit);
            if ("refused" in result) {
                refuse(req, res, scoreRefusalStatus(result.refused), result.refused);
                return;
            }
            res.setHeader("Cache-Control", "no-store");
            res.json({ boardId: query.data.boardId, entries: result.entries });
        } catch (error) {
            console.error("[kiosk-public] leaderboard read failed", { error: error instanceof Error ? error.name : "unknown" });
            refuse(req, res, 503, "KIOSK_TEMPORARILY_UNAVAILABLE");
        }
    });

    router.post(
        "/kiosks/:slug/items/:itemId/scores",
        perIpLimiter,
        perKioskLimiter,
        validPath,
        requireJson,
        requireAppOrigin,
        parseBody,
        async (req: Request, res: Response) => {
            const envelope = kioskScoreSubmitSchema.safeParse(req.body);
            if (!envelope.success) {
                refuse(req, res, 400, "KIOSK_SCORE_INVALID");
                return;
            }
            // Honeypot filled: answered like a stored score, nothing stored.
            if (envelope.data.hp) {
                console.warn("[kiosk-public] honeypot", { slug: String(req.params.slug).slice(0, 32) });
                res.status(202).setHeader("Cache-Control", "no-store").json({ ok: true });
                return;
            }
            try {
                const result = await scores.submit(String(req.params.slug), String(req.params.itemId), {
                    boardId: envelope.data.boardId,
                    player: envelope.data.player,
                    score: envelope.data.score,
                }, req.ip ?? "");
                if ("refused" in result) {
                    refuse(req, res, scoreRefusalStatus(result.refused), result.refused);
                    return;
                }
                res.status(201).setHeader("Cache-Control", "no-store").json(result);
            } catch (error) {
                // Only the error's name: a driver message could quote the document being written.
                console.error("[kiosk-public] score failed", { error: error instanceof Error ? error.name : "unknown" });
                refuse(req, res, 503, "KIOSK_TEMPORARILY_UNAVAILABLE");
            }
        },
    );

    return router;
}

/** The signed-in routes (the owner's kiosks and approval queue). Mount after express.json(). */
export function createKioskRoutes(): Router {
    const router = Router();
    const manageKiosks = composeManageKiosks();
    const readInProgress = composeReadKioskInProgress();
    const readLimiter = rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: true, legacyHeaders: false });
    const writeLimiter = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: true, legacyHeaders: false });

    // The editors' "Nuovo gioco" (GET /kiosks/:slug/viewer, POST /kiosks/:slug/runs) is retired
    // (KIOSK_MODE.md §12.1.9): guests create through the guest routes, the owner through
    // POST /v1/background-runs with the kiosk's id. The `kiosk_editors` records stay untouched.

    // ── The owner's kiosks ───────────────────────────────────────────────────────────────────
    router.get("/users/me/kiosks", readLimiter, authMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            res.json({ kiosks: await manageKiosks.list(req.auth!.userId) });
        } catch (error) {
            next(error);
        }
    });

    router.post("/users/me/kiosks", writeLimiter, authMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            res.status(201).json({ kiosk: await manageKiosks.create(req.auth!.userId, createKioskSchema.parse(req.body)) });
        } catch (error) {
            next(error);
        }
    });

    // Before "/:kioskId", which would read "default" as an id.
    router.get("/users/me/kiosks/default", readLimiter, authMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            res.json({ kiosk: await manageKiosks.getDefault(req.auth!.userId) });
        } catch (error) {
            next(error);
        }
    });

    router.get("/users/me/kiosks/:kioskId", readLimiter, authMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            res.json({ kiosk: await manageKiosks.get(String(req.params.kioskId), req.auth!.userId) });
        } catch (error) {
            next(error);
        }
    });

    // The owner's work in progress on the kiosk's shelf ("In sviluppo", KIOSK_MODE.md §11): only the
    // owner's own kiosk (another account's id answers 404), never part of the public read.
    router.get("/users/me/kiosks/:kioskId/in-progress", readLimiter, authMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            res.json({ items: await readInProgress.execute(String(req.params.kioskId), req.auth!.userId) });
        } catch (error) {
            next(error);
        }
    });

    router.patch("/users/me/kiosks/:kioskId", writeLimiter, authMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            res.json({ kiosk: await manageKiosks.update(String(req.params.kioskId), req.auth!.userId, kioskOwnerUpdateSchema.parse(req.body)) });
        } catch (error) {
            next(error);
        }
    });

    router.delete("/users/me/kiosks/:kioskId", writeLimiter, authMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            await manageKiosks.remove(String(req.params.kioskId), req.auth!.userId);
            res.status(204).end();
        } catch (error) {
            next(error);
        }
    });

    // ── The approval queue (KIOSK_MODE.md §12.8) ─────────────────────────────────────────────
    // A malformed project id names nothing waiting: the same 404 as an id that is not queued.
    const approval = (action: "approvePending" | "rejectPending") => async (req: RequestWithContext, res: Response, next: NextFunction) => {
        try {
            const projectId = String(req.params.itemId);
            if (!PROJECT_ID_RE.test(projectId)) {
                res.status(404).json({ error: "Not waiting for approval in this kiosk", code: "KIOSK_PENDING_NOT_FOUND" });
                return;
            }
            res.json({ kiosk: await manageKiosks[action](String(req.params.kioskId), req.auth!.userId, projectId) });
        } catch (error) {
            next(error);
        }
    };
    router.post("/users/me/kiosks/:kioskId/pending/:itemId/approve", writeLimiter, authMiddleware, approval("approvePending"));
    router.post("/users/me/kiosks/:kioskId/pending/:itemId/reject", writeLimiter, authMiddleware, approval("rejectPending"));

    return router;
}

