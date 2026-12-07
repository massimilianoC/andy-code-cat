import { composeDefaultFormSettings } from "./composeDefaultFormSettings";
import { CommitArtifactVersion } from "../application/use-cases/CommitArtifactVersion";
import { CreatePreviewSnapshot } from "../application/use-cases/CreatePreviewSnapshot";
import { MongoConversationRepository } from "../infra/repositories/MongoConversationRepository";
import { MongoMediaResolutionTraceRepository } from "../infra/repositories/MongoMediaResolutionTraceRepository";
import { MongoPreviewSnapshotRepository } from "../infra/repositories/MongoPreviewSnapshotRepository";
import { MongoPipelineRunRepository } from "../infra/repositories/MongoPipelineRunRepository";
import { MongoProjectRepository } from "../infra/repositories/MongoProjectRepository";
import { recordFirstSiteMeta } from "../application/siteMeta/recordFirstSiteMeta";

/**
 * The one version pipeline (AL-047), composed once: chat turns, the code editor, media saves and
 * the visual editor all commit through this. Composing it in each caller is how the visual editor
 * came to skip half of it.
 */
export function composeCommitArtifactVersion(): CommitArtifactVersion {
    const conversationRepository = new MongoConversationRepository();
    const snapshotRepository = new MongoPreviewSnapshotRepository();
    const projectRepository = new MongoProjectRepository();
    const pipelineRuns = new MongoPipelineRunRepository();
    return new CommitArtifactVersion(
        conversationRepository,
        projectRepository,
        snapshotRepository,
        new CreatePreviewSnapshot(snapshotRepository, new MongoMediaResolutionTraceRepository(), conversationRepository),
        composeDefaultFormSettings(),
        (input) => recordFirstSiteMeta({ projects: projectRepository, pipelineRuns }, input),
    );
}
