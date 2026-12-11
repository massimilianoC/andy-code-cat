import rateLimit from "express-rate-limit";
import { emailLogSearchSchema, listProjectDataExportsQuerySchema } from "@andy-code-cat/contracts";
import { EmailLog } from "../../../application/email/EmailLog";
import { MongoEmailOutboxRepository } from "../../../infra/repositories/MongoEmailOutboxRepository";
import { ProjectDataExportRegister } from "../../../application/projectData/exportRegister";
import { MongoProjectDataExportLogRepository } from "../../../infra/repositories/MongoProjectDataExportLogRepository";
import { z } from "zod";
import { pipeFileToResponse } from "../pipeFileToResponse";
import { Router } from "express";
import { MongoCostTransactionRepository } from "../../../infra/repositories/MongoCostTransactionRepository";
import { setAuthenticatedUserFileHeaders } from "../security/userFileHeaders";
import { adminDraftProjectTemplateSchema, adminLlmModelActivationSchema, adminLlmModelPatchSchema, adminProjectListFiltersSchema, adminProjectPresetPatchSchema, adminSeedLlmRegistrySchema, adminSeedPresetRegistrySchema, createBrandAssetTextSchema, promoteBrandAssetSchema, updateBrandAssetSchema } from "@andy-code-cat/contracts";
import { authMiddleware } from "../middlewares/authMiddleware";
import { requireSuperAdmin } from "../middlewares/requireSuperAdmin";
import { MongoUserRepository } from "../../../infra/repositories/MongoUserRepository";
import { MongoProjectRepository } from "../../../infra/repositories/MongoProjectRepository";
import { MongoSiteDeploymentRepository } from "../../../infra/repositories/MongoSiteDeploymentRepository";
import { MongoPlatformConfigRepository } from "../../../infra/repositories/MongoPlatformConfigRepository";
import { MongoSessionRepository } from "../../../infra/repositories/MongoSessionRepository";
import { MongoLlmCatalogRepository } from "../../../infra/repositories/MongoLlmCatalogRepository";
import { MongoProjectPresetRepository } from "../../../infra/repositories/MongoProjectPresetRepository";
import { ListUsers } from "../../../application/use-cases/admin/ListUsers";
import { GetUserDetail } from "../../../application/use-cases/admin/GetUserDetail";
import { BlockUser } from "../../../application/use-cases/admin/BlockUser";
import { SetUserRole } from "../../../application/use-cases/admin/SetUserRole";
import { AdminCreateUser } from "../../../application/use-cases/admin/AdminCreateUser";
import { SetUserLimits } from "../../../application/use-cases/admin/SetUserLimits";
import { AdminListProjects } from "../../../application/use-cases/admin/AdminListProjects";
import { composeAdminDeleteProject, composeDeleteUser } from "../../../composition/composeDeletion";
import { composeEmailDailyQuota } from "../../../composition/composeEmail";
import { AdminListProjectSnapshots } from "../../../application/use-cases/admin/AdminListProjectSnapshots";
import { AdminGetProjectSnapshot } from "../../../application/use-cases/admin/AdminGetProjectSnapshot";
import { GetArtifactProfile } from "../../../application/use-cases/GetArtifactProfile";
import { AdminAuditLogger } from "../../../application/services/AdminAuditLogger";
import { UpdateUserProfile } from "../../../application/use-cases/admin/UpdateUserProfile";
import { AdminResetUserPassword } from "../../../application/use-cases/admin/AdminResetUserPassword";
import { SetUserPasswordResetRequired } from "../../../application/use-cases/admin/SetUserPasswordResetRequired";
import { GetPlatformStats } from "../../../application/use-cases/admin/GetPlatformStats";
import { GetPlatformConfig } from "../../../application/use-cases/admin/GetPlatformConfig";
import { GetPromptRegistry } from "../../../application/use-cases/admin/GetPromptRegistry";
import { SetPlatformConfig } from "../../../application/use-cases/admin/SetPlatformConfig";
import { AdminTogglePublication } from "../../../application/use-cases/admin/AdminTogglePublication";
import { SeedLlmCatalog } from "../../../application/use-cases/SeedLlmCatalog";
import { GetLlmCatalog } from "../../../application/use-cases/GetLlmCatalog";
import { GetEffectiveLlmCatalog } from "../../../application/use-cases/GetEffectiveLlmCatalog";
import { SetLlmModelsActive } from "../../../application/use-cases/SetLlmModelsActive";
import { ReconcileLlmCatalogAvailability } from "../../../application/use-cases/ReconcileLlmCatalogAvailability";
import { clearLiveModelCatalogCache } from "../../../application/llm/liveProviderCatalog";
import { DraftProjectTemplate } from "../../../application/use-cases/DraftProjectTemplate";
import { env } from "../../../config";
import { PRESET_CATALOG } from "../../../domain/entities/ProjectPreset";
import { MongoPromptExecutionLogRepository } from "../../../infra/repositories/MongoPromptExecutionLogRepository";
import { MongoProjectAssetRepository } from "../../../infra/repositories/MongoProjectAssetRepository";
import { GetAdminAiAnalytics, GetProjectAiAnalytics } from "../../../application/use-cases/GetProjectAiAnalytics";
import { GetAdminUserAnalytics } from "../../../application/use-cases/admin/GetAdminUserAnalytics";
import { MongoBackgroundRunRepository } from "../../../infra/repositories/MongoBackgroundRunRepository";
import { MongoFormSubmissionRepository } from "../../../infra/repositories/MongoFormSubmissionRepository";
import { MongoServiceApiKeyRepository } from "../../../infra/repositories/MongoServiceApiKeyRepository";
import { MongoPreviewSnapshotRepository } from "../../../infra/repositories/MongoPreviewSnapshotRepository";
import { CryptoService } from "../../../infra/security/CryptoService";
import multer from "multer";
import { randomUUID } from "crypto";
import path from "path";
import { MongoBrandAssetRepository } from "../../../infra/repositories/MongoBrandAssetRepository";
import { SetBrandAsset } from "../../../application/use-cases/SetBrandAsset";
import { EnrichBrandDocument } from "../../../application/use-cases/EnrichBrandDocument";
import { brandDocumentUploadMetaSchema } from "@andy-code-cat/contracts";
import { ListBrandAssets } from "../../../application/use-cases/ListBrandAssets";
import { DeleteBrandAsset } from "../../../application/use-cases/DeleteBrandAsset";
import { getFileStorage } from "../../../infra/storage/StorageFactory";
import type { BrandAsset } from "../../../domain/entities/BrandAsset";
import type { BrandAssetDto } from "@andy-code-cat/contracts";
import type { RequestWithContext } from "../types";
import { resolvePublicSitesConfig, resolvePublicSiteUrl } from "../../../application/publish/publicSiteAddress";
import { resolvePlatformSeoSettings } from "../../../application/seo/platformSeoSettings";
import { composePublishProject } from "../../../composition/composeVibeEntryStages";
import { composeAccountHub, composeAuthTokens } from "../../../composition/composeAccount";
import { adminCancelCreditSchema, adminGrantCreditsSchema, adminRestoreCreditSchema, adminSetSpendModeSchema } from "@andy-code-cat/contracts";
import { spendControl } from "../../../application/billing/SpendControl";
import { accountNotFoundError } from "../../../application/billing/AccountCredits";


