import { MongoPromptExecutionLogRepository } from "../../../infra/repositories/MongoPromptExecutionLogRepository";
import { MongoConversationRepository } from "../../../infra/repositories/MongoConversationRepository";
import { MongoWorkSessionRepository } from "../../../infra/repositories/MongoWorkSessionRepository";
import { MongoPipelineRunRepository } from "../../../infra/repositories/MongoPipelineRunRepository";
import { Router } from "express";
import { randomUUID } from "crypto";
import { z } from "zod";
import { authMiddleware } from "../middlewares/authMiddleware";
import { createKioskAwareSandboxMiddleware, createSandboxMiddleware } from "../middlewares/sandboxMiddleware";
import { MongoProjectRepository } from "../../../infra/repositories/MongoProjectRepository";
import { MongoProjectMoodboardRepository } from "../../../infra/repositories/MongoProjectMoodboardRepository";
import { MongoLlmPromptConfigRepository } from "../../../infra/repositories/MongoLlmPromptConfigRepository";
import { MongoSessionRepository } from "../../../infra/repositories/MongoSessionRepository";
import { MongoProjectPresetRepository } from "../../../infra/repositories/MongoProjectPresetRepository";
import { MongoSiteDeploymentRepository } from "../../../infra/repositories/MongoSiteDeploymentRepository";
import { MongoPlatformConfigRepository } from "../../../infra/repositories/MongoPlatformConfigRepository";
import { resolveBetaSiteUrl, resolvePublicSitesConfig, resolvePublicSiteUrl } from "../../../application/publish/publicSiteAddress";
import { MongoPreviewSnapshotRepository } from "../../../infra/repositories/MongoPreviewSnapshotRepository";
import { MongoCostTransactionRepository } from "../../../infra/repositories/MongoCostTransactionRepository";
import { MongoMediaResolutionTraceRepository } from "../../../infra/repositories/MongoMediaResolutionTraceRepository";
import { MongoVibeIntakeRepository } from "../../../infra/repositories/MongoVibeIntakeRepository";
import { MongoPublishHistoryRepository } from "../../../infra/repositories/MongoPublishHistoryRepository";
import { MongoWysiwygEditSessionRepository } from "../../../infra/repositories/MongoWysiwygEditSessionRepository";
import { MongoZeroEffortFormProposalRepository } from "../../../infra/repositories/MongoZeroEffortFormProposalRepository";
import { MongoDidacticArtifactKnowledgeRepository } from "../../../infra/repositories/MongoDidacticArtifactKnowledgeRepository";
import { MongoProjectAssetRepository } from "../../../infra/repositories/MongoProjectAssetRepository";
import { ManageProject } from "../../../application/use-cases/ManageProject";
import { composeDeleteProject } from "../../../composition/composeDeletion";
import { DuplicateProject } from "../../../application/use-cases/DuplicateProject";
import { GetProjectMoodboard } from "../../../application/use-cases/GetProjectMoodboard";
import { UpdateProjectMoodboard } from "../../../application/use-cases/UpdateProjectMoodboard";
import { GetArtifactProfile } from "../../../application/use-cases/GetArtifactProfile";
import { describeProjectArtifactStatus } from "../../../application/artifacts/scanner/artifactStatus";
import { hashPassword } from "../../../infra/security/password";
import { signRefreshToken, verifyRefreshToken } from "../../../infra/security/jwt";
import type { RequestWithContext } from "../types";
import { countProjectDataByOwner } from "../../../application/projectData/countProjectDataByOwner";
import { SetProjectCover } from "../../../application/projects/SetProjectCover";
import { projectAccessibilityView } from "../../../application/accessibility/accessibilitySettings";
import { projectAccessibilitySchema, updateProjectSiteMetaSchema } from "@andy-code-cat/contracts";
import { SnapshotThumbnailJob } from "../../../application/services/SnapshotThumbnailJob";
import { withConfiguredFormRuntime } from "../../../application/use-cases/CommitArtifactVersion";
import { MongoFormSubmissionRepository } from "../../../infra/repositories/MongoFormSubmissionRepository";
import { MongoLeaderboardRepository } from "../../../infra/repositories/MongoLeaderboardRepository";
import { MongoArcadeStateRepository } from "../../../infra/repositories/MongoArcadeStateRepository";
import { MongoProjectRecordRepository } from "../../../infra/repositories/MongoProjectRecordRepository";

