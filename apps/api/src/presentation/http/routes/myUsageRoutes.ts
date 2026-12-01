import { Router } from "express";
import rateLimit from "express-rate-limit";
import { GetAdminUserAnalytics } from "../../../application/use-cases/admin/GetAdminUserAnalytics";
import { MongoUserRepository } from "../../../infra/repositories/MongoUserRepository";
import { MongoProjectRepository } from "../../../infra/repositories/MongoProjectRepository";
import { MongoSiteDeploymentRepository } from "../../../infra/repositories/MongoSiteDeploymentRepository";
import { MongoPromptExecutionLogRepository } from "../../../infra/repositories/MongoPromptExecutionLogRepository";
import { MongoProjectAssetRepository } from "../../../infra/repositories/MongoProjectAssetRepository";
import { MongoBackgroundRunRepository } from "../../../infra/repositories/MongoBackgroundRunRepository";
import { MongoFormSubmissionRepository } from "../../../infra/repositories/MongoFormSubmissionRepository";
import { authMiddleware } from "../middlewares/authMiddleware";
import type { RequestWithContext } from "../types";

/**
 * GET /v1/users/me/usage — the signed-in user's own consumption (the home dashboard): the same
 * figures the superadmin sees for one user, always scoped to the JWT subject.
 */
export function createMyUsageRoutes(): Router {
    const router = Router();
    const usage = new GetAdminUserAnalytics(new MongoUserRepository(), new MongoProjectRepository(), new MongoSiteDeploymentRepository(), {
        promptLogs: new MongoPromptExecutionLogRepository(),
        assets: new MongoProjectAssetRepository(),
        backgroundRuns: new MongoBackgroundRunRepository(),
        formSubmissions: new MongoFormSubmissionRepository(),
    });
    const limiter = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: true, legacyHeaders: false });

    router.get("/users/me/usage", limiter, authMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            res.setHeader("Cache-Control", "no-store");
            res.json(await usage.execute(req.auth!.userId));
        } catch (error) {
            next(error);
        }
    });

    return router;
}
