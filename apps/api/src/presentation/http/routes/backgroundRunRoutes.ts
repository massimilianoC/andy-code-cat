/**
 * Background runs — HTTP surface (docs/specs/BACKGROUND_RUNS.md §3.5, §4).
 *
 *   POST /v1/background-runs             start: creates the run's project and queues the run
 *   GET  /v1/background-runs             the caller's recent runs, newest first
 *   GET  /v1/background-runs/:id         one run of the caller
 *   POST /v1/background-runs/:id/cancel  the caller stops one of their runs
 *
 * An id is not a credential: every read and write is scoped by the user of the token, so a run
 * of someone else answers 404 exactly like a run that does not exist. The worker, not this
 * process, executes the run.
 */
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import {
    createBackgroundRunSchema,
    createWorkspaceTurnRunSchema,
    type BackgroundRunDto,
    type BackgroundRunEstimateDto,
} from "@andy-code-cat/contracts";
import { MongoConversationRepository } from "../../../infra/repositories/MongoConversationRepository";
import { createSandboxMiddleware } from "../middlewares/sandboxMiddleware";
import { createWorkSessionMiddleware } from "../middlewares/workSessionMiddleware";
import { MongoWorkSessionRepository } from "../../../infra/repositories/MongoWorkSessionRepository";
import { backgroundRunLimitsReader } from "../../../application/background/backgroundRunLimits";
import { conversationOf } from "../../../application/background/backgroundRunNotifications";
import { MongoPlatformConfigRepository } from "../../../infra/repositories/MongoPlatformConfigRepository";
import { EstimateBackgroundRunDuration } from "../../../application/background/EstimateBackgroundRunDuration";
import { ManageProject } from "../../../application/use-cases/ManageProject";
import { pendingPublishHold, type BackgroundRun } from "../../../domain/entities/BackgroundRun";
import { MongoBackgroundRunDurationStats } from "../../../infra/repositories/MongoBackgroundRunDurationStats";
import { MongoBackgroundRunRepository } from "../../../infra/repositories/MongoBackgroundRunRepository";
import { MongoProjectMoodboardRepository } from "../../../infra/repositories/MongoProjectMoodboardRepository";
import { MongoProjectPresetRepository } from "../../../infra/repositories/MongoProjectPresetRepository";
import { MongoProjectRepository } from "../../../infra/repositories/MongoProjectRepository";
import { MongoProjectAssetRepository } from "../../../infra/repositories/MongoProjectAssetRepository";
import { authMiddleware } from "../middlewares/authMiddleware";
import { MongoWorkerHeartbeat } from "../../../infra/repositories/MongoWorkerHeartbeat";
import { assertProviderReady, isWorkerOnline, workerOfflineError } from "../../../application/background/backgroundReadiness";
import { composeGetLlmCatalog } from "../../../composition/composeGenerationEngine";
import { resolvePlatformDefault } from "../../../application/llm/catalogModels";
import type { RequestWithContext } from "../types";

/** Same rule as the home: the project is named after the start of the prompt until the brief renames it. */
const PROJECT_NAME_FROM_PROMPT_CHARS = 64;

const listQuerySchema = z.object({
    limit: z.coerce.number().int().min(1).max(50).optional(),
}).strict();

export function toBackgroundRunDto(run: BackgroundRun, estimate: BackgroundRunEstimateDto, projectName?: string): BackgroundRunDto {
    const publish = run.outputs.publish;
    return {
        id: run.id,
        kind: run.kind ?? "vibe",
        projectId: run.projectId,
        projectName,
        status: run.status,
        prompt: run.input.prompt,
        conversationId: conversationOf(run),
        estimate,
        progress: run.progress
            ? {
                generatedChars: run.progress.generatedChars,
                ...(run.progress.previewText !== undefined ? { previewText: run.progress.previewText } : {}),
                updatedAt: run.progress.updatedAt.toISOString(),
            }
            : undefined,
        createdAt: run.createdAt.toISOString(),
        updatedAt: run.updatedAt.toISOString(),
        startedAt: run.startedAt?.toISOString(),
        finishedAt: run.finishedAt?.toISOString(),
        costEur: run.costEur,
        cancelRequested: run.cancelRequested,
        transitions: run.transitions.map((transition) => ({
            status: transition.status,
            phase: transition.phase,
            at: transition.at.toISOString(),
            ...(transition.detail ? { detail: transition.detail } : {}),
        })),
        site: publish
            ? { publishId: publish.publishId, publicUrl: publish.publicUrl, proposedSlug: publish.proposedSlug }
            : undefined,
        ...(pendingPublishHold(run.outputs) ? { publishHeld: pendingPublishHold(run.outputs) } : {}),
        ...(run.outputs.webReferences?.references.length ? { webReferences: run.outputs.webReferences.references } : {}),
        error: run.error,
    };
}