/** A guide project (KIOSK_MODE.md §9.1): a project id of the same owner. */
const guideProjectIdSchema = z.string().regex(/^[a-f0-9]{24}$/);

const createProjectSchema = z.object({
    name: z.string().trim().min(3).max(80),
    presetId: z.string().optional(),
    parentProjectId: guideProjectIdSchema.optional(),
});

const updateProjectSchema = z.object({
    name: z.string().trim().min(3).max(80).optional(),
    presetId: z.string().optional(),
    /** Set the guide, or clear it with null. */
    parentProjectId: guideProjectIdSchema.nullable().optional(),
}).refine((value) => value.name !== undefined || value.presetId !== undefined || value.parentProjectId !== undefined, {
    message: "At least one field must be provided",
});

function mapMoodboardToDto(m: import("../../../domain/entities/ProjectMoodboard").ProjectMoodboard) {
    return {
        id: m.id,
        projectId: m.projectId,
        userId: m.userId,
        inheritFromUser: m.inheritFromUser,
        visualTags: m.visualTags ?? [],
        paletteTags: m.paletteTags ?? [],
        typographyTags: m.typographyTags ?? [],
        layoutTags: m.layoutTags ?? [],
        toneTags: m.toneTags ?? [],
        audienceTags: m.audienceTags ?? [],
        featureTags: m.featureTags ?? [],
        sectorTags: m.sectorTags ?? [],
        referenceTags: m.referenceTags ?? [],
        eraTags: m.eraTags ?? [],
        projectBrief: m.projectBrief,
        targetBusiness: m.targetBusiness,
        styleNotes: m.styleNotes,
        createdAt: m.createdAt.toISOString(),
        updatedAt: m.updatedAt.toISOString(),
    };
}

