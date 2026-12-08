/**
 * Composition root of the background-run steps (like app.ts for the HTTP routes): the only place
 * that wires concrete repositories into what the worker executes. The stages, the generation
 * engine and the publish use case come from the same composition functions the API uses.
 */
import { MongoProjectAssetRepository } from "../infra/repositories/MongoProjectAssetRepository";
import { env } from "../config";
import type { BackgroundRunSteps } from "../application/background/BackgroundRunEngine";
import { notifyBackgroundRunFinished } from "../application/background/backgroundRunNotifications";
import { VibeBackgroundRunSteps } from "../application/background/VibeBackgroundRunSteps";
import { WorkspaceTurnRunSteps } from "../application/background/WorkspaceTurnRunSteps";
import { BackgroundRunStepsByKind } from "../application/background/BackgroundRunStepsByKind";
import { resolvePublicSitesConfig, resolvePublicSiteUrl } from "../application/publish/publicSiteAddress";
import { AddMessage } from "../application/use-cases/AddMessage";
import { ManageProject } from "../application/use-cases/ManageProject";
import { composeGenerationEngine, composeGetLlmCatalog } from "../composition/composeGenerationEngine";
import {
    composePublishProject,
    composeVibeClassifyStage,
    composeVibePrefillStage,
    composeWorkspaceLaunchStage,
} from "../composition/composeVibeEntryStages";
import { composeReadProjectWebReferences } from "../composition/composeProjectWebReferences";
import { resolveDocumentContextPolicyFromConfig } from "../domain/entities/PlatformConfig";
import type { BackgroundRunRepository } from "../domain/repositories/BackgroundRunRepository";
import { MongoConversationRepository } from "../infra/repositories/MongoConversationRepository";
import { MongoPipelineRunRepository } from "../infra/repositories/MongoPipelineRunRepository";
import { MongoPlatformConfigRepository } from "../infra/repositories/MongoPlatformConfigRepository";
import { MongoPreviewSnapshotRepository } from "../infra/repositories/MongoPreviewSnapshotRepository";
import { MongoProjectMoodboardRepository } from "../infra/repositories/MongoProjectMoodboardRepository";
import { MongoProjectPresetRepository } from "../infra/repositories/MongoProjectPresetRepository";
import { MongoProjectRepository } from "../infra/repositories/MongoProjectRepository";
import { MongoPromptExecutionLogRepository } from "../infra/repositories/MongoPromptExecutionLogRepository";
import { MongoCostTransactionRepository } from "../infra/repositories/MongoCostTransactionRepository";
import { CostTransactionService } from "../application/cost/CostTransactionService";
import type { CostScope } from "../domain/repositories/ICostTransactionRepository";
import { MongoSiteDeploymentRepository } from "../infra/repositories/MongoSiteDeploymentRepository";
import { MongoUserRepository } from "../infra/repositories/MongoUserRepository";

export function composeBackgroundRunSteps(runs: BackgroundRunRepository): BackgroundRunSteps {
    const getLlmCatalog = composeGetLlmCatalog();
    const projects = new MongoProjectRepository();
    const conversations = new MongoConversationRepository();
    const platformConfig = new MongoPlatformConfigRepository();
    const { generateArtifact } = composeGenerationEngine(getLlmCatalog);
    const users = new MongoUserRepository();
    const snapshots = new MongoPreviewSnapshotRepository();
    const journal = new MongoPromptExecutionLogRepository();
    // The cost cap reads the ledger, after the writes still in flight have landed.
    const ledgerRows = new MongoCostTransactionRepository();
    const costLedger = {
        flush: () => CostTransactionService.instance.flush(),
        sumCost: (scope: CostScope) => ledgerRows.sumCost(scope),
    };

    const vibe = new VibeBackgroundRunSteps({
        runs,
        users,
        projects,
        assets: new MongoProjectAssetRepository(),
        manageProject: new ManageProject(projects, new MongoProjectPresetRepository(), new MongoProjectMoodboardRepository(), new MongoPlatformConfigRepository()),
        documentContextPolicy: async (presetId) =>
            resolveDocumentContextPolicyFromConfig(await platformConfig.get().catch(() => null), presetId ?? "default"),
        classify: composeVibeClassifyStage(getLlmCatalog),
        prefill: composeVibePrefillStage(getLlmCatalog),
        launch: composeWorkspaceLaunchStage(getLlmCatalog),
        pipelineRuns: new MongoPipelineRunRepository(),
        conversations,
        addMessage: new AddMessage(conversations),
        generateArtifact,
        snapshots,
        journal,
        costLedger,
        publishProject: composePublishProject(),
        deployments: new MongoSiteDeploymentRepository(),
        publicUrlOf: async (deployment) =>
            resolvePublicSiteUrl(deployment, resolvePublicSitesConfig(await platformConfig.get().catch(() => null))),
        notifyFinished: notifyBackgroundRunFinished,
        generationTimeoutMs: env.BACKGROUND_RUN_GENERATION_TIMEOUT_MS,
        webReferences: composeReadProjectWebReferences(),
    });
    const turn = new WorkspaceTurnRunSteps({
        runs,
        users,
        projects,
        conversations,
        addMessage: new AddMessage(conversations),
        generateArtifact,
        snapshots,
        journal,
        costLedger,
        notifyFinished: notifyBackgroundRunFinished,
        generationTimeoutMs: env.BACKGROUND_RUN_GENERATION_TIMEOUT_MS,
    });
    return new BackgroundRunStepsByKind({ vibe, turn });
}
