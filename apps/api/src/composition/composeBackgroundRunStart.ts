/**
 * The one wiring of the background-run start (docs/specs/BACKGROUND_RUNS.md §3.5): the owner's
 * route (POST /v1/background-runs) and the kiosk editor's route build it here, so both refuse and
 * create a run exactly the same way.
 */
import { StartVibeBackgroundRun } from "../application/background/StartVibeBackgroundRun";
import { backgroundRunLimitsReader } from "../application/background/backgroundRunLimits";
import { assertProviderReady, isWorkerOnline, workerOfflineError } from "../application/background/backgroundReadiness";
import { ManageProject } from "../application/use-cases/ManageProject";
import { MongoBackgroundRunRepository } from "../infra/repositories/MongoBackgroundRunRepository";
import { MongoPlatformConfigRepository } from "../infra/repositories/MongoPlatformConfigRepository";
import { MongoProjectAssetRepository } from "../infra/repositories/MongoProjectAssetRepository";
import { MongoProjectMoodboardRepository } from "../infra/repositories/MongoProjectMoodboardRepository";
import { MongoProjectPresetRepository } from "../infra/repositories/MongoProjectPresetRepository";
import { MongoProjectRepository } from "../infra/repositories/MongoProjectRepository";
import { MongoWorkerHeartbeat } from "../infra/repositories/MongoWorkerHeartbeat";
import { composeGetLlmCatalog } from "./composeGenerationEngine";

export interface BackgroundRunStart {
    startVibeRun: StartVibeBackgroundRun;
    /** Refuses with the reason now, rather than queue a run that cannot start (owner, 2026-12-04). */
    assertCanStart: (requested: { provider?: string; model?: string }) => Promise<void>;
}

/** `onWorkerChecked` lets a caller that caches the worker's state (the polled runs list) refresh it. */
export function composeBackgroundRunStart(options: { onWorkerChecked?: (online: boolean) => void } = {}): BackgroundRunStart {
    const projects = new MongoProjectRepository();
    const platformConfig = new MongoPlatformConfigRepository();
    const heartbeat = new MongoWorkerHeartbeat();
    const getLlmCatalog = composeGetLlmCatalog();
    const assertCanStart = async (requested: { provider?: string; model?: string }): Promise<void> => {
        // Read fresh: a start must not rely on a cached heartbeat.
        const online = isWorkerOnline(await heartbeat.lastSeen().catch(() => null), new Date());
        options.onWorkerChecked?.(online);
        if (!online) throw workerOfflineError();
        await assertProviderReady(getLlmCatalog, requested);
    };
    const startVibeRun = new StartVibeBackgroundRun({
        runs: new MongoBackgroundRunRepository(),
        projects,
        assets: new MongoProjectAssetRepository(),
        manageProject: new ManageProject(projects, new MongoProjectPresetRepository(), new MongoProjectMoodboardRepository(), platformConfig),
        limits: backgroundRunLimitsReader(platformConfig),
        getLlmCatalog,
        assertCanStart,
    });
    return { startVibeRun, assertCanStart };
}
