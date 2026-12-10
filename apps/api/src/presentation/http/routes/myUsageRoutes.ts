import { Router } from "express";
import { MongoCostTransactionRepository } from "../../../infra/repositories/MongoCostTransactionRepository";
import rateLimit from "express-rate-limit";
import { GetAdminUserAnalytics } from "../../../application/use-cases/admin/GetAdminUserAnalytics";
import { MongoUserRepository } from "../../../infra/repositories/MongoUserRepository";
import { MongoProjectRepository } from "../../../infra/repositories/MongoProjectRepository";
import { MongoSiteDeploymentRepository } from "../../../infra/repositories/MongoSiteDeploymentRepository";
import { MongoPromptExecutionLogRepository } from "../../../infra/repositories/MongoPromptExecutionLogRepository";
import { MongoProjectAssetRepository } from "../../../infra/repositories/MongoProjectAssetRepository";
import { MongoBackgroundRunRepository } from "../../../infra/repositories/MongoBackgroundRunRepository";
import { MongoFormSubmissionRepository } from "../../../infra/repositories/MongoFormSubmissionRepository";
import { MongoSiteVisitRepository } from "../../../infra/repositories/MongoSiteVisitRepository";
import { authMiddleware } from "../middlewares/authMiddleware";
import { spendControl } from "../../../application/billing/SpendControl";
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
        costLedger: new MongoCostTransactionRepository(),
    });
    const siteVisits = new MongoSiteVisitRepository();
    const limiter = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: true, legacyHeaders: false });

    router.get("/users/me/usage", limiter, authMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            res.setHeader("Cache-Control", "no-store");
            const result = await usage.execute(req.auth!.userId);
            // The same 30 days, seen from the other side: external views of the user's sites.
            const days = result.activity.byDay.map((day) => day.day);
            const views = days.length > 0
                ? await siteVisits.externalViewsByDayForOwner(req.auth!.userId, days[0]!, days[days.length - 1]!)
                : [];
            const byDay = new Map(views.map((row) => [row.day, row.views]));
            const siteVisitsByDay = days.map((day) => ({ day, views: byDay.get(day) ?? 0 }));
            res.json({
                ...result,
                siteVisits: {
                    total: siteVisitsByDay.reduce((sum, row) => sum + row.views, 0),
                    // The owner's own views (from the network they use the app from), kept apart.
                    internalTotal: views.reduce((sum, row) => sum + row.internalViews, 0),
                    byDay: siteVisitsByDay,
                },
            });
        } catch (error) {
            next(error);
        }
    });

    /**
     * GET /v1/users/me/credits — the signed-in user's own service credits
     * (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9.7): balance and movements only for a prepaid account.
     */
    router.get("/users/me/credits", limiter, authMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            res.setHeader("Cache-Control", "no-store");
            res.json(await spendControl().credits.myCredits(req.auth!.userId));
        } catch (error) {
            next(error);
        }
    });

    return router;
}
