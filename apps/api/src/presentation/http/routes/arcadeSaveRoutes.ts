import { Router, type NextFunction, type Response } from "express";
import rateLimit from "express-rate-limit";
import { arcadeStateKeySchema, deleteArcadeStateQuerySchema, putArcadeStateSchema } from "@andy-code-cat/contracts";
import { ManageArcadeState } from "../../../application/arcade/ManageArcadeState";
import { arcadeSubjectOfUser, type ArcadeStateScope } from "../../../domain/entities/ArcadeState";
import { MongoArcadeStateRepository } from "../../../infra/repositories/MongoArcadeStateRepository";
import { MongoProjectRepository } from "../../../infra/repositories/MongoProjectRepository";
import { authMiddleware } from "../middlewares/authMiddleware";
import { createSandboxMiddleware } from "../middlewares/sandboxMiddleware";
import type { RequestWithContext } from "../types";

/**
 * Arcade saves of the player for one game (docs/specs/ARCADE_SDK.md "Saves", PROJECT_DATA_STORE.md
 * phase D2). Called by the Arcade shell, never by the game. Double sandbox as for leaderboards; the
 * subject is the JWT's user, so a player can only reach their own keys.
 */
export function createArcadeSaveRoutes(): Router {
    const router = Router();
    const manage = new ManageArcadeState(new MongoArcadeStateRepository());
    const sandboxMiddleware = createSandboxMiddleware(new MongoProjectRepository());
    const readLimiter = rateLimit({ windowMs: 60_000, limit: 240, standardHeaders: true, legacyHeaders: false });
    const writeLimiter = rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: true, legacyHeaders: false });

    function samePathProject(req: RequestWithContext, res: Response, next: NextFunction) {
        if (req.params.projectId !== req.sandbox?.projectId) {
            res.status(403).json({ error: "Project not accessible for current user" });
            return;
        }
        next();
    }

    function scopeOf(req: RequestWithContext): ArcadeStateScope {
        return { ownerUserId: req.auth!.userId, projectId: req.sandbox!.projectId, subjectKey: arcadeSubjectOfUser(req.auth!.userId) };
    }

    function keyOf(req: RequestWithContext): string {
        const parsed = arcadeStateKeySchema.safeParse(req.params.key);
        if (!parsed.success) throw Object.assign(new Error("Invalid save key"), { statusCode: 400, code: "STATE_INVALID", userMessage: "Invalid save key." });
        return parsed.data;
    }

    const guarded = [authMiddleware, sandboxMiddleware, samePathProject] as const;

    router.get("/projects/:projectId/arcade/saves", readLimiter, ...guarded, async (req: RequestWithContext, res, next) => {
        try {
            res.json(await manage.list(scopeOf(req)));
        } catch (error) {
            next(error);
        }
    });

    router.get("/projects/:projectId/arcade/saves/:key", readLimiter, ...guarded, async (req: RequestWithContext, res, next) => {
        try {
            res.json(await manage.load(scopeOf(req), keyOf(req)));
        } catch (error) {
            next(error);
        }
    });

    router.put("/projects/:projectId/arcade/saves/:key", writeLimiter, ...guarded, async (req: RequestWithContext, res, next) => {
        try {
            const key = keyOf(req);
            const parsed = putArcadeStateSchema.safeParse(req.body);
            if (!parsed.success) throw Object.assign(new Error("Invalid save"), { statusCode: 400, code: "STATE_INVALID", userMessage: "A save needs a JSON value and the revision that was read." });
            res.json(await manage.save(scopeOf(req), key, { value: parsed.data.value, revision: parsed.data.revision }));
        } catch (error) {
            next(error);
        }
    });

    router.delete("/projects/:projectId/arcade/saves/:key", writeLimiter, ...guarded, async (req: RequestWithContext, res, next) => {
        try {
            const key = keyOf(req);
            const parsed = deleteArcadeStateQuerySchema.safeParse(req.query);
            if (!parsed.success) throw Object.assign(new Error("Invalid revision"), { statusCode: 400, code: "STATE_INVALID", userMessage: "Removing a save needs the revision that was read." });
            await manage.remove(scopeOf(req), key, parsed.data.revision);
            res.status(204).end();
        } catch (error) {
            next(error);
        }
    });

    return router;
}
