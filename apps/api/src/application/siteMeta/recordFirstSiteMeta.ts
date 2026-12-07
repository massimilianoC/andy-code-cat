import type { PipelineRunRepository } from "../../domain/repositories/PipelineRunRepository";
import type { ProjectRepository } from "../../domain/repositories/ProjectRepository";
import { ExecutionLogger } from "../services/ExecutionLogger";
import { deriveSiteMetaFromBrief } from "./deriveSiteMeta";

export interface RecordFirstSiteMetaDeps {
    projects: Pick<ProjectRepository, "setSiteMetaIfAbsent">;
    pipelineRuns: Pick<PipelineRunRepository, "listByProject">;
    now?: () => Date;
}

/**
 * After a version is stored, a project without a synopsis gets one from the brief of its latest
 * pipeline run. Written only if absent (the repository's filter makes that atomic), so the first
 * value stays and an owner's edit is never overwritten. A project with no brief (chat-first) is
 * left without one. Never throws: the version is stored either way.
 */
export async function recordFirstSiteMeta(
    deps: RecordFirstSiteMetaDeps,
    input: { projectId: string; userId: string; snapshotId: string },
): Promise<boolean> {
    try {
        const runs = await deps.pipelineRuns.listByProject(input.projectId, input.userId);
        const brief = [...runs].reverse().find((run) => run.canonicalBrief?.sourceFields)?.canonicalBrief;
        if (!brief) return false;
        const meta = deriveSiteMetaFromBrief(brief.sourceFields, { snapshotId: input.snapshotId, now: (deps.now ?? (() => new Date()))() });
        if (!meta) return false;
        const written = await deps.projects.setSiteMetaIfAbsent(input.projectId, input.userId, meta);
        if (written) {
            ExecutionLogger.instance.emit({
                projectId: input.projectId,
                snapshotId: input.snapshotId,
                domain: "snapshot",
                eventType: "project_site_meta_recorded",
                level: "info",
                status: "success",
                metadata: { source: meta.source, tags: meta.tags.length, synopsisChars: meta.synopsis.length },
            });
        }
        return written;
    } catch {
        // Metadata is a convenience: the next stored version tries again.
        return false;
    }
}
