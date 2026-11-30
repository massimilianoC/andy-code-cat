import { Router, type NextFunction, type Response } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import {
    createRecordCollectionsSchema,
    deleteRecordCollectionQuerySchema,
    listProjectRecordsQuerySchema,
    recordCollectionIdSchema,
    updateRecordCollectionSchema,
    writeProjectRecordSchema,
} from "@andy-code-cat/contracts";
import type { ManageProjectRecords } from "../../../application/projectRecords/ManageProjectRecords";
import { projectRecordsError } from "../../../application/projectRecords/ManageProjectRecords";
import { composeManageProjectRecords } from "../../../composition/composeProjectRecords";
import type { ProjectRecordsScope } from "../../../domain/entities/ProjectRecord";
import { MongoProjectRepository } from "../../../infra/repositories/MongoProjectRepository";
import { authMiddleware } from "../middlewares/authMiddleware";
import { createSandboxMiddleware } from "../middlewares/sandboxMiddleware";
import type { RequestWithContext } from "../types";

const recordIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

/**
 * The owner's records editor (PROJECT_DATA_STORE.md phase D3a): collections and their records.
 * Owner only — there is no public read in this phase. Double sandbox as for the data panel: the JWT
 * subject must own the project named by x-project-id, and the path must name the same project.
 */
export function createProjectRecordsRoutes(manage: ManageProjectRecords = composeManageProjectRecords()): Router {
    const router = Router();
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

    function scopeOf(req: RequestWithContext): ProjectRecordsScope {
        return { ownerUserId: req.auth!.userId, projectId: req.sandbox!.projectId };
    }

    function parse<T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>, value: unknown, what: string): T {
        const parsed = schema.safeParse(value);
        if (!parsed.success) throw projectRecordsError("PROJECT_RECORDS_INVALID", `Invalid ${what}.`, parsed.error.flatten());
        return parsed.data;
    }

    const collectionOf = (req: RequestWithContext) => parse(recordCollectionIdSchema, req.params.collectionId, "collection id");
    const recordOf = (req: RequestWithContext) => parse(recordIdSchema, req.params.recordId, "record id");

    const guarded = [authMiddleware, sandboxMiddleware, samePathProject] as const;
    const base = "/projects/:projectId/records";
    const collection = `${base}/collections/:collectionId`;

    router.get(base, readLimiter, ...guarded, async (req: RequestWithContext, res, next) => {
        try {
            res.json(await manage.overview(scopeOf(req)));
        } catch (error) {
            next(error);
        }
    });

    router.post(`${base}/collections`, writeLimiter, ...guarded, async (req: RequestWithContext, res, next) => {
        try {
            const input = parse(createRecordCollectionsSchema, req.body ?? {}, "collection");
            res.status(201).json({ collections: await manage.createCollections(scopeOf(req), input) });
        } catch (error) {
            next(error);
        }
    });

    router.put(collection, writeLimiter, ...guarded, async (req: RequestWithContext, res, next) => {
        try {
            const collectionId = collectionOf(req);
            const input = parse(updateRecordCollectionSchema, req.body ?? {}, "collection");
            res.json(await manage.updateCollection(scopeOf(req), collectionId, input.definition));
        } catch (error) {
            next(error);
        }
    });

    router.delete(collection, writeLimiter, ...guarded, async (req: RequestWithContext, res, next) => {
        try {
            const collectionId = collectionOf(req);
            const query = parse(deleteRecordCollectionQuerySchema, req.query, "confirmation");
            res.json(await manage.deleteCollection(scopeOf(req), collectionId, query.confirm));
        } catch (error) {
            next(error);
        }
    });

    router.get(`${collection}/records`, readLimiter, ...guarded, async (req: RequestWithContext, res, next) => {
        try {
            const collectionId = collectionOf(req);
            const query = parse(listProjectRecordsQuerySchema, req.query, "query");
            res.json(await manage.listRecords(scopeOf(req), collectionId, query));
        } catch (error) {
            next(error);
        }
    });

    router.post(`${collection}/records`, writeLimiter, ...guarded, async (req: RequestWithContext, res, next) => {
        try {
            const collectionId = collectionOf(req);
            const input = parse(writeProjectRecordSchema, req.body ?? {}, "record");
            res.status(201).json(await manage.createRecord(scopeOf(req), collectionId, input, req.auth!.userId));
        } catch (error) {
            next(error);
        }
    });

    router.get(`${collection}/records/:recordId`, readLimiter, ...guarded, async (req: RequestWithContext, res, next) => {
        try {
            res.json(await manage.getRecord(scopeOf(req), collectionOf(req), recordOf(req)));
        } catch (error) {
            next(error);
        }
    });

    router.put(`${collection}/records/:recordId`, writeLimiter, ...guarded, async (req: RequestWithContext, res, next) => {
        try {
            const collectionId = collectionOf(req);
            const recordId = recordOf(req);
            const input = parse(writeProjectRecordSchema, req.body ?? {}, "record");
            res.json(await manage.updateRecord(scopeOf(req), collectionId, recordId, input));
        } catch (error) {
            next(error);
        }
    });

    router.delete(`${collection}/records/:recordId`, writeLimiter, ...guarded, async (req: RequestWithContext, res, next) => {
        try {
            await manage.deleteRecord(scopeOf(req), collectionOf(req), recordOf(req));
            res.status(204).end();
        } catch (error) {
            next(error);
        }
    });

    return router;
}
