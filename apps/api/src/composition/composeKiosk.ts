/**
 * The one wiring of the kiosk's public read and of creating in a kiosk (docs/specs/KIOSK_MODE.md
 * §12.6): the public kiosk routes and the owner's run start (POST /v1/background-runs with a
 * `kioskId`) build them here, so both start runs and read shelves the same way.
 */
import { env } from "../config";
import { ReadPublicKiosk } from "../application/kiosk/ReadPublicKiosk";
import { KioskGuestCreation, type KioskGuestDraftStore } from "../application/kiosk/KioskGuestCreation";
import { resolveKioskTicketKey } from "../application/kiosk/kioskGuestTicket";
import { resolvePublicSitesConfig } from "../application/publish/publicSiteAddress";
import { DiscardPendingProject } from "../application/use-cases/DiscardPendingProject";
import { ManageProject } from "../application/use-cases/ManageProject";
import type { StartVibeBackgroundRun } from "../application/background/StartVibeBackgroundRun";
import { resolveDocumentContextPolicyFromConfig } from "../domain/entities/PlatformConfig";
import { isGenericProjectName } from "@andy-code-cat/contracts";
import { MongoBackgroundRunRepository } from "../infra/repositories/MongoBackgroundRunRepository";
import { MongoBrandAssetRepository } from "../infra/repositories/MongoBrandAssetRepository";
import { MongoCostTransactionRepository } from "../infra/repositories/MongoCostTransactionRepository";
import { MongoKioskRepository } from "../infra/repositories/MongoKioskRepository";
import { MongoLeaderboardRepository } from "../infra/repositories/MongoLeaderboardRepository";
import { MongoPlatformConfigRepository } from "../infra/repositories/MongoPlatformConfigRepository";
import { MongoPreviewSnapshotRepository } from "../infra/repositories/MongoPreviewSnapshotRepository";
import { MongoProjectMoodboardRepository } from "../infra/repositories/MongoProjectMoodboardRepository";
import { MongoProjectPresetRepository } from "../infra/repositories/MongoProjectPresetRepository";
import { MongoProjectRepository } from "../infra/repositories/MongoProjectRepository";
import { MongoSiteDeploymentRepository } from "../infra/repositories/MongoSiteDeploymentRepository";
import { MongoUserRepository } from "../infra/repositories/MongoUserRepository";
import { composeBackgroundRunStart } from "./composeBackgroundRunStart";
import { composeDeleteProject } from "./composeDeletion";
import { composeGetLlmCatalog } from "./composeGenerationEngine";
import { composeVibePrefillStage } from "./composeVibeEntryStages";

export function composeReadPublicKiosk(): ReadPublicKiosk {
    const platformConfig = new MongoPlatformConfigRepository();
    return new ReadPublicKiosk({
        kiosks: new MongoKioskRepository(),
        users: new MongoUserRepository(),
        projects: new MongoProjectRepository(),
        deployments: new MongoSiteDeploymentRepository(),
        snapshots: new MongoPreviewSnapshotRepository(),
        brandAssets: new MongoBrandAssetRepository(),
        leaderboard: new MongoLeaderboardRepository(),
        costs: new MongoCostTransactionRepository(),
        publicSites: async () => resolvePublicSitesConfig(await platformConfig.get()),
    });
}

export function composeKioskGuestCreation(options: { read?: ReadPublicKiosk; startVibeRun?: StartVibeBackgroundRun } = {}): KioskGuestCreation {
    const projects = new MongoProjectRepository();
    const platformConfig = new MongoPlatformConfigRepository();
    const manageProject = new ManageProject(projects, new MongoProjectPresetRepository(), new MongoProjectMoodboardRepository(), platformConfig);
    const discard = new DiscardPendingProject(projects, new MongoPreviewSnapshotRepository(), composeDeleteProject());
    const costs = new MongoCostTransactionRepository();
    const prefill = composeVibePrefillStage(composeGetLlmCatalog());

    const drafts: KioskGuestDraftStore = {
        async create(ownerUserId, name, guideProjectId) {
            const project = await manageProject.create({ userId: ownerUserId, name, ...(guideProjectId ? { parentProjectId: guideProjectId } : {}) });
            return project.id;
        },
        async remove(ownerUserId, projectId) {
            await discard.execute({ projectId, userId: ownerUserId });
        },
    };

    return new KioskGuestCreation({
        read: options.read ?? composeReadPublicKiosk(),
        kiosks: new MongoKioskRepository(),
        startVibeRun: options.startVibeRun ?? composeBackgroundRunStart().startVibeRun,
        runs: new MongoBackgroundRunRepository(),
        projects,
        drafts,
        // The Guided prefill's "proposal" variant, as the Arcade and Vibe ask it (POST /v1/vibecore/prefill).
        async propose({ ownerUserId, projectId, prompt, uiLanguage }) {
            const config = await platformConfig.get().catch(() => null);
            const { result } = await prefill.execute({
                userId: ownerUserId,
                projectId,
                prompt,
                attachmentMeta: [],
                documentContextPolicy: resolveDocumentContextPolicyFromConfig(config, "default"),
                generationMode: "auto",
                ...(uiLanguage ? { uiLanguage } : {}),
                variant: "proposal",
            });
            if (result.skipped) return null;
            const title = isGenericProjectName(result.draft.businessName) ? "" : result.draft.businessName.trim();
            return { title, summary: (result.draft.projectSummary || result.draft.primaryGoal || "").trim() };
        },
        spentSince: (kioskId, since) => costs.sumCost({ kioskId, since }),
        ticketKey: resolveKioskTicketKey(env),
    });
}
