/**
 * Starting a background Vibe run (docs/specs/BACKGROUND_RUNS.md §3.5) — the one start path. The
 * home and the Arcade reach it through POST /v1/background-runs as the run's owner; a kiosk editor
 * reaches it through the kiosk route, which starts the run on the owner's behalf with an `origin`
 * (docs/specs/KIOSK_MODE.md §5). Same checks, same project creation, same stored run either way.
 */
import type { CreateBackgroundRunInput } from "@andy-code-cat/contracts";
import type { BackgroundRun, BackgroundRunOrigin } from "../../domain/entities/BackgroundRun";
import type { Project } from "../../domain/entities/Project";
import type { BackgroundRunRepository } from "../../domain/repositories/BackgroundRunRepository";
import type { ProjectAssetRepository } from "../../domain/repositories/ProjectAssetRepository";
import type { ProjectRepository } from "../../domain/repositories/ProjectRepository";
import type { ManageProject } from "../use-cases/ManageProject";
import type { LlmProviderCatalog } from "../../domain/entities/LlmCatalog";
import { resolvePlatformDefault } from "../llm/catalogModels";
import { HttpError } from "../../presentation/http/errors/httpError";

/** Same rule as the home: the project is named after the start of the prompt until the brief renames it. */
export const PROJECT_NAME_FROM_PROMPT_CHARS = 64;

export interface StartVibeBackgroundRunDependencies {
    runs: Pick<BackgroundRunRepository, "create" | "countActiveForUser">;
    projects: Pick<ProjectRepository, "findByIdForUser">;
    assets: Pick<ProjectAssetRepository, "findById">;
    manageProject: Pick<ManageProject, "create" | "setParent" | "update">;
    limits: () => Promise<{ maxPerUser: number }>;
    getLlmCatalog: { execute(): Promise<{ providers: LlmProviderCatalog[]; activeProvider: string }> };
    /** Refuses now, with the reason, a run that could not start (worker offline, provider not ready). */
    assertCanStart: (requested: { provider?: string; model?: string }) => Promise<void>;
}

export class StartVibeBackgroundRun {
    constructor(private readonly deps: StartVibeBackgroundRunDependencies) { }

    /**
     * `userId` is the run's owner; `origin` names the kiosk and the account that asked, when not the
     * owner in person. `holdPublish`: the run ends with its version unpublished (server callers only:
     * a kiosk guest's creation awaiting the owner's approval).
     */
    async execute(userId: string, parsed: CreateBackgroundRunInput, origin?: BackgroundRunOrigin, options: { holdPublish?: boolean } = {}): Promise<BackgroundRun> {
        const d = this.deps;
        // "Automatico" (no model named): the run is pinned now to the platform default the
        // pickers show, and every step — classification, brief, generation — runs on it. Left
        // empty, the early steps answered on their own task settings, another model than the
        // one the box named (owner, 2026-12-04: one selected model for the whole pipeline).
        const input = parsed.provider || parsed.model ? parsed : await (async () => {
            const catalog = await d.getLlmCatalog.execute();
            const fallback = resolvePlatformDefault(catalog.providers, catalog.activeProvider);
            return fallback ? { ...parsed, provider: fallback.provider, model: fallback.model } : parsed;
        })();
        await d.assertCanStart({ provider: input.provider, model: input.model });

        const { maxPerUser } = await d.limits();
        const active = await d.runs.countActiveForUser(userId);
        if (active >= maxPerUser) {
            throw new HttpError(`At most ${maxPerUser} background runs at once`, {
                statusCode: 429,
                code: "BACKGROUND_RUN_LIMIT_REACHED",
                userMessage: `Hai già ${active} generazioni in background in corso: attendi che una finisca.`,
                details: { active, max: maxPerUser },
            });
        }

        // The run's own project: created here by the authenticated owner, or — with attachments —
        // the one the home created and uploaded them to, checked here. Either way authority is
        // established once, now, and the worker acts only inside it (§4).
        let project: Project;
        if (input.projectId) {
            const found = await d.projects.findByIdForUser(input.projectId, userId);
            if (!found) throw new HttpError("Project not found", { statusCode: 404, code: "PROJECT_NOT_FOUND" });
            project = found;
            for (const assetId of input.attachmentAssetIds ?? []) {
                if (!(await d.assets.findById(assetId, project.id, userId))) {
                    throw new HttpError("Attachment not found in the project", { statusCode: 400, code: "ATTACHMENT_NOT_FOUND", details: { assetId } });
                }
            }
        } else {
            project = await d.manageProject.create({
                userId,
                name: input.prompt.slice(0, PROJECT_NAME_FROM_PROMPT_CHARS).trim(),
                ...(input.presetId ? { presetId: input.presetId } : {}),
                ...(input.parentProjectId ? { parentProjectId: input.parentProjectId } : {}),
            });
        }
        // A guide on a project the caller brought (the Sorprendimi draft): set unless already.
        if (input.parentProjectId && input.projectId && project.parentProjectId !== input.parentProjectId) {
            project = await d.manageProject.setParent({ projectId: project.id, userId, parentProjectId: input.parentProjectId });
        }
        // A pinned preset on a project the caller brought (validated there: unknown → 400).
        if (input.presetId && input.projectId) {
            project = await d.manageProject.update({ projectId: project.id, userId, presetId: input.presetId });
        }
        return d.runs.create({
            userId,
            projectId: project.id,
            kind: "vibe",
            ...(origin ? { origin } : {}),
            // Absent fields stay absent (the driver would store an undefined as null).
            input: Object.fromEntries(Object.entries({
                prompt: input.prompt,
                uiLanguage: input.uiLanguage,
                provider: input.provider,
                model: input.model,
                generationMode: input.generationMode,
                attachmentAssetIds: input.attachmentAssetIds?.length ? input.attachmentAssetIds : undefined,
                presetId: input.presetId,
                publish: options.holdPublish ? false : undefined,
            }).filter(([, value]) => value !== undefined)) as unknown as BackgroundRun["input"],
        });
    }
}
