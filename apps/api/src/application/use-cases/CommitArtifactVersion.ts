/**
 * CommitArtifactVersion — everything that happens around `CreatePreviewSnapshot` when a version
 * is written: re-parse of a raw reply with empty html, the visibility repairs, normalisation and
 * stable ids, the JavaScript guard for an activated version, the form runtime view, the
 * execution log and the thumbnail job.
 *
 * It lived in the POST /preview-snapshots handler. The generation engine needs the identical
 * write (BACKGROUND_RUNS.md §3.1: the version a generation produces is committed server-side, by
 * the same code for the workspace and the background worker), so it moves here and the route
 * becomes an adapter. `CreatePreviewSnapshot` stays the one path that persists (AL-047); this is
 * the one path that prepares what it persists.
 */
import { type AndyRuntimeDelivery, type CreatePreviewSnapshotInput, type ProjectFormSettingsInput, type RuntimePlan } from "@andy-code-cat/contracts";
import type { PreviewSnapshot } from "../../domain/entities/PreviewSnapshot";
import type { ConversationRepository } from "../../domain/repositories/ConversationRepository";
import type { PreviewSnapshotRepository } from "../../domain/repositories/PreviewSnapshotRepository";
import type { ProjectRepository } from "../../domain/repositories/ProjectRepository";
import { HttpError } from "../../presentation/http/errors/httpError";
import { assertGeneratedJavaScriptSyntax } from "../artifacts/generatedJavaScriptSyntax";
import { ingestArtifactSource } from "../artifacts/ingestArtifactSource";
import { tryParseStructuredJson } from "../llm/llmParser";
import { prepareArtifactServices } from "../platform-runtime/prepareArtifactServices";
import { ExecutionLogger } from "../services/ExecutionLogger";
import { SnapshotThumbnailJob } from "../services/SnapshotThumbnailJob";
import { SystemNotifier } from "../services/SystemNotifier";
import type { ProjectFormSettings } from "../../domain/entities/Project";
import type { CreatePreviewSnapshot } from "./CreatePreviewSnapshot";

export type RuntimePreviewSnapshot = PreviewSnapshot & { runtimePlan?: RuntimePlan };

export interface CommitArtifactVersionResult {
    /** AL-045 — false when the write matched its base and no version was added. */
    created: boolean;
    /** The version as the preview runtime needs it (forms compiled); the stored one is canonical. */
    snapshot: RuntimePreviewSnapshot;
}

/**
 * The preview runtime view of a stored version: canonical artifacts plus the configured forms.
 * Answered to the workspace with a `reference` runtime tag (modules and config, no code): the
 * browser fills it in when it builds the frame (buildPreviewDoc). A server-side renderer
 * (thumbnail) asks for `inline-preview`.
 */
export function withConfiguredFormRuntime(
    snapshot: PreviewSnapshot,
    settings: ProjectFormSettingsInput | undefined,
    delivery: AndyRuntimeDelivery = "reference",
): RuntimePreviewSnapshot {
    const prepared = prepareArtifactServices({
        artifacts: snapshot.artifacts,
        serviceManifest: snapshot.serviceManifest,
        formSettings: settings,
        delivery,
    });
    return {
        ...snapshot,
        artifacts: prepared.artifacts,
        runtimePlan: prepared.runtimePlan,
    };
}

export class CommitArtifactVersion {
    constructor(
        private readonly conversationRepository: ConversationRepository,
        private readonly projectRepository: ProjectRepository,
        private readonly previewSnapshotRepository: PreviewSnapshotRepository,
        private readonly createPreviewSnapshot: CreatePreviewSnapshot,
        /** Default form settings for the project's owner (forms are active as soon as one is declared). */
        private readonly defaultFormSettings: (userId: string) => Promise<ProjectFormSettings | null>,
        /**
         * Synopsis and tags of a project that has none, from its first run's brief
         * (recordFirstSiteMeta). Called after the version is stored, never awaited by the save.
         */
        private readonly recordSiteMeta?: (input: { projectId: string; userId: string; snapshotId: string }) => Promise<unknown>,
    ) { }

