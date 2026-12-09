import { Router, type NextFunction, type Response } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import {
    clearProjectDataSchema,
    exportProjectDataQuerySchema,
    formSubjectDeleteSchema,
    formSubjectQuerySchema,
    listProjectDataExportsQuerySchema,
    siteVisitsQuerySchema,
    listProjectDataRecordsQuerySchema,
} from "@andy-code-cat/contracts";
import { ManageProjectData } from "../../../application/projectData/ManageProjectData";
import { ProjectDataExportRegister } from "../../../application/projectData/exportRegister";
import { FormSubjectRequests } from "../../../application/forms/FormSubjectRequests";
import { SiteVisitReport } from "../../../application/analytics/SiteVisitReport";
import { SiteEventReport } from "../../../application/analytics/SiteEventReport";
import { MongoSiteEventRepository } from "../../../infra/repositories/MongoSiteEventRepository";
import { MongoSiteVisitRepository } from "../../../infra/repositories/MongoSiteVisitRepository";
import { MongoProjectDataExportLogRepository } from "../../../infra/repositories/MongoProjectDataExportLogRepository";
import { MongoFormSubmissionRepository } from "../../../infra/repositories/MongoFormSubmissionRepository";
import type { ProjectDataRegistry } from "../../../application/projectData/ProjectDataRegistry";
import { composeProjectDataRegistry } from "../../../composition/composeProjectData";
import type { ProjectDataScope } from "../../../domain/projectData/ProjectDataCapability";
import { MongoProjectRepository } from "../../../infra/repositories/MongoProjectRepository";
import { MongoKioskRepository } from "../../../infra/repositories/MongoKioskRepository";
import { MongoKioskActivitySource } from "../../../infra/repositories/MongoKioskActivitySource";
import { KioskActivityReport } from "../../../application/kiosk/KioskActivityReport";
import { authMiddleware } from "../middlewares/authMiddleware";
import { createKioskAwareSandboxMiddleware, createSandboxMiddleware } from "../middlewares/sandboxMiddleware";
import type { RequestWithContext } from "../types";

const recordIdSchema = z.string().min(1).max(128);

/**
 * The owner's data panel (docs/specs/PROJECT_DATA_PANEL.md): every record a platform capability
 * stored for the project — list, delete one, clear, export. Every route runs behind the double
 * sandbox: the JWT subject must own the project named by x-project-id, and the path must name the
 * same project. The scope is built from those two only; the request never supplies an owner.
 */
