import { Router, type NextFunction, type Response } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { approveSiteDataCollectionsSchema } from "@andy-code-cat/contracts";
import { siteDataError, type SiteDataCollections } from "../../../application/siteData/SiteDataCollections";
import { composeSiteDataCollections } from "../../../composition/composeSiteData";
import { MongoProjectRepository } from "../../../infra/repositories/MongoProjectRepository";
import { authMiddleware } from "../middlewares/authMiddleware";
import { createSandboxMiddleware } from "../middlewares/sandboxMiddleware";
import type { RequestWithContext } from "../types";

const snapshotIdSchema = z.string().min(1).max(120);

/**
 * The owner's side of site data (D3b): approve the collections a version declares (the publish
 * gate's way out), and the preview's data. Double sandbox, as every owner data route.
 *
 *   POST /v1/projects/:projectId/data/collections/approve   { snapshotId, collections: [{ id, publicFields, importSeed }] }
 *   GET  /v1/projects/:projectId/data/collections/pending?snapshotId=…  → { pending: SiteDataApprovalRequiredDto | null }
 *   GET  /v1/projects/:projectId/data/preview?snapshotId=…  → { data: AndyDataRuntimeConfig | null }
 */
export function createSiteDataRoutes(siteData: SiteDataCollections = composeSiteDataCollections()): Router {
    const router = Router();
    const sandboxMiddleware = createSandboxMiddleware(new MongoProjectRepository());
    const readLimiter = rateLimit({ windowMs: 60_000, limit: 240, standardHeaders: true, legacyHeaders: false });
    const writeLimiter = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: true, legacyHeaders: false });

    function samePathProject(req: RequestWithContext, res: Response, next: NextFunction) {
        if (req.params.projectId !== req.sandbox?.projectId) {
            res.status(403).json({ error: "Project not accessible for current user" });
            return;
        }
        next();
    }
    const guarded = [authMiddleware, sandboxMiddleware, samePathProject] as const;
    const scopeOf = (req: RequestWithContext) => ({ ownerUserId: req.auth!.userId, projectId: req.sandbox!.projectId });

    router.post("/projects/:projectId/data/collections/approve", writeLimiter, ...guarded, async (req: RequestWithContext, res, next) => {
        try {
            const parsed = approveSiteDataCollectionsSchema.safeParse(req.body);
            if (!parsed.success) throw siteDataError("DATA_APPROVAL_INVALID", "Invalid approval.", parsed.error.flatten());
            res.json(await siteData.approve(scopeOf(req), parsed.data));
        } catch (error) {
            next(error);
        }
    });

    // The approval a version waits for (the Workspace deep link of a held background run opens it).
    router.get("/projects/:projectId/data/collections/pending", readLimiter, ...guarded, async (req: RequestWithContext, res, next) => {
        try {
            const snapshotId = snapshotIdSchema.safeParse(req.query.snapshotId);
            if (!snapshotId.success) throw siteDataError("DATA_APPROVAL_INVALID", "Name the version.");
            res.setHeader("Cache-Control", "no-store").json({ pending: await siteData.pendingApproval(scopeOf(req), snapshotId.data) });
        } catch (error) {
            next(error);
        }
    });

    router.get("/projects/:projectId/data/preview", readLimiter, ...guarded, async (req: RequestWithContext, res, next) => {
        try {
            const snapshotId = snapshotIdSchema.safeParse(req.query.snapshotId);
            if (!snapshotId.success) throw siteDataError("DATA_APPROVAL_INVALID", "Name the version to preview.");
            res.setHeader("Cache-Control", "no-store").json({ data: await siteData.previewData(scopeOf(req), snapshotId.data) });
        } catch (error) {
            next(error);
        }
    });

    return router;
}
