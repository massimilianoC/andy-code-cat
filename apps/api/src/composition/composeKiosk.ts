/**
 * The one wiring of the kiosk's public read and of creating in a kiosk (docs/specs/KIOSK_MODE.md
 * §12.6): the public kiosk routes and the owner's run start (POST /v1/background-runs with a
 * `kioskId`) build them here, so both start runs and read shelves the same way.
 */
import { env } from "../config";
import { ReadPublicKiosk } from "../application/kiosk/ReadPublicKiosk";
import { ReadKioskInProgress } from "../application/kiosk/ReadKioskInProgress";
import { KioskGuestCreation, sweepKioskGuestDrafts, type KioskGuestDraftStore } from "../application/kiosk/KioskGuestCreation";
import { ManageKiosks } from "../application/kiosk/ManageKiosks";
import { resolveKioskTicketKey } from "../application/kiosk/kioskGuestTicket";
import { resolveKioskPublicUrl, resolvePublicSitesConfig } from "../application/publish/publicSiteAddress";
import { appHttpsOrigin } from "../application/forms/defaultFormSettings";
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
import { MongoNotificationThrottleRepository } from "../infra/repositories/MongoNotificationThrottleRepository";
import { KioskGuestRefusalNotifier } from "../application/kiosk/KioskGuestRefusalNotifier";
import { SystemNotifier } from "../application/services/SystemNotifier";
import { spendControl } from "../application/billing/SpendControl";
import { providerGateway } from "../application/billing/ProviderGateway";
import { resolveFormIpHashSalt } from "../application/forms/SubmitPublishedForm";
import { composeBackgroundRunStart } from "./composeBackgroundRunStart";
import { composeDeleteProject } from "./composeDeletion";
import { composeGetLlmCatalog } from "./composeGenerationEngine";
import { composePublishProject, composeVibePrefillStage } from "./composeVibeEntryStages";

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

/** The owner's work in progress in a kiosk ("In sviluppo"), for the owner's route only. */
export function composeReadKioskInProgress(): ReadKioskInProgress {
    return new ReadKioskInProgress({
        kiosks: new MongoKioskRepository(),
        projects: new MongoProjectRepository(),
        deployments: new MongoSiteDeploymentRepository(),
        snapshots: new MongoPreviewSnapshotRepository(),
    });
}

/** The owner's drafts made for guests: created with the kiosk's guide, removed by the guarded discard. */
function composeKioskGuestDraftStore(): KioskGuestDraftStore {
    const projects = new MongoProjectRepository();
    const manageProject = new ManageProject(projects, new MongoProjectPresetRepository(), new MongoProjectMoodboardRepository(), new MongoPlatformConfigRepository());
    const discard = new DiscardPendingProject(projects, new MongoPreviewSnapshotRepository(), composeDeleteProject());
    return {
        async create(ownerUserId, name, guideProjectId) {
            const project = await manageProject.create({ userId: ownerUserId, name, ...(guideProjectId ? { parentProjectId: guideProjectId } : {}) });
            return project.id;
        },
        async remove(ownerUserId, projectId) {
            await discard.execute({ projectId, userId: ownerUserId });
        },
    };
}

/**
 * The owner's kiosks: approving a guest creation publishes it as the dashboard does (the project's
 * active version, auto slug), and pausing, unaddressing or deleting a kiosk removes its guests' drafts.
 */
export function composeManageKiosks(): ManageKiosks {
    const kiosks = new MongoKioskRepository();
    const projects = new MongoProjectRepository();
    const guides = new ManageProject(projects, new MongoProjectPresetRepository(), new MongoProjectMoodboardRepository(), new MongoPlatformConfigRepository());
    const publishProject = composePublishProject();
    const drafts = composeKioskGuestDraftStore();
    const platformConfig = new MongoPlatformConfigRepository();
    const appOrigin = appHttpsOrigin(env.CORS_ORIGIN);
    return new ManageKiosks({
        kiosks,
        projects,
        guides,
        async publishActiveVersion(ownerUserId, project) {
            await publishProject.execute({
                projectId: project.id,
                userId: ownerUserId,
                presetId: project.presetId,
                formSettings: project.serviceConfig?.forms,
                accessibility: project.accessibility,
            });
        },
        sweepGuestDrafts: (kiosk) => sweepKioskGuestDrafts({ kiosks, drafts }, kiosk, "all"),
        // The third-level address (subdomain mode), leading to /k/{slug} on the app origin (§6 step B).
        publicUrlOf: async (slug) => resolveKioskPublicUrl(slug, resolvePublicSitesConfig(await platformConfig.get()), appOrigin),
    });
}

export function composeKioskGuestCreation(options: { read?: ReadPublicKiosk; startVibeRun?: StartVibeBackgroundRun } = {}): KioskGuestCreation {
    const projects = new MongoProjectRepository();
    const platformConfig = new MongoPlatformConfigRepository();
    const costs = new MongoCostTransactionRepository();
    const prefill = composeVibePrefillStage(composeGetLlmCatalog());
    const drafts = composeKioskGuestDraftStore();
    const refusalNotifier = new KioskGuestRefusalNotifier({
        throttle: new MongoNotificationThrottleRepository(),
        emit: (input) => SystemNotifier.instance.emitAsync(input),
        now: () => new Date(),
    });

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
        // Only the guests' rows: the owner's own runs inside the kiosk are not the guests' budget.
        spentSince: (kioskId, since) => costs.sumCost({ kioskId, kioskGuest: true, since }),
        // One guest network across every kiosk, per Europe/Rome day (C2, §10.8).
        spentByNetworkSince: (guestIpKey, since) => costs.sumCost({ guestIpKey, kioskGuest: true, since }),
        networkDailyCapEur: env.KIOSK_GUEST_IP_DAILY_CAP_EUR,
        ipHashSalt: resolveFormIpHashSalt(env),
        // The spend gate with its balance read (prepaid only): an owner without credit queues no guest run.
        ownerSpendRefusal: async (ownerUserId) => {
            const admission = await spendControl().gate.admit(ownerUserId).catch(() => ({ admitted: false as const, reason: "rejected_check_failed" as const }));
            return admission.admitted ? null : admission.reason;
        },
        recordRefusal: (ctx, reason) => providerGateway().recordRejection(ctx, reason),
        notifyOwner: (kiosk, reason, facts) => refusalNotifier.notify(kiosk, reason, facts),
        ticketKey: resolveKioskTicketKey(env),
    });
}