    async execute(input: {
        projectId: string;
        userId: string;
        /** Already validated against `createPreviewSnapshotSchema`. */
        request: CreatePreviewSnapshotInput;
        /** M1 — the parser split an oversized form step of this version's manifest. */
        manifestRepaired?: boolean;
    }): Promise<CommitArtifactVersionResult> {
        const { projectId, userId, request: body } = input;

        const conversation = await this.conversationRepository.findById(body.conversationId, projectId);
        if (!conversation) {
            throw new HttpError("Conversation not found", {
                statusCode: 404,
                code: "CONVERSATION_NOT_FOUND",
                userMessage: "Conversation not found",
            });
        }

        // If rawLlmResponse is provided, let the backend be the authority on parsing.
        // Re-parse and override artifacts + structuredParseValid if the parse succeeds.
        // IMPORTANT: only override when the raw response contains non-empty html.
        // In focused-patch mode the LLM emits artifacts.html="" (only focusPatch
        // is populated); the server already merged the patch and returned the full
        // HTML to the client, which passes it back here as body.artifacts.html.
        // Overriding with empty html would corrupt the stored snapshot.
        let artifacts = body.artifacts;
        let structuredParseValid = body.metadata?.structuredParseValid ?? false;

        if (body.rawLlmResponse && !artifacts.html.trim()) {
            const parsed = tryParseStructuredJson(body.rawLlmResponse);
            if (parsed.parseValid && parsed.structured && parsed.structured.artifacts.html) {
                artifacts = {
                    html: parsed.structured.artifacts.html,
                    css: parsed.structured.artifacts.css,
                    js: parsed.structured.artifacts.js,
                };
                structuredParseValid = true;
            }
        }

        // The one ingress of a source (ingestArtifactSource): platform delivery removed, known
        // defects repaired, normalised, stable ids. Every input path arrives here (AL-047).
        if (artifacts.html) {
            const ingested = ingestArtifactSource(artifacts);
            if (ingested.repairs.length > 0) {
                ExecutionLogger.instance.emit({
                    projectId,
                    conversationId: body.conversationId,
                    domain: "snapshot",
                    eventType: "artifact_repaired",
                    level: "info",
                    status: "success",
                    metadata: { repairs: ingested.repairs },
                });
            }
            const removed = ingested.deliveryRemoved;
            if (removed.runtime || removed.forms.length > 0 || removed.legal || removed.formCss) {
                // A delivered page arrived where a source was expected: healed, and said.
                ExecutionLogger.instance.emit({
                    projectId,
                    conversationId: body.conversationId,
                    domain: "snapshot",
                    eventType: "artifact_delivery_removed",
                    level: "warn",
                    status: "success",
                    metadata: { ...ingested.deliveryRemoved, finishReason: body.metadata?.finishReason },
                });
            }
            artifacts = ingested.artifacts;
        }

        const project = await this.projectRepository.findByIdForUser(projectId, userId);
        const inheritedManifest = body.parentSnapshotId
            ? (await this.previewSnapshotRepository.findById(projectId, body.parentSnapshotId))?.serviceManifest
            : undefined;
        const formSettings = await this.activateFormsIfDeclared(projectId, userId, project?.serviceConfig?.forms, body.serviceManifest ?? inheritedManifest);
        // Validate and prepare the response/thumbnail view, but persist only canonical LLM
        // artifacts. Runtime settings can then change without regenerating or mutating the
        // immutable snapshot.
        if (body.activate) assertGeneratedJavaScriptSyntax(artifacts.js);
        const compiledForms = prepareArtifactServices({
            artifacts,
            serviceManifest: body.serviceManifest ?? inheritedManifest,
            formSettings,
            delivery: "inline-preview",
        });
        const runtimeArtifacts = compiledForms.artifacts;
        const readView = prepareArtifactServices({
            artifacts,
            serviceManifest: body.serviceManifest ?? inheritedManifest,
            formSettings,
            delivery: "reference",
        });

        const { snapshot, created, baseVerification, scanError } = await this.createPreviewSnapshot.execute({
            projectId,
            conversationId: body.conversationId,
            sourceMessageId: body.sourceMessageId,
            parentSnapshotId: body.parentSnapshotId,
            // AL-040 — forwarded verbatim; the use case is where the claim is checked.
            baseContentHash: body.baseContentHash,
            artifacts,
            serviceManifest: body.serviceManifest,
            focusContext: body.focusContext,
            metadata: body.metadata ? { ...body.metadata, structuredParseValid } : undefined,
            activate: body.activate,
            profileContext: { presetId: project?.presetId, manifestRepaired: input.manifestRepaired },
        });

        // ── Execution log (fire-and-forget) ──────────────────────────
        if (scanError) {
            ExecutionLogger.instance.emit({
                projectId,
                conversationId: body.conversationId,
                snapshotId: snapshot.id,
                domain: "snapshot",
                eventType: "artifact_scan_failed",
                level: "error",
                status: "failure",
                metadata: { snapshotId: snapshot.id, message: scanError },
            });
        }
        if (baseVerification === "unverifiable") {
            // AL-041 — accepted without certification because the base predates AL-039. Rare and
            // shrinking, but the one case where the guarantee does not hold, so it has to be
            // findable rather than silent.
            ExecutionLogger.instance.emit({
                projectId,
                conversationId: body.conversationId,
                snapshotId: body.parentSnapshotId,
                domain: "snapshot",
                eventType: "artifact_base_unverifiable",
                level: "warn",
                status: "success",
                metadata: {
                    baseSnapshotId: body.parentSnapshotId,
                    declaredContentHash: body.baseContentHash,
                    reason: "base carries no stored contentHash",
                },
            });
        }
        ExecutionLogger.instance.emit({
            projectId,
            conversationId: body.conversationId,
            snapshotId: snapshot.id,
            domain: "snapshot",
            eventType: created ? "snapshot_created" : "snapshot_noop_skipped",
            level: "info",
            status: "success",
            metadata: {
                snapshotId: snapshot.id,
                parentSnapshotId: body.parentSnapshotId,
                sourceMessageId: body.sourceMessageId,
                activated: body.activate,
                // AL-045 — false means the base was returned unchanged, no version added.
                created,
                contentHash: snapshot.metadata?.contentHash,
                htmlBytes: artifacts.html?.length ?? 0,
                finishReason: body.metadata?.finishReason,
                model: body.metadata?.model,
                provider: body.metadata?.provider,
                structuredParseValid,
                hasFocusContext: Boolean(body.focusContext),
                mediaResolutionTraceIds: snapshot.metadata?.mediaResolution?.traceIds,
                mediaResolutionAssetIds: snapshot.metadata?.mediaResolution?.assetIds,
                mediaResolutionMediaKeys: snapshot.metadata?.mediaResolution?.mediaKeys,
                mediaResolutionDegraded: snapshot.metadata?.mediaResolution?.degraded,
                mediaResolutionResolvedCount: snapshot.metadata?.mediaResolution?.directives?.filter(
                    (directive) => directive.status === "resolved" || directive.status === "fallback_resolved",
                ).length ?? snapshot.metadata?.mediaResolution?.assetIds?.length ?? 0,
                mediaResolutionFailedCount: snapshot.metadata?.mediaResolution?.directives?.filter(
                    (directive) => directive.status === "unresolved",
                ).length ?? 0,
            },
        });
        // ── end execution log ─────────────────────────────────────────

        // ── Background thumbnail job (fire-and-forget) ────────────────
        if (body.activate && runtimeArtifacts.html && (created || !snapshot.thumbnailPath)) {
            SnapshotThumbnailJob.schedule(
                projectId,
                snapshot.id,
                runtimeArtifacts,
                this.previewSnapshotRepository,
            );
        }
        // ── end thumbnail job ─────────────────────────────────────────

        // Project synopsis and tags, once (ARCADE_LIBRARY_REVIEW.md §5): off the save path.
        if (created && this.recordSiteMeta && project && !project.siteMeta) {
            void this.recordSiteMeta({ projectId, userId, snapshotId: snapshot.id }).catch(() => undefined);
        }

        return {
            created,
            snapshot: created
                ? { ...snapshot, artifacts: readView.artifacts, runtimePlan: readView.runtimePlan }
                : withConfiguredFormRuntime(snapshot, formSettings),
        };
    }

    /**
     * A version that declares a form, on a project without form settings, turns forms on with the
     * platform defaults (capture, the account owner as controller). Without a valid default the
     * owner is told, and the form stays unconfigured — never a form that silently goes nowhere.
     */
    private async activateFormsIfDeclared(
        projectId: string,
        userId: string,
        current: ProjectFormSettings | undefined,
        manifest: { forms?: unknown[] } | undefined,
    ): Promise<ProjectFormSettings | undefined> {
        if (current || !manifest?.forms?.length) return current;
        const defaults = await this.defaultFormSettings(userId);
        if (!defaults) {
            SystemNotifier.instance.emit({
                projectId,
                userId,
                audience: "both",
                domain: "system",
                severity: "warning",
                title: "Modulo non attivato",
                message: "Il sito contiene un modulo, ma la piattaforma non ha potuto attivarlo da sola: configuralo nelle impostazioni del progetto (Moduli).",
                sourceEventType: "forms_default_unavailable",
                metadata: {},
            });
            return undefined;
        }
        const updated = await this.projectRepository.updateFormSettings(projectId, userId, defaults);
        return updated?.serviceConfig?.forms ?? defaults;
    }

}
