import { Router } from "express";
import rateLimit from "express-rate-limit";
import { composeAccountHub } from "../../../composition/composeAccount";
import { authMiddleware } from "../middlewares/authMiddleware";
import type { RequestWithContext } from "../types";

/**
 * The signed-in user's Account Hub (docs/specs/ACCOUNT_HUB_AND_PROJECT_TREE.md §4, phase AH1).
 * Every route reads the JWT subject and nothing else: no id in the path, so an account can only
 * open, edit and sign out its own. The superadmin's view of any account is in adminRoutes.ts.
 *
 * - GET   /v1/users/me/account              the account project (created on first call) and the profile
 * - PATCH /v1/users/me/account              the space's name, the person's name
 * - POST  /v1/users/me/sessions/revoke      "Esci da tutti i dispositivi" (tokenVersion + sessions)
 */
export function createAccountRoutes(): Router {
    const router = Router();
    const hub = composeAccountHub();
    const readLimiter = rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: true, legacyHeaders: false });
    const writeLimiter = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: true, legacyHeaders: false });

    router.get("/users/me/account", readLimiter, authMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            res.setHeader("Cache-Control", "no-store");
            res.json({ account: await hub.open(req.auth!.userId) });
        } catch (error) {
            next(error);
        }
    });

    router.patch("/users/me/account", writeLimiter, authMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            res.json({ account: await hub.update(req.auth!.userId, req.body) });
        } catch (error) {
            next(error);
        }
    });

    router.post("/users/me/sessions/revoke", writeLimiter, authMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            res.json(await hub.revokeSessions(req.auth!.userId, req.auth!.userId));
        } catch (error) {
            next(error);
        }
    });

    return router;
}
