import { Router } from "express";
import rateLimit from "express-rate-limit";
import { projectNotificationSettingsSchema, updateProjectFormSettingsSchema } from "@andy-code-cat/contracts";
import { GetProjectFormSettings, SetProjectFormSettings, toProjectFormSettingsDto } from "../../../application/forms/ProjectFormSettings";
import { MongoProjectRepository } from "../../../infra/repositories/MongoProjectRepository";
import { resolveProjectNotificationSettings } from "../../../application/projectData/ProjectDataNotifier";
import { authMiddleware } from "../middlewares/authMiddleware";
import { createSandboxMiddleware } from "../middlewares/sandboxMiddleware";
import type { RequestWithContext } from "../types";

/** Owner API for project form settings (mailto | capture). The public capture submit path lives with the publish routes (publishedFormSubmitRoutes.ts). */
export function createFormServiceRoutes(): Router {
    const router = Router();
    const projectRepository = new MongoProjectRepository();
    const sandboxMiddleware = createSandboxMiddleware(projectRepository);
    const getSettings = new GetProjectFormSettings(projectRepository);
    const setSettings = new SetProjectFormSettings(projectRepository);
    const formServiceLimiter = rateLimit({
        windowMs: 60 * 1000,
        limit: 60,
        standardHeaders: true,
        legacyHeaders: false,
    });

    router.get("/projects/:projectId/services/forms", formServiceLimiter, authMiddleware, sandboxMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            const settings = await getSettings.execute(req.sandbox!.projectId, req.auth!.userId);
            res.json({ settings: toProjectFormSettingsDto(settings) ?? null });
        } catch (error) {
            next(error);
        }
    });

    router.put("/projects/:projectId/services/forms", formServiceLimiter, authMiddleware, sandboxMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            const settings = updateProjectFormSettingsSchema.parse(req.body);
            const project = await setSettings.execute(req.sandbox!.projectId, req.auth!.userId, settings);
            res.json({ settings: toProjectFormSettingsDto(project.serviceConfig?.forms) });
        } catch (error) {
            next(error);
        }
    });

    // Where the owner hears about new data of the project (PROJECT_HUB_SPEC.md §5).
    router.get("/projects/:projectId/services/notifications", formServiceLimiter, authMiddleware, sandboxMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            const project = await projectRepository.findByIdForUser(req.sandbox!.projectId, req.auth!.userId);
            if (!project) {
                res.status(404).json({ error: "Project not found" });
                return;
            }
            res.json({ settings: resolveProjectNotificationSettings(project.serviceConfig?.notifications) });
        } catch (error) {
            next(error);
        }
    });

    router.put("/projects/:projectId/services/notifications", formServiceLimiter, authMiddleware, sandboxMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            const settings = projectNotificationSettingsSchema.parse(req.body);
            const project = await projectRepository.updateNotificationSettings(req.sandbox!.projectId, req.auth!.userId, settings);
            if (!project) {
                res.status(404).json({ error: "Project not found" });
                return;
            }
            res.json({ settings: resolveProjectNotificationSettings(project.serviceConfig?.notifications) });
        } catch (error) {
            next(error);
        }
    });

    return router;
}