export function createProjectRoutes(): Router {
    const router = Router();
    const projectRepository = new MongoProjectRepository();
    const sessionRepository = new MongoSessionRepository();
    const moodboardRepository = new MongoProjectMoodboardRepository();
    const promptConfigRepository = new MongoLlmPromptConfigRepository();
    const presetRepository = new MongoProjectPresetRepository();
    const platformConfigRepository = new MongoPlatformConfigRepository();
    const manageProject = new ManageProject(projectRepository, presetRepository, moodboardRepository, platformConfigRepository);
    const siteDeploymentRepository = new MongoSiteDeploymentRepository();
    const previewSnapshotRepository = new MongoPreviewSnapshotRepository();
    const costTransactionRepository = new MongoCostTransactionRepository();
    const sandboxMiddleware = createSandboxMiddleware(projectRepository);
    // Brief and style, cover: a kiosk has them as any project (KIOSK_MODE.md §12.4).
    const kioskAwareSandbox = createKioskAwareSandboxMiddleware(projectRepository);
    // Stores counted for the library's data badge (PROJECT_HUB_SPEC.md §4).
    const projectDataCountSources = [
        new MongoFormSubmissionRepository(),
        new MongoLeaderboardRepository(),
        new MongoArcadeStateRepository(),
        new MongoProjectRecordRepository(),
    ];

    // The one project deletion (composition/composeDeleteProject.ts).
    const deleteProject = composeDeleteProject();
    const duplicateProject = new DuplicateProject(projectRepository, promptConfigRepository);
    const getProjectMoodboard = new GetProjectMoodboard(moodboardRepository, projectRepository);
    const updateProjectMoodboard = new UpdateProjectMoodboard(moodboardRepository, projectRepository);
    const getArtifactProfile = new GetArtifactProfile(previewSnapshotRepository);
    const setProjectCover = new SetProjectCover({ projects: projectRepository, assets: new MongoProjectAssetRepository() });

    router.use(authMiddleware);

    router.get("/projects", async (req: RequestWithContext, res, next) => {
        try {
            const userId = req.auth!.userId;
            const projects = await projectRepository.listForUser(userId);

            const projectIds = projects.map((p) => p.id);

            const [costMap, liveDeployments, activeSnapshotMap, platformConfig, dataCounts] = await Promise.all([
                costTransactionRepository.summarizeProjectsByUser(userId),
                siteDeploymentRepository.findActivesByUserId(userId),
                previewSnapshotRepository.getActiveForProjects(projectIds),
                platformConfigRepository.get(),
                countProjectDataByOwner(projectDataCountSources, userId),
            ]);

            // publishedUrl is the site's public address (resolvePublicSiteUrl), not the stored
            // /p/{publishId} path — the dashboard card links to what the publish dialog shows.
            // betaUrl is the same site by path, in subdomain mode only (resolveBetaSiteUrl): the
            // card's QR menu offers both (PUBLISHED_SITE_ADDRESSES.md, KIOSK_MODE.md §12.1.5).
            const publicSites = resolvePublicSitesConfig(platformConfig);
            const deploymentByProject = new Map<string, { publicUrl: string; betaUrl: string | null }>();
            for (const d of liveDeployments) {
                if (!deploymentByProject.has(d.projectId)) {
                    deploymentByProject.set(d.projectId, { publicUrl: resolvePublicSiteUrl(d, publicSites), betaUrl: resolveBetaSiteUrl(d, publicSites) });
                }
            }

            const enriched = projects.map((p) => {
                const activeSnap = activeSnapshotMap.get(p.id);
                return {
                    ...p,
                    totalCostEur: costMap[p.id] ?? 0,
                    publishedUrl: deploymentByProject.get(p.id)?.publicUrl ?? null,
                    betaUrl: deploymentByProject.get(p.id)?.betaUrl ?? null,
                    // Records collected by the project's services (forms, scores, saves, records).
                    dataRecords: dataCounts[p.id] ?? 0,
                    activeThumbnailSnapshotId: activeSnap?.thumbnailPath ? activeSnap.id : undefined,
                    // The version a player gets (Arcade): the active one, thumbnail or not.
                    activeSnapshotId: activeSnap?.id,
                    // M1 — shelf badges: the active version's profile plus facts computed now.
                    artifactStatus: describeProjectArtifactStatus(activeSnap?.metadata?.artifactProfile, Boolean(p.serviceConfig?.forms)),
                };
            });

            res.json({ projects: enriched });

            // Self-healing previews: an active version whose screenshot failed (a transient capture
            // error) gets a new attempt when its owner opens the library — two per request, after
            // the answer, never twice at once nor sooner than 30 min after a failure.
            const missing = projects
                .filter((p) => { const snap = activeSnapshotMap.get(p.id); return snap && !snap.thumbnailPath; })
                .slice(0, 2);
            for (const project of missing) {
                const snapshotId = activeSnapshotMap.get(project.id)!.id;
                void previewSnapshotRepository.findById(project.id, snapshotId).then((snapshot) => {
                    if (!snapshot?.artifacts.html || snapshot.thumbnailPath) return;
                    SnapshotThumbnailJob.schedule(
                        project.id,
                        snapshot.id,
                        withConfiguredFormRuntime(snapshot, project.serviceConfig?.forms, "inline-preview").artifacts,
                        previewSnapshotRepository,
                    );
                }).catch(() => { /* the next library visit tries again */ });
            }
        } catch (error) {
            next(error);
        }
    });

    router.post("/projects", async (req: RequestWithContext, res, next) => {
        try {
            const { name, presetId, parentProjectId } = createProjectSchema.parse(req.body);
            const project = await manageProject.create({ userId: req.auth!.userId, name, presetId, parentProjectId });

            res.status(201).json({ project });
        } catch (error) {
            next(error);
        }
    });

    // GET /v1/projects/:projectId — fetch a single project (ownership verified via sandbox)
    router.get("/projects/:projectId", sandboxMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            const project = await projectRepository.findByIdForUser(req.sandbox!.projectId, req.auth!.userId);
            if (!project) {
                res.status(404).json({ error: "Project not found" });
                return;
            }
            res.json({ project });
        } catch (error) {
            next(error);
        }
    });

    // GET /v1/projects/:projectId/artifact-profile[?snapshotId=] — the scanner's profile of a
    // version (the active one by default). Read-only; null for versions written before M1.
    router.get("/projects/:projectId/artifact-profile", sandboxMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            const snapshotId = typeof req.query.snapshotId === "string" && req.query.snapshotId ? req.query.snapshotId : undefined;
            res.json(await getArtifactProfile.execute(req.sandbox!.projectId, snapshotId));
        } catch (error) {
            next(error);
        }
    });

    // PUT /v1/projects/:projectId/cover — featured image: { assetId } of an image in the project's
    // media, or { assetId: null } for the automatic one (PROJECT_HUB_SPEC.md §3 INFO).
    // A kiosk's cover too (its card, later its attract screen): KioskDto.coverAssetId.
    router.put("/projects/:projectId/cover", kioskAwareSandbox, async (req: RequestWithContext, res, next) => {
        try {
            const body = (req.body ?? {}) as { assetId?: unknown };
            const assetId = body.assetId === null ? null : typeof body.assetId === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(body.assetId) ? body.assetId : undefined;
            if (assetId === undefined) {
                res.status(400).json({ error: "assetId must be an asset id or null", code: "VALIDATION_ERROR" });
                return;
            }
            const project = await setProjectCover.execute(req.sandbox!.projectId, req.auth!.userId, assetId, req.sandbox!.kind);
            res.json({ project });
        } catch (error) {
            next(error);
        }
    });

    // GET /v1/projects/:projectId/accessibility — what the superadmin made available, what the owner
    // chose, and what applies (ACCESSIBILITY_LAYER_SPEC.md).
    router.get("/projects/:projectId/accessibility", sandboxMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            const project = await projectRepository.findById(req.sandbox!.projectId);
            if (!project) {
                res.status(404).json({ error: "Project not found", code: "PROJECT_NOT_FOUND" });
                return;
            }
            res.json({ accessibility: projectAccessibilityView(await platformConfigRepository.get(), project) });
        } catch (error) {
            next(error);
        }
    });

    // PUT /v1/projects/:projectId/accessibility — { layer?, companion? }. A switch the superadmin has
    // not made available is refused, so the owner never saves a choice that silently does nothing.
    router.put("/projects/:projectId/accessibility", sandboxMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            const parsed = projectAccessibilitySchema.safeParse(req.body ?? {});
            if (!parsed.success) {
                res.status(400).json({ error: "Invalid accessibility settings", code: "VALIDATION_ERROR" });
                return;
            }
            const config = await platformConfigRepository.get();
            const current = await projectRepository.findById(req.sandbox!.projectId);
            if (!current) {
                res.status(404).json({ error: "Project not found", code: "PROJECT_NOT_FOUND" });
                return;
            }
            const view = projectAccessibilityView(config, current);
            if ((parsed.data.layer === true && !view.available.layer)
                || (parsed.data.companion === true && (!view.available.companion || !view.companionSupported))) {
                res.status(409).json({ error: "Accessibility feature not available", code: "ACCESSIBILITY_NOT_AVAILABLE" });
                return;
            }
            // The owner's choice replaces a platform default: both switches as shown, then the change.
            const project = await projectRepository.setAccessibility(req.sandbox!.projectId, req.auth!.userId, { ...view.project, ...parsed.data, byDefault: false });
            res.json({ accessibility: projectAccessibilityView(config, project ?? current) });
        } catch (error) {
            next(error);
        }
    });

    // PUT /v1/projects/:projectId/site-meta — { synopsis, tags, audience? }: the owner's edit of
    // the synopsis and tags (ARCADE_LIBRARY_REVIEW.md §5). From now on no brief overwrites them.
    router.put("/projects/:projectId/site-meta", sandboxMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            const parsed = updateProjectSiteMetaSchema.safeParse(req.body ?? {});
            if (!parsed.success) {
                res.status(400).json({ error: "Invalid synopsis or tags", code: "VALIDATION_ERROR" });
                return;
            }
            const current = await projectRepository.findById(req.sandbox!.projectId);
            const audience = parsed.data.audience ?? current?.siteMeta?.audience;
            const project = await projectRepository.setSiteMeta(req.sandbox!.projectId, req.auth!.userId, {
                synopsis: parsed.data.synopsis,
                tags: parsed.data.tags,
                ...(audience ? { audience } : {}),
                ...(current?.siteMeta?.language ? { language: current.siteMeta.language } : {}),
                source: "user",
                updatedAt: new Date(),
            });
            if (!project) {
                res.status(404).json({ error: "Project not found", code: "PROJECT_NOT_FOUND" });
                return;
            }
            res.json({ siteMeta: project.siteMeta });
        } catch (error) {
            next(error);
        }
    });

    // PATCH /v1/projects/:projectId — update mutable project metadata
    router.patch("/projects/:projectId", sandboxMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            const { name, presetId, parentProjectId } = updateProjectSchema.parse(req.body);
            const target = { projectId: req.sandbox!.projectId, userId: req.auth!.userId };
            let project = name !== undefined || presetId !== undefined
                ? await manageProject.update({ ...target, name, presetId })
                : null;
            if (parentProjectId !== undefined) {
                project = await manageProject.setParent({ ...target, parentProjectId });
            }

            res.json({ project });
        } catch (error) {
            next(error);
        }
    });

    router.delete("/projects/:projectId", sandboxMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            await deleteProject.execute(req.sandbox!.projectId, req.auth!.userId);
            res.status(204).send();
        } catch (error) {
            next(error);
        }
    });

    router.post("/projects/:projectId/duplicate", sandboxMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            const project = await duplicateProject.execute(req.sandbox!.projectId, req.auth!.userId, req.body);
            res.status(201).json({ project });
        } catch (error) {
            next(error);
        }
    });

    router.get("/projects/:projectId/moodboard", kioskAwareSandbox, async (req: RequestWithContext, res, next) => {
        try {
            const moodboard = await getProjectMoodboard.execute(req.sandbox!.projectId, req.auth!.userId);
            res.json({ moodboard: mapMoodboardToDto(moodboard) });
        } catch (error) {
            next(error);
        }
    });

    router.put("/projects/:projectId/moodboard", kioskAwareSandbox, async (req: RequestWithContext, res, next) => {
        try {
            const moodboard = await updateProjectMoodboard.execute(req.sandbox!.projectId, req.auth!.userId, req.body);
            res.json({ moodboard: mapMoodboardToDto(moodboard) });
        } catch (error) {
            next(error);
        }
    });

    router.post("/projects/:projectId/sessions", sandboxMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            const tokenId = randomUUID();
            const refreshToken = signRefreshToken({ sub: req.auth!.userId, sid: tokenId, tv: req.auth!.tokenVersion ?? 0 });
            const refreshPayload = verifyRefreshToken(refreshToken);
            await sessionRepository.create({
                userId: req.auth!.userId,
                tokenId,
                refreshTokenHash: await hashPassword(refreshToken),
                expiresAt: new Date((refreshPayload.exp ?? 0) * 1000),
                ip: req.ip,
                userAgent: req.headers["user-agent"]
            });

            res.status(201).json({ message: "Session created", projectId: req.sandbox!.projectId });
        } catch (error) {
            next(error);
        }
    });

    return router;
}
