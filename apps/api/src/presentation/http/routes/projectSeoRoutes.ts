import { Router } from "express";
import fs from "fs";
import { updateProjectSeoSchema } from "@andy-code-cat/contracts";
import { authMiddleware } from "../middlewares/authMiddleware";
import { createSandboxMiddleware } from "../middlewares/sandboxMiddleware";
import { MongoProjectRepository } from "../../../infra/repositories/MongoProjectRepository";
import { MongoSiteDeploymentRepository } from "../../../infra/repositories/MongoSiteDeploymentRepository";
import { MongoPreviewSnapshotRepository } from "../../../infra/repositories/MongoPreviewSnapshotRepository";
import { MongoPlatformConfigRepository } from "../../../infra/repositories/MongoPlatformConfigRepository";
import { MongoProjectAssetRepository } from "../../../infra/repositories/MongoProjectAssetRepository";
import { localFileStorage } from "../../../infra/storage/LocalFileStorage";
import { getFileStorage } from "../../../infra/storage/StorageFactory";
import { createSeoImageFiles } from "../../../infra/storage/seoImageFiles";
import { composePublishProject } from "../../../composition/composeVibeEntryStages";
import { ProjectSeoService } from "../../../application/seo/ProjectSeoService";
import type { RequestWithContext } from "../types";

/**
 * The SEO of a project's published site (docs/specs/SEO_PUBLISHED_SITES.md), for the Hub's SEO tab:
 *
 * - GET  /v1/projects/:projectId/seo           every tag the live site carries, the overrides, sync state
 * - PUT  /v1/projects/:projectId/seo           the owner's overrides ({ title?, description?, imageAssetId?, indexable? }); re-renders the live head
 * - POST /v1/projects/:projectId/seo/rerender  "update published metadata": the live head re-rendered
 *
 * Auth and the project sandbox on each route (never `router.use`, which would run for every /v1 request).
 */
export function createProjectSeoRoutes(): Router {
    const router = Router();
    const projects = new MongoProjectRepository();
    const sandboxMiddleware = createSandboxMiddleware(projects);
    const assets = new MongoProjectAssetRepository();
    const service = new ProjectSeoService({
        projects,
        deployments: new MongoSiteDeploymentRepository(),
        snapshots: new MongoPreviewSnapshotRepository(),
        platformConfig: new MongoPlatformConfigRepository(),
        images: { assets, files: createSeoImageFiles(getFileStorage()) },
        publish: composePublishProject(),
        async readLiveIndex(publishId) {
            const filePath = localFileStorage.resolvePublishFile(publishId, "index.html");
            if (!filePath) return null;
            try {
                return await fs.promises.readFile(filePath, "utf-8");
            } catch {
                return null;
            }
        },
    });

    router.get("/projects/:projectId/seo", authMiddleware, sandboxMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            res.json(await service.view(req.sandbox!.projectId, req.auth!.userId));
        } catch (error) {
            next(error);
        }
    });

    router.put("/projects/:projectId/seo", authMiddleware, sandboxMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            const parsed = updateProjectSeoSchema.safeParse(req.body ?? {});
            if (!parsed.success) {
                res.status(400).json({ error: "Invalid SEO settings", code: "VALIDATION_ERROR", issues: parsed.error.issues.map((issue) => issue.path.join(".")) });
                return;
            }
            res.json(await service.update(req.sandbox!.projectId, req.auth!.userId, parsed.data));
        } catch (error) {
            next(error);
        }
    });

    router.post("/projects/:projectId/seo/rerender", authMiddleware, sandboxMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            res.json(await service.rerender(req.sandbox!.projectId, req.auth!.userId));
        } catch (error) {
            next(error);
        }
    });

    return router;
}