function getRequiredRouteParam(value: string | undefined, name: string): string {
    if (!value) {
        throw new Error(`Missing route parameter: ${name}`);
    }

    return value;
}

function toBrandAssetDto(asset: BrandAsset): BrandAssetDto {
    const isFile = asset.valueType === "asset_ref" || asset.valueType === "document_ref";
    const downloadUrl = isFile
        ? (asset.scope === "platform"
            ? `/v1/admin/brand-assets/${asset.id}/download`
            : asset.scope === "user"
            ? `/v1/users/me/brand-assets/${asset.id}/download`
            : `/v1/projects/${asset.projectId}/brand-assets/${asset.id}/download`)
        : undefined;
    return {
        id: asset.id,
        scope: asset.scope,
        ownerUserId: asset.ownerUserId,
        projectId: asset.projectId,
        role: asset.role,
        customRoleLabel: asset.customRoleLabel,
        policy: asset.policy,
        valueType: asset.valueType,
        originalName: asset.originalName,
        mimeType: asset.mimeType,
        fileSize: asset.fileSize,
        textValue: asset.textValue,
        description: asset.description,
        isActive: asset.isActive,
        priority: asset.priority,
        downloadUrl,
        enrichmentStatus: asset.enrichmentStatus,
        hasDocumentFragment: typeof asset.documentFragment === "string" && asset.documentFragment.length > 0,
        createdAt: asset.createdAt.toISOString(),
        updatedAt: asset.updatedAt.toISOString(),
    };
}


/** Optional reason a superadmin gives when inspecting a user's project content (audit log). */
const inspectionReasonSchema = z.string().trim().max(500).optional()
    .transform((value) => (value ? value : undefined));