export function createBackgroundRunRoutes(): Router {
    const router = Router();
    const runs = new MongoBackgroundRunRepository();
    const projects = new MongoProjectRepository();
    const assets = new MongoProjectAssetRepository();
    const manageProject = new ManageProject(projects, new MongoProjectPresetRepository(), new MongoProjectMoodboardRepository(), new MongoPlatformConfigRepository());
    const estimate = new EstimateBackgroundRunDuration(new MongoBackgroundRunDurationStats());
    const limits = backgroundRunLimitsReader(new MongoPlatformConfigRepository());
    const heartbeat = new MongoWorkerHeartbeat();
    const getLlmCatalog = composeGetLlmCatalog();
    // Read at most every few seconds: the runs list is polled.
    let workerSeen: { at: number; online: boolean } | null = null;
    async function workerOnline(): Promise<boolean> {
        const now = Date.now();
        if (workerSeen && now - workerSeen.at < 5_000) return workerSeen.online;
        const online = isWorkerOnline(await heartbeat.lastSeen().catch(() => null), new Date(now));
        workerSeen = { at: now, online };
        return online;
    }
    /** Refuse with the reason now, rather than queue a run that cannot start (owner, 2026-12-04). */
    async function assertCanStart(requested: { provider?: string; model?: string }): Promise<void> {
        // Read fresh here (the 5 s cache is for the polled list).
        const online = isWorkerOnline(await heartbeat.lastSeen().catch(() => null), new Date());
        workerSeen = { at: Date.now(), online };
        if (!online) throw workerOfflineError();
        await assertProviderReady(getLlmCatalog, requested);
    }

    const readLimiter = rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: true, legacyHeaders: false });
    const writeLimiter = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: true, legacyHeaders: false });

    async function present(run: BackgroundRun): Promise<BackgroundRunDto> {
        const project = await projects.findByIdForUser(run.projectId, run.userId).catch(() => null);
        const dto = toBackgroundRunDto(run, await estimate.execute(), project?.name);
        return run.status === "queued" && !(await workerOnline()) ? { ...dto, waitingForWorker: true } : dto;
    }

    router.post("/background-runs", writeLimiter, authMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            const parsed = createBackgroundRunSchema.parse(req.body);
            const userId = req.auth!.userId;
            // "Automatico" (no model named): the run is pinned now to the platform default the
            // pickers show, and every step — classification, brief, generation — runs on it. Left
            // empty, the early steps answered on their own task settings, another model than the
            // one the box named (owner, 2026-12-04: one selected model for the whole pipeline).
            const input = parsed.provider || parsed.model ? parsed : await (async () => {
                const catalog = await getLlmCatalog.execute();
                const fallback = resolvePlatformDefault(catalog.providers, catalog.activeProvider);
                return fallback ? { ...parsed, provider: fallback.provider, model: fallback.model } : parsed;
            })();
            await assertCanStart({ provider: input.provider, model: input.model });

            const { maxPerUser } = await limits();
            const active = await runs.countActiveForUser(userId);
            if (active >= maxPerUser) {
                res.status(429).json({
                    error: `At most ${maxPerUser} background runs at once`,
                    code: "BACKGROUND_RUN_LIMIT_REACHED",
                    userMessage: `Hai già ${active} generazioni in background in corso: attendi che una finisca.`,
                    details: { active, max: maxPerUser },
                });
                return;
            }

            // The run's own project: created here by the authenticated owner, or — with attachments —
            // the one the home created and uploaded them to, checked here. Either way authority is
            // established once, now, and the worker acts only inside it (§4).
            let project;
            if (input.projectId) {
                project = await projects.findByIdForUser(input.projectId, userId);
                if (!project) {
                    res.status(404).json({ error: "Project not found", code: "PROJECT_NOT_FOUND" });
                    return;
                }
                for (const assetId of input.attachmentAssetIds ?? []) {
                    if (!(await assets.findById(assetId, project.id, userId))) {
                        res.status(400).json({ error: "Attachment not found in the project", code: "ATTACHMENT_NOT_FOUND", details: { assetId } });
                        return;
                    }
                }
            } else {
                project = await manageProject.create({
                    userId,
                    name: input.prompt.slice(0, PROJECT_NAME_FROM_PROMPT_CHARS).trim(),
                    ...(input.presetId ? { presetId: input.presetId } : {}),
                    ...(input.parentProjectId ? { parentProjectId: input.parentProjectId } : {}),
                });
            }
            // A guide on a project the caller brought (the Sorprendimi draft): set unless already.
            if (input.parentProjectId && input.projectId && project.parentProjectId !== input.parentProjectId) {
                project = await manageProject.setParent({ projectId: project.id, userId, parentProjectId: input.parentProjectId });
            }
            // A pinned preset on a project the caller brought (validated there: unknown → 400).
            if (input.presetId && input.projectId) {
                project = await manageProject.update({ projectId: project.id, userId, presetId: input.presetId });
            }
            const run = await runs.create({
                userId,
                projectId: project.id,
                kind: "vibe",
                // Absent fields stay absent (the driver would store an undefined as null).
                input: Object.fromEntries(Object.entries({
                    prompt: input.prompt,
                    uiLanguage: input.uiLanguage,
                    provider: input.provider,
                    model: input.model,
                    generationMode: input.generationMode,
                    attachmentAssetIds: input.attachmentAssetIds?.length ? input.attachmentAssetIds : undefined,
                    presetId: input.presetId,
                }).filter(([, value]) => value !== undefined)) as typeof input,
            });
            res.status(201).json({ run: await present(run) });
        } catch (error) {
            next(error);
        }
    });

    // ── Workspace turns (BACKGROUND_RUNS.md §8) ─────────────────────────────────────────────
    const conversations = new MongoConversationRepository();
    const sandbox = createSandboxMiddleware(projects);
    const turnQuerySchema = z.object({ conversationId: z.string().min(1).max(120) }).strict();
    const samePathProject = (req: RequestWithContext, res: import("express").Response, nextFn: import("express").NextFunction) => {
        if (req.params.projectId !== req.sandbox?.projectId) {
            res.status(403).json({ error: "Project not accessible for current user" });
            return;
        }
        nextFn();
    };

    /** Start: the workspace's generation request, carried by the worker. One turn at a time per conversation. */
    const workSession = createWorkSessionMiddleware(new MongoWorkSessionRepository());
    router.post("/projects/:projectId/background-runs/turn", writeLimiter, authMiddleware, sandbox, samePathProject, workSession,
        async (req: RequestWithContext, res, next) => {
            try {
                const input = createWorkspaceTurnRunSchema.parse(req.body);
                const userId = req.auth!.userId;
                await assertCanStart({ provider: input.request.provider, model: input.request.model });
                const projectId = req.sandbox!.projectId;
                const conversation = await conversations.findById(input.request.conversationId, projectId);
                if (!conversation) {
                    res.status(404).json({ error: "Conversation not found", code: "CONVERSATION_NOT_FOUND" });
                    return;
                }
                const answered = conversation.messages.find((message) => message.id === input.userMessageId);
                if (!answered || answered.role !== "user") {
                    res.status(400).json({ error: "The turn must answer a user message of the conversation", code: "BACKGROUND_RUN_MESSAGE_MISSING" });
                    return;
                }
                const inFlight = await runs.findActiveTurn(userId, projectId, conversation.id);
                if (inFlight) {
                    res.status(409).json({
                        error: "A turn is already being generated in this conversation",
                        code: "BACKGROUND_RUN_TURN_IN_FLIGHT",
                        userMessage: "C'è già una risposta in preparazione in questa conversazione: attendi che finisca.",
                        details: { runId: inFlight.id },
                    });
                    return;
                }
                const run = await runs.create({
                    userId,
                    projectId,
                    kind: "turn",
                    input: {
                        prompt: input.request.message,
                        ...(input.request.uiLanguage ? { uiLanguage: input.request.uiLanguage } : {}),
                        ...(req.workSession?.id ? { workSessionId: req.workSession.id } : {}),
                        turn: input,
                    },
                });
                res.status(201).json({ run: await present(run) });
            } catch (error) {
                next(error);
            }
        });

    /** The turn in flight on one conversation, so a workspace opened later re-attaches to it. */
    router.get("/projects/:projectId/background-runs/turn", readLimiter, authMiddleware, sandbox, samePathProject,
        async (req: RequestWithContext, res, next) => {
            try {
                const { conversationId } = turnQuerySchema.parse(req.query);
                const run = await runs.findActiveTurn(req.auth!.userId, req.sandbox!.projectId, conversationId);
                res.json({ run: run ? await present(run) : null });
            } catch (error) {
                next(error);
            }
        });

    /** The result of a finished turn, exactly as the stream used to end with it (kept 24 h). */
    router.get("/background-runs/:id/result", readLimiter, authMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            const result = await runs.findTurnResult(String(req.params.id), req.auth!.userId);
            if (!result) {
                res.status(404).json({ error: "No result for this run", code: "BACKGROUND_RUN_RESULT_NOT_FOUND" });
                return;
            }
            res.json({ result });
        } catch (error) {
            next(error);
        }
    });

    router.get("/background-runs", readLimiter, authMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            const { limit } = listQuerySchema.parse(req.query);
            const [list, active, { maxPerUser }] = await Promise.all([
                runs.listForUser(req.auth!.userId, limit ?? 20),
                runs.countActiveForUser(req.auth!.userId),
                limits(),
            ]);
            // The home disables "Crea con AI" in auto-mode while the user is at the limit.
            res.json({ runs: await Promise.all(list.map(present)), limits: { maxPerUser, active } });
        } catch (error) {
            next(error);
        }
    });

    router.get("/background-runs/:id", readLimiter, authMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            const run = await runs.findByIdForUser(String(req.params.id), req.auth!.userId);
            if (!run) {
                res.status(404).json({ error: "Background run not found", code: "BACKGROUND_RUN_NOT_FOUND" });
                return;
            }
            res.json({ run: await present(run) });
        } catch (error) {
            next(error);
        }
    });

    router.post("/background-runs/:id/cancel", writeLimiter, authMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            const run = await runs.requestCancel(String(req.params.id), req.auth!.userId, new Date());
            if (!run) {
                res.status(404).json({ error: "Background run not found", code: "BACKGROUND_RUN_NOT_FOUND" });
                return;
            }
            res.json({ run: await present(run) });
        } catch (error) {
            next(error);
        }
    });

    return router;
}