export function createProjectDataRoutes(registry: ProjectDataRegistry = composeProjectDataRegistry()): Router {
    const router = Router();
    const register = new ProjectDataExportRegister(new MongoProjectDataExportLogRepository());
    const manageProjectData = new ManageProjectData(registry, register);
    const formSubjects = new FormSubjectRequests({ submissions: new MongoFormSubmissionRepository(), register });
    const siteVisitReport = new SiteVisitReport({ repository: new MongoSiteVisitRepository() });
    const siteEventReport = new SiteEventReport({ repository: new MongoSiteEventRepository() });
    const projectRepository = new MongoProjectRepository();
    const sandboxMiddleware = createSandboxMiddleware(projectRepository);
    const kioskAwareSandbox = createKioskAwareSandboxMiddleware(projectRepository);
    const kioskActivity = new KioskActivityReport({
        kiosks: new MongoKioskRepository(),
        projects: projectRepository,
        events: siteEventReport,
        source: new MongoKioskActivitySource(),
    });
    const readLimiter = rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: true, legacyHeaders: false });
    const writeLimiter = rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: true, legacyHeaders: false });
    const exportLimiter = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: true, legacyHeaders: false });

    function samePathProject(req: RequestWithContext, res: Response, next: NextFunction) {
        if (req.params.projectId !== req.sandbox?.projectId) {
            res.status(403).json({ error: "Project not accessible for current user" });
            return;
        }
        next();
    }

    function scopeOf(req: RequestWithContext): ProjectDataScope {
        return { ownerUserId: req.auth!.userId, projectId: req.sandbox!.projectId };
    }

    const guarded = [authMiddleware, sandboxMiddleware, samePathProject] as const;
    // Analytics of a kiosk too (KIOSK_MODE.md §12.4): its page's visits and plays are counted on
    // the kiosk's project id by the same anonymous counters (kioskRoutes.ts, the guest beacon).
    const kioskGuarded = [authMiddleware, kioskAwareSandbox, samePathProject] as const;

    // ── A1 anonymous visit statistics of the project's published site (daily aggregates only).
    router.get("/projects/:projectId/analytics/visits", readLimiter, ...kioskGuarded,
        async (req: RequestWithContext, res, next) => {
            try {
                const query = siteVisitsQuerySchema.parse(req.query);
                res.json(await siteVisitReport.execute(scopeOf(req), query));
            } catch (error) {
                next(error);
            }
        });

    // ── A1b/A2 runtime statistics of the published site: pages, forms, refusals, errors.
    // ── A kiosk's activity (KIOSK_MODE.md §11): plays per item, guests' creations, scores.
    router.get("/projects/:projectId/analytics/kiosk", readLimiter, ...kioskGuarded,
        async (req: RequestWithContext, res, next) => {
            try {
                const query = siteVisitsQuerySchema.parse(req.query);
                const activity = req.sandbox!.kind === "kiosk"
                    ? await kioskActivity.execute(req.auth!.userId, req.sandbox!.projectId, query)
                    : null;
                if (!activity) {
                    res.status(404).json({ error: "Not a kiosk", code: "KIOSK_NOT_FOUND" });
                    return;
                }
                res.json(activity);
            } catch (error) {
                next(error);
            }
        });

    router.get("/projects/:projectId/analytics/events", readLimiter, ...kioskGuarded,
        async (req: RequestWithContext, res, next) => {
            try {
                const query = siteVisitsQuerySchema.parse(req.query);
                res.json(await siteEventReport.execute(scopeOf(req), query));
            } catch (error) {
                next(error);
            }
        });

    // ── Export register: who downloaded which view of the project's data (never the content).
    router.get("/projects/:projectId/data-exports", readLimiter, ...guarded,
        async (req: RequestWithContext, res, next) => {
            try {
                const query = listProjectDataExportsQuerySchema.parse(req.query);
                res.json(await register.listForProject(scopeOf(req), query));
            } catch (error) {
                next(error);
            }
        });

    // ── Data-subject requests on form submissions (GDPR arts. 15–17). POST only: the address
    // travels in the body, never in a URL or an access log.
    router.post("/projects/:projectId/data-subject/forms/find", exportLimiter, ...guarded,
        async (req: RequestWithContext, res, next) => {
            try {
                const { email } = formSubjectQuerySchema.parse(req.body ?? {});
                res.setHeader("Cache-Control", "no-store");
                res.json(await formSubjects.find(scopeOf(req), email));
            } catch (error) {
                next(error);
            }
        });

    router.post("/projects/:projectId/data-subject/forms/export", exportLimiter, ...guarded,
        async (req: RequestWithContext, res, next) => {
            try {
                const { email } = formSubjectQuerySchema.parse(req.body ?? {});
                const file = await formSubjects.exportFile(scopeOf(req), email);
                res.setHeader("Content-Type", "application/json; charset=utf-8");
                res.setHeader("Content-Disposition", `attachment; filename="${file.filename}"`);
                res.setHeader("Cache-Control", "no-store");
                res.setHeader("X-Content-Type-Options", "nosniff");
                res.setHeader("X-Export-Records", String(file.rows));
                res.status(200).send(file.body);
            } catch (error) {
                next(error);
            }
        });

    router.post("/projects/:projectId/data-subject/forms/erase", writeLimiter, ...guarded,
        async (req: RequestWithContext, res, next) => {
            try {
                const input = formSubjectDeleteSchema.parse(req.body ?? {});
                res.json(await formSubjects.erase(scopeOf(req), input.email, input.confirm));
            } catch (error) {
                next(error);
            }
        });

    router.get("/projects/:projectId/data", readLimiter, ...guarded,
        async (req: RequestWithContext, res, next) => {
            try {
                res.json(await manageProjectData.summary(scopeOf(req)));
            } catch (error) {
                next(error);
            }
        });

    router.get("/projects/:projectId/data/:capabilityId/records", readLimiter, ...guarded,
        async (req: RequestWithContext, res, next) => {
            try {
                const query = listProjectDataRecordsQuerySchema.parse(req.query);
                res.json(await manageProjectData.list(scopeOf(req), String(req.params.capabilityId), query));
            } catch (error) {
                next(error);
            }
        });

    router.delete("/projects/:projectId/data/:capabilityId/records/:recordId", writeLimiter, ...guarded,
        async (req: RequestWithContext, res, next) => {
            try {
                const recordId = recordIdSchema.parse(String(req.params.recordId));
                const removed = await manageProjectData.deleteRecord(scopeOf(req), String(req.params.capabilityId), recordId);
                if (!removed) {
                    res.status(404).json({ error: "Record not found", code: "PROJECT_DATA_RECORD_NOT_FOUND" });
                    return;
                }
                res.status(204).end();
            } catch (error) {
                next(error);
            }
        });

    router.post("/projects/:projectId/data/:capabilityId/clear", writeLimiter, ...guarded,
        async (req: RequestWithContext, res, next) => {
            try {
                const input = clearProjectDataSchema.parse(req.body ?? {});
                res.json(await manageProjectData.clear(scopeOf(req), String(req.params.capabilityId), input));
            } catch (error) {
                next(error);
            }
        });

    router.get("/projects/:projectId/data/:capabilityId/export", exportLimiter, ...guarded,
        async (req: RequestWithContext, res, next) => {
            try {
                const query = exportProjectDataQuerySchema.parse(req.query);
                const file = await manageProjectData.exportFile(scopeOf(req), String(req.params.capabilityId), query);
                res.setHeader("Content-Type", file.contentType);
                // The filename is built server-side from [A-Za-z0-9._-] only, so it needs no escaping.
                res.setHeader("Content-Disposition", `attachment; filename="${file.filename}"`);
                res.setHeader("Cache-Control", "no-store");
                res.setHeader("X-Content-Type-Options", "nosniff");
                res.setHeader("X-Export-Records", String(file.exported));
                res.setHeader("X-Export-Total", String(file.total));
                res.status(200).send(file.body);
            } catch (error) {
                next(error);
            }
        });

    return router;
}