export function createAdminRoutes(): Router {
    const router = Router();

    // Repositories
    const userRepo = new MongoUserRepository();
    const projectRepo = new MongoProjectRepository();
    const deploymentRepo = new MongoSiteDeploymentRepository();
    const configRepo = new MongoPlatformConfigRepository();
    const sessionRepo = new MongoSessionRepository();
    const llmCatalogRepo = new MongoLlmCatalogRepository();
    const presetRepo = new MongoProjectPresetRepository();
    const promptExecutionLogRepo = new MongoPromptExecutionLogRepository();
    const assetRepo = new MongoProjectAssetRepository();
    const serviceKeyRepo = new MongoServiceApiKeyRepository();
    const previewSnapshotRepo = new MongoPreviewSnapshotRepository();
    const brandAssetRepo = new MongoBrandAssetRepository();
    const brandStorage = getFileStorage();
    const brandUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });
    const setBrandAsset = new SetBrandAsset(brandAssetRepo, assetRepo);
    const enrichBrandDocument = new EnrichBrandDocument();
    const listBrandAssets = new ListBrandAssets(brandAssetRepo);
    const deleteBrandAsset = new DeleteBrandAsset(brandAssetRepo, brandStorage);

    // Use-cases
    const listUsers = new ListUsers(userRepo);
    const getUserDetail = new GetUserDetail(userRepo, projectRepo);
    const blockUser = new BlockUser(userRepo, sessionRepo);
    const setUserRole = new SetUserRole(userRepo, sessionRepo);
    const adminCreateUser = new AdminCreateUser(userRepo);
    const setUserLimits = new SetUserLimits(userRepo);
    const deleteUser = composeDeleteUser();
    const updateUserProfile = new UpdateUserProfile(userRepo, composeAuthTokens());
    const adminResetUserPassword = new AdminResetUserPassword(userRepo, sessionRepo);
    const setUserPasswordResetRequired = new SetUserPasswordResetRequired(userRepo);
    const getPlatformStats = new GetPlatformStats(userRepo, deploymentRepo, projectRepo);
    const getPlatformConfig = new GetPlatformConfig(configRepo);
    const getPromptRegistry = new GetPromptRegistry();
    const setPlatformConfig = new SetPlatformConfig(configRepo);
    const adminTogglePublication = new AdminTogglePublication(deploymentRepo);
    const adminListProjects = new AdminListProjects(projectRepo, userRepo, deploymentRepo);
    const adminDeleteProject = composeAdminDeleteProject();
    const adminListProjectSnapshots = new AdminListProjectSnapshots(previewSnapshotRepo);
    const adminGetProjectSnapshot = new AdminGetProjectSnapshot(previewSnapshotRepo);
    const seedLlmCatalog = new SeedLlmCatalog(
        llmCatalogRepo,
        env.SILICONFLOW_BASE_URL,
        env.LMSTUDIO_BASE_URL,
        env.OPENROUTER_BASE_URL,
        env.hasOpenRouterApiKey,
    );
    const getLlmCatalog = new GetLlmCatalog(
        env.LLM_CATALOG_SOURCE,
        env.SILICONFLOW_BASE_URL,
        env.LMSTUDIO_BASE_URL,
        env.OPENROUTER_BASE_URL,
        llmCatalogRepo,
        env.hasOpenRouterApiKey,
        env.providerApiKeys,
        env.LLM_DEFAULT_PROVIDER,
    );
    const getEffectiveLlmCatalog = new GetEffectiveLlmCatalog(getLlmCatalog);
    const setLlmModelsActive = new SetLlmModelsActive(llmCatalogRepo, getEffectiveLlmCatalog);
    const reconcileLlmCatalogAvailability = new ReconcileLlmCatalogAvailability(llmCatalogRepo, getEffectiveLlmCatalog);
    const draftProjectTemplate = new DraftProjectTemplate(
        configRepo,
        promptExecutionLogRepo,
        userRepo,
        getLlmCatalog,
    );
    const costLedger = new MongoCostTransactionRepository();
    const getAdminAiAnalytics = new GetAdminAiAnalytics(promptExecutionLogRepo, assetRepo, costLedger);
    const getProjectAiAnalytics = new GetProjectAiAnalytics(promptExecutionLogRepo, assetRepo, costLedger);
    const getAdminUserAnalytics = new GetAdminUserAnalytics(userRepo, projectRepo, deploymentRepo, {
        promptLogs: promptExecutionLogRepo,
        assets: assetRepo,
        backgroundRuns: new MongoBackgroundRunRepository(),
        formSubmissions: new MongoFormSubmissionRepository(),
        costLedger,
    });

    // All admin routes require auth + superadmin role
    router.use(authMiddleware, requireSuperAdmin);

    // ── Stats ──────────────────────────────────────────────────────────────────
    router.get("/admin/stats", async (_req, res, next) => {
        try {
            const stats = await getPlatformStats.execute();
            res.json(stats);
        } catch (err) {
            next(err);
        }
    });

    router.get("/admin/ai-analytics", async (_req, res, next) => {
        try {
            const analytics = await getAdminAiAnalytics.execute();
            res.json(analytics);
        } catch (err) {
            next(err);
        }
    });

    router.get("/admin/projects/:projectId/ai-analytics", async (req, res, next) => {
        try {
            const projectId = getRequiredRouteParam(req.params.projectId, "projectId");
            const project = await projectRepo.findById(projectId);
            if (!project) {
                res.status(404).json({ error: "Project not found" });
                return;
            }
            const analytics = await getProjectAiAnalytics.execute(projectId, project.ownerUserId);
            res.json({
                projectId,
                projectName: project.name,
                ownerUserId: project.ownerUserId,
                ...analytics,
            });
        } catch (err) {
            next(err);
        }
    });

    // ── Platform config ────────────────────────────────────────────────────────
    const publishProject = composePublishProject();
    const rerenderPublishedSites = async (reason: "public-sites-config" | "platform-seo-config") => {
        try {
            const result = await publishProject.rerenderAllLive(reason);
            console.info(`[published-site] heads re-rendered after a ${reason} change`, result);
        } catch (error) {
            console.error(`[published-site] re-render after a ${reason} change failed`, { error: error instanceof Error ? error.message : "unknown" });
        }
    };

    router.get("/admin/config", async (_req, res, next) => {
        try {
            const config = await getPlatformConfig.execute();
            res.json(config);
        } catch (err) {
            next(err);
        }
    });

    router.patch("/admin/config", async (req: RequestWithContext, res, next) => {
        try {
            const stored = await configRepo.get();
            const before = JSON.stringify(resolvePublicSitesConfig(stored));
            const indexingBefore = resolvePlatformSeoSettings(stored).indexing;
            const updated = await setPlatformConfig.execute(req.auth!.userId, req.body);
            // The installation default spend mode is enforced by this process from the next call.
            if (req.body && typeof req.body === "object" && "billing" in req.body) spendControl().modes.invalidateInstallationDefault();
            if (JSON.stringify(updated.publicSites) !== before) {
                // Every canonical and og:url changed with the addresses: the live heads are re-rendered
                // in the background (SEO_PUBLISHED_SITES.md); each failure is logged on its project.
                void rerenderPublishedSites("public-sites-config");
            } else if (updated.seo.indexing !== indexingBefore) {
                // Installation-wide indexing switched: every live head's robots tag changes.
                void rerenderPublishedSites("platform-seo-config");
            }
            res.json(updated);
        } catch (err) {
            next(err);
        }
    });

    router.get("/admin/prompt-registry", async (_req, res, next) => {
        try {
            const registry = await getPromptRegistry.execute();
            res.json(registry);
        } catch (err) {
            next(err);
        }
    });

    router.get("/admin/llm-registry", async (_req, res, next) => {
        try {
            const result = await getEffectiveLlmCatalog.execute();
            res.json({
                ...result,
                byokEnabled: true,
            });
        } catch (err) {
            next(err);
        }
    });

    router.post("/admin/llm-registry/seed", async (req, res, next) => {
        try {
            adminSeedLlmRegistrySchema.parse(req.body ?? {});
            const seedResult = await seedLlmCatalog.execute();
            const result = await getEffectiveLlmCatalog.execute();
            res.json({ ok: true, ...seedResult, ...result, byokEnabled: true });
        } catch (err) {
            next(err);
        }
    });

    router.post("/admin/llm-registry/refresh-live", async (_req, res, next) => {
        try {
            clearLiveModelCatalogCache();
            // Refreshing IS asking what the providers really offer, so it is also the moment to
            // record the answer: models that have disappeared get flagged rather than silently
            // going missing from the list.
            const availability = await reconcileLlmCatalogAvailability.execute().catch(() => null);
            const result = await getEffectiveLlmCatalog.execute({ forceRefresh: true });
            res.json({ ok: true, refreshedAt: new Date().toISOString(), availability, ...result, byokEnabled: true });
        } catch (err) {
            next(err);
        }
    });

    router.get("/admin/preset-registry", async (_req, res, next) => {
        try {
            const presets = await presetRepo.listAll();
            res.json({
                source: presets.length > 0 ? "mongo" : "static",
                presets: presets.length > 0 ? presets : PRESET_CATALOG,
            });
        } catch (err) {
            next(err);
        }
    });

    router.post("/admin/preset-registry/seed", async (req, res, next) => {
        try {
            adminSeedPresetRegistrySchema.parse(req.body ?? {});
            const result = await presetRepo.seedDefaults(PRESET_CATALOG);
            const presets = await presetRepo.listAll();
            res.json({ ok: true, ...result, presets });
        } catch (err) {
            next(err);
        }
    });

    router.put("/admin/preset-registry/:presetId", async (req, res, next) => {
        try {
            const presetId = getRequiredRouteParam(req.params.presetId, "presetId");
            const body = adminProjectPresetPatchSchema.parse(req.body ?? {});
            const preset = await presetRepo.upsert({ id: presetId, ...body });
            res.json(preset);
        } catch (err) {
            next(err);
        }
    });

    router.delete("/admin/preset-registry/:presetId", async (req, res, next) => {
        try {
            const presetId = getRequiredRouteParam(req.params.presetId, "presetId");
            const deleted = await presetRepo.delete(presetId);
            const presets = await presetRepo.listAll();
            res.json({ ok: deleted, presets });
        } catch (err) {
            next(err);
        }
    });

    router.post("/admin/preset-registry/draft", async (req: RequestWithContext, res, next) => {
        try {
            const body = adminDraftProjectTemplateSchema.parse(req.body ?? {});
            const result = await draftProjectTemplate.execute({
                userId: req.auth!.userId,
                instructions: body.instructions,
                category: body.category,
                labelHint: body.labelHint,
                existingDraft: body.existingDraft,
            });
            res.json(result);
        } catch (err) {
            next(err);
        }
    });

    router.post("/admin/llm-registry/providers/:provider/models/activation", async (req, res, next) => {
        try {
            const provider = getRequiredRouteParam(req.params.provider, "provider");
            const body = adminLlmModelActivationSchema.parse(req.body ?? {});
            const result = await setLlmModelsActive.execute({
                provider,
                modelIds: body.modelIds,
                isActive: body.isActive,
            });
            // The write landed in Mongo, but hydrateProviderCatalog caches the discovered list for
            // five minutes keyed only by provider|baseUrl|hasAuth — curated state is not part of
            // the key, and isActive is already baked into the cached entries. Re-reading without
            // clearing it returned the PRE-toggle catalog: the operator flipped a model on, the
            // response said it was still off, and the page rendered exactly that. Every other read
            // in the app shares this cache, so normal users saw the stale state too.
            clearLiveModelCatalogCache();
            const catalog = await getEffectiveLlmCatalog.execute({ forceRefresh: true });
            res.json({ ok: true, ...result, ...catalog, byokEnabled: true });
        } catch (err) {
            next(err);
        }
    });

    router.put("/admin/llm-registry/providers/:provider/models/:modelId", async (req, res, next) => {
        try {
            const provider = getRequiredRouteParam(req.params.provider, "provider");
            const modelId = getRequiredRouteParam(req.params.modelId, "modelId");
            const body = adminLlmModelPatchSchema.parse(req.body ?? {});
            const updated = await llmCatalogRepo.upsertModel({
                provider,
                modelId,
                baseUrl: body.baseUrl,
                apiType: body.apiType,
                authType: body.authType,
                isActive: body.providerActive,
                patch: {
                    id: modelId,
                    provider,
                    displayName: body.displayName,
                    description: body.description,
                    role: body.role,
                    capabilities: body.capabilities,
                    isDefault: body.isDefault,
                    isFallback: body.isFallback,
                    isActive: body.isActive,
                    promptTemplate: body.promptTemplate,
                    focusPromptTemplate: body.focusPromptTemplate,
                    priceInputUsdPerM: body.priceInputUsdPerM,
                    priceOutputUsdPerM: body.priceOutputUsdPerM,
                },
            });
            // Same stale-cache reason as the activation route above.
            clearLiveModelCatalogCache();
            res.json(updated);
        } catch (err) {
            next(err);
        }
    });

    router.delete("/admin/llm-registry/providers/:provider/models/:modelId", async (req, res, next) => {
        try {
            const provider = getRequiredRouteParam(req.params.provider, "provider");
            const modelId = getRequiredRouteParam(req.params.modelId, "modelId");
            const updated = await llmCatalogRepo.deleteModel(provider, modelId);
            // Same stale-cache reason as the activation route above.
            clearLiveModelCatalogCache();
            res.json(updated);
        } catch (err) {
            next(err);
        }
    });

    // ── User management ────────────────────────────────────────────────────────
    router.get("/admin/users", async (req, res, next) => {
        try {
            const result = await listUsers.execute(req.query);
            res.json(result);
        } catch (err) {
            next(err);
        }
    });

    router.post("/admin/users", async (req, res, next) => {
        try {
            const created = await adminCreateUser.execute(req.body);
            res.status(201).json(created);
        } catch (err) {
            next(err);
        }
    });

    router.get("/admin/users/:userId", async (req, res, next) => {
        try {
            const userId = getRequiredRouteParam(req.params.userId, "userId");
            const detail = await getUserDetail.execute(userId);
            res.json(detail);
        } catch (err) {
            next(err);
        }
    });

    router.get("/admin/users/:userId/analytics", async (req, res, next) => {
        try {
            const userId = getRequiredRouteParam(req.params.userId, "userId");
            res.json(await getAdminUserAnalytics.execute(userId));
        } catch (err) {
            next(err);
        }
    });

    router.patch("/admin/users/:userId/block", async (req: RequestWithContext, res, next) => {
        try {
            const userId = getRequiredRouteParam(req.params.userId, "userId");
            const result = await blockUser.execute(userId, req.auth!.userId, req.body);
            res.json(result);
        } catch (err) {
            next(err);
        }
    });

    router.patch("/admin/users/:userId/roles", async (req: RequestWithContext, res, next) => {
        try {
            const userId = getRequiredRouteParam(req.params.userId, "userId");
            const result = await setUserRole.execute(userId, req.auth!.userId, req.body);
            res.json(result);
        } catch (err) {
            next(err);
        }
    });

    router.patch("/admin/users/:userId/limits", async (req, res, next) => {
        try {
            const userId = getRequiredRouteParam(req.params.userId, "userId");
            const result = await setUserLimits.execute(userId, req.body);
            res.json(result);
        } catch (err) {
            next(err);
        }
    });

    router.patch("/admin/users/:userId/profile", async (req, res, next) => {
        try {
            const userId = getRequiredRouteParam(req.params.userId, "userId");
            const result = await updateUserProfile.execute(userId, req.body);
            res.json(result);
        } catch (err) {
            next(err);
        }
    });

    router.patch("/admin/users/:userId/password-reset", async (req, res, next) => {
        try {
            const userId = getRequiredRouteParam(req.params.userId, "userId");
            const result = await adminResetUserPassword.execute(userId, req.body);
            res.json(result);
        } catch (err) {
            next(err);
        }
    });

    router.patch("/admin/users/:userId/password-reset-required", async (req, res, next) => {
        try {
            const userId = getRequiredRouteParam(req.params.userId, "userId");
            const result = await setUserPasswordResetRequired.execute(userId, req.body);
            res.json(result);
        } catch (err) {
            next(err);
        }
    });

    // ── Spend mode and service credits (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9.7) ──
    // User ids are ObjectIds (24 hex characters); anything else names no account, and would make the
    // database driver throw (a 500) instead of answering 404.
    const creditAccountId = (raw: unknown): string => {
        const id = getRequiredRouteParam(raw as string, "userId");
        if (!/^[0-9a-f]{24}$/i.test(id)) throw accountNotFoundError();
        return id;
    };
    router.get("/admin/users/:userId/credits", async (req, res, next) => {
        try {
            const userId = creditAccountId(req.params.userId);
            res.setHeader("Cache-Control", "no-store");
            res.json(await spendControl().credits.adminView(userId));
        } catch (err) {
            next(err);
        }
    });

    router.patch("/admin/users/:userId/spend-mode", async (req: RequestWithContext, res, next) => {
        try {
            const userId = creditAccountId(req.params.userId);
            const { mode } = adminSetSpendModeSchema.parse(req.body);
            res.json(await spendControl().credits.adminSetMode(userId, mode, req.auth!.userId));
        } catch (err) {
            next(err);
        }
    });

    router.post("/admin/users/:userId/credits", async (req: RequestWithContext, res, next) => {
        try {
            const userId = creditAccountId(req.params.userId);
            const request = adminGrantCreditsSchema.parse(req.body);
            const result = await spendControl().credits.adminGrant(userId, request, req.auth!.userId);
            res.status(result.created ? 201 : 200).json(result);
        } catch (err) {
            next(err);
        }
    });

    // Cancel / restore a grant (reversible soft delete, §9.5). A movement id that cannot exist is a 404.
    const creditMovementId = (raw: unknown): string => {
        const id = getRequiredRouteParam(raw as string, "movementId");
        if (!/^[A-Za-z0-9._:-]{1,120}$/.test(id)) {
            throw Object.assign(new Error("Grant not found"), { statusCode: 404, code: "CREDIT_GRANT_NOT_FOUND", userMessage: "Accredito non trovato." });
        }
        return id;
    };
    router.post("/admin/users/:userId/credits/:movementId/cancel", async (req: RequestWithContext, res, next) => {
        try {
            const userId = creditAccountId(req.params.userId);
            const grantId = creditMovementId(req.params.movementId);
            const request = adminCancelCreditSchema.parse(req.body);
            const result = await spendControl().credits.adminCancelGrant(userId, grantId, request, req.auth!.userId);
            res.status(result.created ? 201 : 200).json(result);
        } catch (err) {
            next(err);
        }
    });

    router.post("/admin/users/:userId/credits/:movementId/restore", async (req: RequestWithContext, res, next) => {
        try {
            const userId = creditAccountId(req.params.userId);
            const grantId = creditMovementId(req.params.movementId);
            const request = adminRestoreCreditSchema.parse(req.body);
            const result = await spendControl().credits.adminRestoreGrant(userId, grantId, request, req.auth!.userId);
            res.status(result.created ? 201 : 200).json(result);
        } catch (err) {
            next(err);
        }
    });

    // ── Any account's Hub (ACCOUNT_HUB_AND_PROJECT_TREE.md §4, AH1) ──
    // Superadmin only, as every route here (requireSuperAdmin above): an `admin` gets 403. Opening
    // creates the account project of an account that has none yet, as its owner's first open does.
    const accountHub = composeAccountHub();
    router.get("/admin/users/:userId/account", async (req, res, next) => {
        try {
            res.setHeader("Cache-Control", "no-store");
            res.json({ account: await accountHub.open(creditAccountId(req.params.userId)) });
        } catch (err) {
            next(err);
        }
    });

    router.post("/admin/users/:userId/sessions/revoke", async (req: RequestWithContext, res, next) => {
        try {
            res.json(await accountHub.revokeSessions(creditAccountId(req.params.userId), req.auth!.userId));
        } catch (err) {
            next(err);
        }
    });

    router.delete("/admin/users/:userId", async (req: RequestWithContext, res, next) => {
        try {
            const userId = getRequiredRouteParam(req.params.userId, "userId");
            const result = await deleteUser.execute(userId, req.auth!.userId);
            res.json(result);
        } catch (err) {
            next(err);
        }
    });

    // ── Deployment/publication control ──────────────────────────────────────────
    router.get("/admin/deployments", async (req, res, next) => {
        try {
            const page = Math.max(1, Number(req.query.page) || 1);
            const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
            const result = await deploymentRepo.listAllPaginated(page, limit);
            res.json({
                deployments: result.deployments.map(d => ({
                    id: d.id,
                    publishId: d.publishId,
                    customSlug: d.customSlug ?? null,
                    projectId: d.projectId,
                    userId: d.userId,
                    status: d.status,
                    url: d.url,
                    isAdminBlocked: d.isAdminBlocked ?? false,
                    adminBlockedAt: d.adminBlockedAt?.toISOString() ?? null,
                    createdAt: d.createdAt.toISOString(),
                    updatedAt: d.updatedAt.toISOString(),
                })),
                total: result.total,
                page,
                limit,
            });
        } catch (err) {
            next(err);
        }
    });

    router.patch("/admin/deployments/:publishId/block", async (req: RequestWithContext, res, next) => {
        try {
            const publishId = getRequiredRouteParam(req.params.publishId, "publishId");
            const result = await adminTogglePublication.execute(
                publishId,
                req.auth!.userId,
                req.body,
            );
            res.json(result);
        } catch (err) {
            next(err);
        }
    });

    // ── Project management ────────────────────────────────────────────────────
    router.get("/admin/projects", async (req, res, next) => {
        try {
            const page = Math.max(1, Number(req.query.page) || 1);
            const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
            const filters = adminProjectListFiltersSchema.parse({
                search: req.query.search || undefined,
                ownerId: req.query.ownerId || undefined,
                presetId: req.query.presetId || undefined,
            });
            const result = await adminListProjects.execute({ page, limit, ...filters });

            // Augment each project with the public address of its active deployment. The stored
            // deployment.url is always /p/{publishId}; publicUrl is derived from the installation's
            // publicSites setting (resolvePublicSiteUrl — never stored, always derived).
            const publicSites = resolvePublicSitesConfig(await configRepo.get());
            const projects = result.projects.map(p => {
                if (!p.activeDeployment) return p;
                return {
                    ...p,
                    activeDeployment: {
                        ...p.activeDeployment,
                        publicUrl: resolvePublicSiteUrl(p.activeDeployment, publicSites),
                    },
                };
            });

            res.json({ ...result, projects });
        } catch (err) {
            next(err);
        }
    });

    router.delete("/admin/projects/:projectId", async (req: RequestWithContext, res, next) => {
        try {
            const projectId = getRequiredRouteParam(req.params.projectId, "projectId");
            const result = await adminDeleteProject.execute(projectId, req.auth!.userId);
            res.json(result);
        } catch (err) {
            next(err);
        }
    });

    /**
     * GET /admin/projects/:projectId/preview-snapshots — version history, metadata only.
     * No audit log — listing dates/ids is not sensitive the way viewing rendered content is.
     */
    // M1 — the scanner's profile of a project's active version (or ?snapshotId=). Metadata only:
    // no artifact content leaves, so no audit entry (unlike the snapshot detail below).
    router.get("/admin/projects/:projectId/artifact-profile", async (req, res, next) => {
        try {
            const projectId = getRequiredRouteParam(req.params.projectId, "projectId");
            const project = await projectRepo.findById(projectId);
            if (!project) {
                res.status(404).json({ error: "Project not found" });
                return;
            }
            const snapshotId = typeof req.query.snapshotId === "string" && req.query.snapshotId ? req.query.snapshotId : undefined;
            res.json(await new GetArtifactProfile(previewSnapshotRepo).execute(projectId, snapshotId));
        } catch (err) {
            next(err);
        }
    });

    router.get("/admin/projects/:projectId/preview-snapshots", async (req, res, next) => {
        try {
            const projectId = getRequiredRouteParam(req.params.projectId, "projectId");
            const project = await projectRepo.findById(projectId);
            if (!project) {
                res.status(404).json({ error: "Project not found" });
                return;
            }
            const snapshots = await adminListProjectSnapshots.execute(projectId);
            res.json({ snapshots });
        } catch (err) {
            next(err);
        }
    });

    /**
     * GET /admin/projects/:projectId/preview-snapshots/:snapshotId — full artifacts.
     * Bypasses the normal ownership sandbox for superadmins; every successful fetch here
     * writes an AdminAuditLog entry since it exposes another user's unpublished content.
     */
    router.get("/admin/projects/:projectId/preview-snapshots/:snapshotId", async (req: RequestWithContext, res, next) => {
        try {
            const projectId = getRequiredRouteParam(req.params.projectId, "projectId");
            const snapshotId = getRequiredRouteParam(req.params.snapshotId, "snapshotId");
            const project = await projectRepo.findById(projectId);
            if (!project) {
                res.status(404).json({ error: "Project not found" });
                return;
            }
            const snapshot = await adminGetProjectSnapshot.execute(projectId, snapshotId);
            if (!snapshot) {
                res.status(404).json({ error: "Snapshot not found" });
                return;
            }

            // Why the superadmin opened someone else's content — optional, recorded verbatim.
            const reason = inspectionReasonSchema.parse(req.query.reason);
            const actor = await userRepo.findById(req.auth!.userId);
            AdminAuditLogger.instance.emit({
                actorUserId: req.auth!.userId,
                actorEmail: actor?.email,
                action: "admin_viewed_project_snapshot",
                targetProjectId: projectId,
                targetUserId: project.ownerUserId,
                targetSnapshotId: snapshotId,
                metadata: {
                    conversationId: snapshot.conversationId,
                    isActive: snapshot.isActive,
                    ...(reason ? { reason } : {}),
                },
            });

            res.json({ snapshot });
        } catch (err) {
            next(err);
        }
    });

    // ── Service API keys ───────────────────────────────────────────────────────

    /** GET /admin/service-keys/env-status — which image/llm keys are present in env */
    router.get("/admin/service-keys/env-status", (_req, res) => {
        res.json({
            pexels: env.hasPexelsApiKey,
            pixabay: env.hasPixabayApiKey,
            unsplash: env.hasUnsplashApiKey,
            siliconflow: env.hasSiliconFlowApiKey,
            openrouter: env.hasOpenRouterApiKey,
        });
    });

    /** GET /admin/service-keys — list all platform-scoped keys (no plaintext) */
    router.get("/admin/service-keys", async (_req, res, next) => {
        try {
            const keys = await serviceKeyRepo.findAllPlatform();
            const crypto = new CryptoService(env.JWT_ACCESS_SECRET, env.MONGODB_DB_NAME);
            const dtos = await Promise.all(
                keys.map(async (k) => {
                    const plain = await serviceKeyRepo.resolvePlaintext(k);
                    return {
                        id: k.id,
                        service: k.service,
                        label: k.label,
                        category: k.category,
                        ownerType: k.ownerType,
                        enabled: k.enabled,
                        supportsVideo: k.supportsVideo,
                        isDefault: k.isDefault,
                        maskedKey: CryptoService.maskKey(plain),
                        createdAt: k.createdAt.toISOString(),
                        updatedAt: k.updatedAt.toISOString(),
                    };
                }),
            );
            res.json({ keys: dtos });
        } catch (err) {
            next(err);
        }
    });

    /** POST /admin/service-keys — create a new service key */
    router.post("/admin/service-keys", async (req: RequestWithContext, res, next) => {
        try {
            const { service, label, category, plaintextKey, enabled, supportsVideo, isDefault } = req.body as {
                service: string;
                label: string;
                category: string;
                plaintextKey: string;
                enabled?: boolean;
                supportsVideo?: boolean;
                isDefault?: boolean;
            };
            if (!service || !label || !category || !plaintextKey) {
                res.status(400).json({ error: "service, label, category and plaintextKey are required" });
                return;
            }
            const key = await serviceKeyRepo.create({
                service,
                label,
                category: category as "image" | "video" | "llm" | "other",
                ownerType: "platform",
                plaintextKey,
                enabled: enabled ?? true,
                supportsVideo: supportsVideo ?? false,
                isDefault: isDefault ?? false,
                createdByUserId: req.auth!.userId,
            });
            const plain = await serviceKeyRepo.resolvePlaintext(key);
            res.status(201).json({
                id: key.id,
                service: key.service,
                label: key.label,
                category: key.category,
                ownerType: key.ownerType,
                enabled: key.enabled,
                supportsVideo: key.supportsVideo,
                isDefault: key.isDefault,
                maskedKey: CryptoService.maskKey(plain),
                createdAt: key.createdAt.toISOString(),
                updatedAt: key.updatedAt.toISOString(),
            });
        } catch (err) {
            next(err);
        }
    });

    /** POST /admin/service-keys/seed-from-env — bootstrap DB keys from env vars (idempotent: skips services already in DB) */
    router.post("/admin/service-keys/seed-from-env", async (req: RequestWithContext, res, next) => {
        try {
            const ENV_CANDIDATES: Array<{
                service: string;
                label: string;
                category: "image" | "video" | "llm" | "other";
                supportsVideo: boolean;
                key: string | undefined;
            }> = [
                    { service: "pexels", label: "Pexels (env)", category: "image", supportsVideo: true, key: env.PEXELS_API_KEY },
                    { service: "pixabay", label: "Pixabay (env)", category: "image", supportsVideo: true, key: env.PIXABAY_API_KEY },
                    { service: "unsplash", label: "Unsplash (env)", category: "image", supportsVideo: false, key: env.UNSPLASH_ACCESS_KEY },
                ];
            const existing = await serviceKeyRepo.findAllPlatform();
            const existingServices = new Set(existing.map((k) => k.service));
            const seeded: string[] = [];
            const skipped: string[] = [];
            for (const candidate of ENV_CANDIDATES) {
                if (!candidate.key) { skipped.push(`${candidate.service} (no env key)`); continue; }
                if (existingServices.has(candidate.service)) { skipped.push(`${candidate.service} (already in DB)`); continue; }
                await serviceKeyRepo.create({
                    service: candidate.service,
                    label: candidate.label,
                    category: candidate.category,
                    ownerType: "platform",
                    plaintextKey: candidate.key,
                    enabled: true,
                    supportsVideo: candidate.supportsVideo,
                    isDefault: true,
                    createdByUserId: req.auth!.userId,
                });
                seeded.push(candidate.service);
            }
            res.json({ ok: true, seeded, skipped });
        } catch (err) {
            next(err);
        }
    });

    /** POST /admin/service-keys/seed-from-env — bootstrap DB keys from env vars (idempotent: skips services already in DB) */
    router.post("/admin/service-keys/seed-from-env", async (req: RequestWithContext, res, next) => {
        try {
            const ENV_CANDIDATES: Array<{
                service: string;
                label: string;
                category: "image" | "video" | "llm" | "other";
                supportsVideo: boolean;
                key: string | undefined;
            }> = [
                    { service: "pexels", label: "Pexels (env)", category: "image", supportsVideo: true, key: env.PEXELS_API_KEY },
                    { service: "pixabay", label: "Pixabay (env)", category: "image", supportsVideo: true, key: env.PIXABAY_API_KEY },
                    { service: "unsplash", label: "Unsplash (env)", category: "image", supportsVideo: false, key: env.UNSPLASH_ACCESS_KEY },
                ];
            const existing = await serviceKeyRepo.findAllPlatform();
            const existingServices = new Set(existing.map((k) => k.service));
            const seeded: string[] = [];
            const skipped: string[] = [];
            for (const candidate of ENV_CANDIDATES) {
                if (!candidate.key) { skipped.push(`${candidate.service} (no env key)`); continue; }
                if (existingServices.has(candidate.service)) { skipped.push(`${candidate.service} (already in DB)`); continue; }
                await serviceKeyRepo.create({
                    service: candidate.service,
                    label: candidate.label,
                    category: candidate.category,
                    ownerType: "platform",
                    plaintextKey: candidate.key,
                    enabled: true,
                    supportsVideo: candidate.supportsVideo,
                    isDefault: true,
                    createdByUserId: req.auth!.userId,
                });
                seeded.push(candidate.service);
            }
            res.json({ ok: true, seeded, skipped });
        } catch (err) {
            next(err);
        }
    });

    /** PATCH /admin/service-keys/:id — update label, enabled, supportsVideo, isDefault, or re-key */
    router.patch("/admin/service-keys/:id", async (req: RequestWithContext, res, next) => {
        try {
            const id = getRequiredRouteParam(req.params.id, "id");
            const { label, enabled, supportsVideo, isDefault, plaintextKey } = req.body as {
                label?: string;
                enabled?: boolean;
                supportsVideo?: boolean;
                isDefault?: boolean;
                plaintextKey?: string;
            };
            const key = await serviceKeyRepo.update(id, { label, enabled, supportsVideo, isDefault, plaintextKey });
            const plain = await serviceKeyRepo.resolvePlaintext(key);
            res.json({
                id: key.id,
                service: key.service,
                label: key.label,
                category: key.category,
                ownerType: key.ownerType,
                enabled: key.enabled,
                supportsVideo: key.supportsVideo,
                isDefault: key.isDefault,
                maskedKey: CryptoService.maskKey(plain),
                createdAt: key.createdAt.toISOString(),
                updatedAt: key.updatedAt.toISOString(),
            });
        } catch (err) {
            next(err);
        }
    });

    /** DELETE /admin/service-keys/:id */
    router.delete("/admin/service-keys/:id", async (req, res, next) => {
        try {
            const id = getRequiredRouteParam(req.params.id, "id");
            await serviceKeyRepo.delete(id);
            res.json({ ok: true });
        } catch (err) {
            next(err);
        }
    });

    // ── Platform Brand Assets ───────────────────────────────────────────────────

    /** GET /admin/brand-assets */
    router.get("/admin/brand-assets", async (_req, res, next) => {
        try {
            const assets = await listBrandAssets.execute({ scope: "platform" });
            res.json({ assets: assets.map(toBrandAssetDto) });
        } catch (err) {
            next(err);
        }
    });

    /** POST /admin/brand-assets — text / color / url value */
    router.post("/admin/brand-assets", async (req: RequestWithContext, res, next) => {
        try {
            const body = createBrandAssetTextSchema.parse(req.body);
            const asset = await setBrandAsset.createText({ scope: "platform", ...body });
            res.status(201).json({ asset: toBrandAssetDto(asset) });
        } catch (err) {
            next(err);
        }
    });

    /** POST /admin/brand-assets/upload — multipart file */
    router.post("/admin/brand-assets/upload", brandUpload.single("file"), async (req: RequestWithContext, res, next) => {
        try {
            if (!req.file) {
                res.status(400).json({ error: "No file uploaded" });
                return;
            }
            const role = createBrandAssetTextSchema.shape.role.parse(req.body["role"]);
            const policy = createBrandAssetTextSchema.shape.policy.parse(req.body["policy"] ?? "prefer");
            const safeExt = path.extname(req.file.originalname).toLowerCase().replace(/[^a-z0-9.]/g, "");
            const safeName = path.basename(req.file.originalname, path.extname(req.file.originalname))
                .toLowerCase().replace(/[^a-z0-9_-]/g, "_").slice(0, 60);
            const storedFilename = `${randomUUID()}-${safeName}${safeExt}`;
            await brandStorage.saveUpload("platform", "brand", storedFilename, req.file.buffer, req.file.mimetype);
            const asset = await setBrandAsset.createFile({
                scope: "platform",
                role,
                policy,
                customRoleLabel: typeof req.body["customRoleLabel"] === "string" ? req.body["customRoleLabel"] : undefined,
                description: typeof req.body["description"] === "string" ? req.body["description"] : undefined,
                isActive: req.body["isActive"] !== "false",
                priority: req.body["priority"] ? Number(req.body["priority"]) : 0,
                storedFilename,
                originalName: req.file.originalname,
                mimeType: req.file.mimetype,
                fileSize: req.file.size,
            });
            res.status(201).json({ asset: toBrandAssetDto(asset) });
        } catch (err) {
            next(err);
        }
    });

    /** POST /admin/brand-assets/document — upload a reusable brand document (enriched once) */
    router.post("/admin/brand-assets/document", brandUpload.single("file"), async (req: RequestWithContext, res, next) => {
        try {
            if (!req.file) {
                res.status(400).json({ error: "No file uploaded" });
                return;
            }
            const meta = brandDocumentUploadMetaSchema.parse(req.body);
            const safeExt = path.extname(req.file.originalname).toLowerCase().replace(/[^a-z0-9.]/g, "");
            const safeName = path.basename(req.file.originalname, path.extname(req.file.originalname))
                .toLowerCase().replace(/[^a-z0-9_-]/g, "_").slice(0, 60);
            const storedFilename = `${randomUUID()}-${safeName}${safeExt}`;
            await brandStorage.saveUpload("platform", "brand", storedFilename, req.file.buffer, req.file.mimetype);
            // Create immediately as pending and respond — analysis runs in the background so the
            // UI shows an "analyzing…" spinner and resolves via polling.
            const asset = await setBrandAsset.createDocument({
                scope: "platform",
                policy: meta.policy,
                description: meta.description,
                isActive: meta.isActive,
                priority: meta.priority,
                storedFilename,
                originalName: req.file.originalname,
                mimeType: req.file.mimetype,
                fileSize: req.file.size,
                enrichmentStatus: "pending",
            });
            res.status(201).json({ asset: toBrandAssetDto(asset) });

            const fileBuffer = req.file.buffer;
            const originalName = req.file.originalname;
            const mimeType = req.file.mimetype;
            const fileSize = req.file.size;
            const ownerUserId = req.auth?.userId ?? "platform";
            const platformConfig = await configRepo.get().catch(() => null);
            void enrichBrandDocument.execute({
                fileBuffer, originalName, mimeType, fileSize, storedFilename, ownerUserId, getLlmCatalog, platformConfig,
            })
                .then((enrichment) => brandAssetRepo.update(asset.id, {
                    documentFragment: enrichment.documentFragment,
                    enrichmentTrace: enrichment.enrichmentTrace,
                    enrichmentStatus: enrichment.status,
                }))
                .catch((err) => {
                    console.error("[brand-document] background enrichment failed", { assetId: asset.id, scope: "platform", error: err instanceof Error ? err.message : String(err) });
                    return brandAssetRepo.update(asset.id, { enrichmentStatus: "failed" }).catch(() => undefined);
                });
            return;
        } catch (err) {
            next(err);
        }
    });

    /** POST /admin/brand-assets/promote — promote any project asset to platform brand */
    router.post("/admin/brand-assets/promote", async (req: RequestWithContext, res, next) => {
        try {
            const body = promoteBrandAssetSchema.parse(req.body);
            const source = await assetRepo.findByIdPublic(body.sourceAssetId);
            if (!source) {
                res.status(404).json({ error: "Source asset not found" });
                return;
            }
            if (!source.storedFilename) {
                res.status(422).json({ error: "Source asset has no stored file" });
                return;
            }
            const asset = await brandAssetRepo.create({
                scope: "platform",
                role: body.role,
                customRoleLabel: body.customRoleLabel,
                policy: body.policy,
                valueType: "asset_ref",
                storedFilename: source.storedFilename,
                originalName: source.originalName,
                mimeType: source.mimeType,
                fileSize: source.fileSize,
                promotedFromAssetId: source.id,
                description: body.description,
                isActive: body.isActive,
                priority: body.priority,
            });
            res.status(201).json({ asset: toBrandAssetDto(asset) });
        } catch (err) {
            next(err);
        }
    });

    /** PATCH /admin/brand-assets/:id */
    router.patch("/admin/brand-assets/:id", async (req: RequestWithContext, res, next) => {
        try {
            const id = getRequiredRouteParam(req.params.id, "id");
            const patch = updateBrandAssetSchema.parse(req.body);
            const asset = await brandAssetRepo.update(id, patch);
            res.json({ asset: toBrandAssetDto(asset) });
        } catch (err) {
            next(err);
        }
    });

    /** DELETE /admin/brand-assets/:id */
    router.delete("/admin/brand-assets/:id", async (req: RequestWithContext, res, next) => {
        try {
            const id = getRequiredRouteParam(req.params.id, "id");
            const deleted = await deleteBrandAsset.execute(id, { scopeFolder: "brand" });
            res.json({ ok: deleted });
        } catch (err) {
            next(err);
        }
    });

    /** GET /admin/brand-assets/:id/download */
    router.get("/admin/brand-assets/:id/download", async (req: RequestWithContext, res, next) => {
        try {
            const id = getRequiredRouteParam(req.params.id, "id");
            const asset = await brandAssetRepo.findById(id);
            if (!asset || asset.scope !== "platform" || !(asset.valueType === "asset_ref" || asset.valueType === "document_ref") || !asset.storedFilename) {
                res.status(404).json({ error: "Asset not found or not downloadable" });
                return;
            }
            const filePath = brandStorage.uploadFilePath("platform", "brand", asset.storedFilename);
            const exists = await brandStorage.fileExists(filePath);
            if (!exists) {
                res.status(410).json({ error: "File no longer available" });
                return;
            }
            const actualSize = await brandStorage.fileSize(filePath).catch(() => asset.fileSize ?? 0);
            res.setHeader("Content-Type", asset.mimeType ?? "application/octet-stream");
            res.setHeader("Content-Disposition", `inline; filename="${encodeURIComponent(asset.originalName ?? asset.storedFilename)}"`);
            setAuthenticatedUserFileHeaders(res, asset.mimeType);
            if (actualSize > 0) res.setHeader("Content-Length", actualSize);
            pipeFileToResponse(await brandStorage.createReadStream(filePath), res, `platform brand asset ${asset.id}`);
        } catch (err) {
            next(err);
        }
    });

    // ── Outgoing e-mail log (PROJECT_HUB_SPEC.md §6): metadata only, never bodies. Searched with
    // a POST body so a recipient address never lands in a URL or an access log.
    const emailLog = new EmailLog({ outbox: new MongoEmailOutboxRepository() });
    const emailRetryLimiter = rateLimit({ windowMs: 60_000, limit: 10, standardHeaders: true, legacyHeaders: false });
    router.post("/admin/emails/search", async (req, res, next) => {
        try {
            res.setHeader("Cache-Control", "no-store");
            res.json(await emailLog.search(emailLogSearchSchema.parse(req.body ?? {})));
        } catch (error) {
            next(error);
        }
    });
    // Today's sending against the daily cap and the queue by priority (PROJECT_HUB_SPEC.md §6.1).
    const emailDailyQuota = composeEmailDailyQuota();
    router.get("/admin/emails/quota", async (_req, res, next) => {
        try {
            res.setHeader("Cache-Control", "no-store");
            res.json(await emailDailyQuota.read());
        } catch (error) {
            next(error);
        }
    });
    router.post("/admin/emails/:emailId/retry", emailRetryLimiter, async (req, res, next) => {
        try {
            const id = String(req.params.emailId);
            if (!/^[A-Za-z0-9-]{1,64}$/.test(id)) {
                res.status(400).json({ error: "Invalid e-mail id" });
                return;
            }
            const result = await emailLog.retry(id);
            if (!result.requeued) {
                res.status(409).json({ error: "Only a failed e-mail whose body is still kept can be retried", code: "EMAIL_NOT_RETRYABLE" });
                return;
            }
            res.json(result);
        } catch (error) {
            next(error);
        }
    });

    // ── Export register of the whole installation (who downloaded project data, never the content).
    const exportRegister = new ProjectDataExportRegister(new MongoProjectDataExportLogRepository());
    router.get("/admin/data-exports", async (req, res, next) => {
        try {
            const query = listProjectDataExportsQuerySchema.parse(req.query);
            const projectId = typeof req.query.projectId === "string" && /^[a-f0-9]{24}$/.test(req.query.projectId) ? req.query.projectId : undefined;
            res.json(await exportRegister.listAll({ ...query, projectId }));
        } catch (error) {
            next(error);
        }
    });

    return router;
}
