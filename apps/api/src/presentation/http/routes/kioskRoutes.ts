/**
 * Kiosks — HTTP surface (docs/specs/KIOSK_MODE.md §5).
 *
 * Public (no account; mounted before the global JSON parser and before any router that applies
 * authMiddleware to every /v1 request):
 *   GET  /v1/kiosks/:slug                                      the shelf a guest sees
 *   GET  /v1/kiosks/:slug/items/:itemId/leaderboard         an item's top scores
 *   POST /v1/kiosks/:slug/items/:itemId/scores              a guest's score
 *
 * Signed in:
 *   GET  /v1/kiosks/:slug/viewer                               role, quota and runs of the caller
 *   POST /v1/kiosks/:slug/runs                                 "Nuovo gioco" (editors and owner)
 *   GET|POST            /v1/users/me/kiosks                    the owner's kiosks
 *   GET|PATCH|DELETE    /v1/users/me/kiosks/:kioskId
 *   GET|POST            /v1/users/me/kiosk-editors             the owner's editors (all kiosks)
 *   PATCH|DELETE        /v1/users/me/kiosk-editors/:editorUserId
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
 */
import express, { Router, type NextFunction, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import {
    KIOSK_SCORE_MAX_BYTES,
    addKioskEditorSchema,
    createKioskSchema,
    kioskCreateRunSchema,
    kioskScoreSubmitSchema,
    kioskSlugSchema,
    listLeaderboardQuerySchema,
    updateKioskEditorSchema,
    updateKioskSchema,
    type KioskErrorCode,
} from "@andy-code-cat/contracts";
import { env } from "../../../config";
import { KioskEditorRuns } from "../../../application/kiosk/KioskEditorRuns";
import { KioskScores } from "../../../application/kiosk/KioskScores";
import { ManageKioskEditors } from "../../../application/kiosk/ManageKioskEditors";
import { ManageKiosks } from "../../../application/kiosk/ManageKiosks";
import { ReadPublicKiosk } from "../../../application/kiosk/ReadPublicKiosk";
import { ManageLeaderboard } from "../../../application/leaderboard/ManageLeaderboard";
import { ManageProject } from "../../../application/use-cases/ManageProject";
import { resolveFormIpHashSalt } from "../../../application/forms/SubmitPublishedForm";
import { appHostnames, resolvePublicSitesConfig } from "../../../application/publish/publicSiteAddress";
import { composeBackgroundRunStart } from "../../../composition/composeBackgroundRunStart";
import { MongoBackgroundRunRepository } from "../../../infra/repositories/MongoBackgroundRunRepository";
import { MongoBrandAssetRepository } from "../../../infra/repositories/MongoBrandAssetRepository";
import { MongoKioskEditorRepository } from "../../../infra/repositories/MongoKioskEditorRepository";
import { MongoKioskRepository } from "../../../infra/repositories/MongoKioskRepository";
import { MongoLeaderboardRepository } from "../../../infra/repositories/MongoLeaderboardRepository";
import { MongoPlatformConfigRepository } from "../../../infra/repositories/MongoPlatformConfigRepository";
import { MongoPreviewSnapshotRepository } from "../../../infra/repositories/MongoPreviewSnapshotRepository";
import { MongoProjectMoodboardRepository } from "../../../infra/repositories/MongoProjectMoodboardRepository";
import { MongoProjectPresetRepository } from "../../../infra/repositories/MongoProjectPresetRepository";
import { MongoProjectRepository } from "../../../infra/repositories/MongoProjectRepository";
import { MongoSiteDeploymentRepository } from "../../../infra/repositories/MongoSiteDeploymentRepository";
import { MongoUserRepository } from "../../../infra/repositories/MongoUserRepository";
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

const PROJECT_ID_RE = /^[a-f0-9]{24}$/;

const MESSAGES: Partial<Record<KioskErrorCode, string>> = {
    KIOSK_NOT_FOUND: "Not found",
    KIOSK_SCORES_UNAVAILABLE: "This item keeps no scores",
    KIOSK_SCORE_INVALID: "Invalid score",
    KIOSK_SCORE_TOO_LARGE: "Score submission too large",
    KIOSK_SCORE_UNSUPPORTED_MEDIA_TYPE: "Scores must be application/json",
    KIOSK_ORIGIN_REFUSED: "Scores are accepted only from the kiosk page",
    KIOSK_RATE_LIMITED: "Too many scores, try again later",
    KIOSK_TEMPORARILY_UNAVAILABLE: "Temporarily unavailable",
};

/** Refusals of the public routes: a code, never an echo of what was sent; logs carry slug, item and code. */
function refuse(req: Request, res: Response, status: number, code: KioskErrorCode) {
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

function composeReadPublicKiosk(): ReadPublicKiosk {
    const platformConfig = new MongoPlatformConfigRepository();
    return new ReadPublicKiosk({
        kiosks: new MongoKioskRepository(),
        users: new MongoUserRepository(),
        projects: new MongoProjectRepository(),
        deployments: new MongoSiteDeploymentRepository(),
        snapshots: new MongoPreviewSnapshotRepository(),
        brandAssets: new MongoBrandAssetRepository(),
        publicSites: async () => resolvePublicSitesConfig(await platformConfig.get()),
    });
}

/** The public routes: mount before express.json() and before every router that applies authMiddleware. */
export function createKioskPublicRoutes(options: { limits?: KioskScoreLimits } = {}): Router {
    const router = Router();
    const limits = options.limits ?? DEFAULT_KIOSK_SCORE_LIMITS;
    const read = composeReadPublicKiosk();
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

    router.get("/kiosks/:slug", readLimiter, validPath, async (req: Request, res: Response) => {
        try {
            const kiosk = await read.execute(String(req.params.slug));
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
                refuse(req, res, 404, result.refused);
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
                    refuse(req, res, 404, result.refused);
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

/** The signed-in routes (owner screens, editors). Mount after express.json(). */
export function createKioskRoutes(): Router {
    const router = Router();
    const kiosks = new MongoKioskRepository();
    const editors = new MongoKioskEditorRepository();
    const projects = new MongoProjectRepository();
    const users = new MongoUserRepository();
    const guides = new ManageProject(projects, new MongoProjectPresetRepository(), new MongoProjectMoodboardRepository(), new MongoPlatformConfigRepository());
    const manageKiosks = new ManageKiosks({ kiosks, projects, guides });
    const manageEditors = new ManageKioskEditors({ editors, users });
    const editorRuns = new KioskEditorRuns({
        kiosks,
        editors,
        runs: new MongoBackgroundRunRepository(),
        projects,
        startVibeRun: composeBackgroundRunStart().startVibeRun,
    });
    const readLimiter = rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: true, legacyHeaders: false });
    const writeLimiter = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: true, legacyHeaders: false });
    // Same budget as the owner's own run starts (backgroundRunRoutes).
    const runLimiter = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: true, legacyHeaders: false });

    const slugOf = (req: Request) => kioskSlugSchema.parse(String(req.params.slug ?? ""));

    // ── Editors and owner on a kiosk ──────────────────────────────────────────────────────────
    router.get("/kiosks/:slug/viewer", readLimiter, authMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            res.json({ viewer: await editorRuns.viewer(slugOf(req), req.auth!.userId) });
        } catch (error) {
            next(error);
        }
    });

    router.post("/kiosks/:slug/runs", runLimiter, authMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            const result = await editorRuns.create(slugOf(req), req.auth!.userId, kioskCreateRunSchema.parse(req.body));
            res.status(201).json(result);
        } catch (error) {
            next(error);
        }
    });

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

    router.patch("/users/me/kiosks/:kioskId", writeLimiter, authMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            res.json({ kiosk: await manageKiosks.update(String(req.params.kioskId), req.auth!.userId, updateKioskSchema.parse(req.body)) });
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

    // ── The owner's editors (one list for all the owner's kiosks, §10.2) ───────────────────────
    router.get("/users/me/kiosk-editors", readLimiter, authMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            res.json({ editors: await manageEditors.list(req.auth!.userId) });
        } catch (error) {
            next(error);
        }
    });

    router.post("/users/me/kiosk-editors", writeLimiter, authMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            res.status(201).json({ editor: await manageEditors.add(req.auth!.userId, addKioskEditorSchema.parse(req.body)) });
        } catch (error) {
            next(error);
        }
    });

    router.patch("/users/me/kiosk-editors/:editorUserId", writeLimiter, authMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            res.json({ editor: await manageEditors.update(req.auth!.userId, String(req.params.editorUserId), updateKioskEditorSchema.parse(req.body)) });
        } catch (error) {
            next(error);
        }
    });

    router.delete("/users/me/kiosk-editors/:editorUserId", writeLimiter, authMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            await manageEditors.remove(req.auth!.userId, String(req.params.editorUserId));
            res.status(204).end();
        } catch (error) {
            next(error);
        }
    });

    return router;
}

