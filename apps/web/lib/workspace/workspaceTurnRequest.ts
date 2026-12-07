/**
 * The request of a workspace chat turn, built in one place for every page that writes in a
 * project's chat: the workspace itself and "Migliora questo gioco" in the Arcade
 * (ARCADE_LIBRARY_REVIEW.md §9). Both start the same background workspace turn
 * (BACKGROUND_RUNS.md §8): the server stores the answer and commits and activates the version, so
 * a turn started outside the workspace is found there, in the chat, as if written there.
 *
 * What only the workspace has (unsaved editor files, the focused element) is passed in; a page
 * without an editor leaves it out and the server evolves the version named by `artifactBase`.
 */
import type { CreateWorkspaceTurnRunInput } from "@andy-code-cat/contracts";
import type { LlmChatDefaults, LlmFocusContext, LlmProviderCatalogDto, MessageDto } from "@/lib/api";
import { addMessage, getLlmPromptConfig, getLlmProviders, getOrCreateProjectConversation, listPreviewSnapshots } from "@/lib/api";
import { startWorkspaceTurnRun } from "@/lib/api/backgroundRuns";

export type WorkspaceTurnRequest = CreateWorkspaceTurnRunInput["request"];

/** The workspace's chat defaults until the backend answers (GET /llm/prompt-config). */
export const FALLBACK_CHAT_DEFAULTS: LlmChatDefaults = {
    temperature: 0.4,
    pipelineRole: "dialogue",
    capability: "chat",
    historyMaxMessages: 12,
    historyMessageMaxChars: 2000,
    maxCompletionTokens: 8000,
    attachmentMaxFiles: 10,
    attachmentMaxTotalBytes: 100 * 1024 * 1024,
};

/**
 * A compact recent memory of the conversation: long conversations and full artifact payloads can
 * push the request over the provider/validation budget, so only a small recent window is kept
 * (smaller for a focused edit). Assistant turns are reduced to their structured summary.
 */
export function buildTurnHistory(
    messages: readonly MessageDto[],
    chatDefaults: Pick<LlmChatDefaults, "historyMaxMessages" | "historyMessageMaxChars">,
    focused = false,
): Array<{ role: "user" | "assistant"; content: string }> {
    const historyMaxMessages = Math.max(2, Math.min(chatDefaults.historyMaxMessages ?? 8, focused ? 6 : 8));
    const historyMessageMaxChars = Math.max(300, Math.min(chatDefaults.historyMessageMaxChars ?? 1200, focused ? 900 : 1200));
    return messages
        .filter((m): m is MessageDto & { role: "user" | "assistant" } => m.role === "user" || m.role === "assistant")
        .slice(-historyMaxMessages)
        .map((m) => {
            if (m.role === "assistant") {
                const s = m.metadata?.chatStructured;
                const compact = s ? [s.summary, ...(s.bullets ?? [])].filter(Boolean).join(" | ") : m.content;
                return { role: "assistant" as const, content: compact.trim().slice(0, historyMessageMaxChars) };
            }
            return { role: "user" as const, content: m.content.trim().slice(0, historyMessageMaxChars) };
        })
        .filter((m) => m.content.length > 0);
}

export interface WorkspaceTurnRequestInput {
    message: string;
    conversationId: string;
    /** The conversation before this message (the message itself is not history). */
    previousMessages: readonly MessageDto[];
    chatDefaults: LlmChatDefaults;
    provider?: string;
    model?: string;
    uiLanguage?: string;
    /** The version this turn evolves, with the hash the client received for it (AL-040/042). */
    artifactBase?: { parentSnapshotId: string; baseContentHash?: string };
    assetIds?: string[];
    currentArtifacts?: WorkspaceTurnRequest["currentArtifacts"];
    focusContext?: LlmFocusContext;
    pipelineRunId?: string;
    /** A focused edit keeps a shorter history. */
    focused?: boolean;
}

export function buildWorkspaceTurnRequest(input: WorkspaceTurnRequestInput): WorkspaceTurnRequest {
    return {
        message: input.message,
        assetIds: input.assetIds && input.assetIds.length > 0 ? input.assetIds : undefined,
        provider: input.provider || undefined,
        model: input.model || undefined,
        capability: input.chatDefaults.capability,
        pipelineRole: input.chatDefaults.pipelineRole,
        temperature: input.chatDefaults.temperature,
        // Fallback source for Layer L when the project has no persisted output language; the
        // backend still prioritises project.outputLanguage over this.
        uiLanguage: input.uiLanguage || undefined,
        history: buildTurnHistory(input.previousMessages, input.chatDefaults, input.focused),
        currentArtifacts: input.currentArtifacts,
        focusContext: input.focusContext,
        pipelineRunId: input.pipelineRunId || undefined,
        conversationId: input.conversationId,
        artifactBase: input.artifactBase,
    };
}

/** The model the workspace chat starts with: the active provider's dialogue default. */
export function defaultChatModel(providers: readonly LlmProviderCatalogDto[], activeProvider?: string): { provider: string; model: string } | null {
    const active = providers.filter((p) => p.isActive);
    const provider = active.find((p) => p.provider === activeProvider) ?? active[0];
    if (!provider) return null;
    const model =
        provider.models.find((m) => m.isActive && m.isDefault && m.role === "dialogue") ??
        provider.models.find((m) => m.isActive && m.isDefault) ??
        provider.models.find((m) => m.isActive);
    return { provider: provider.provider, model: model?.id ?? "" };
}

/**
 * Writes `message` in the project's chat and starts the background turn that answers it, from a
 * page without the workspace open. Same calls as the workspace: the message is stored first, the
 * turn evolves the project's active version, with the chat's own defaults and model.
 */
export async function startProjectChatTurn(token: string, projectId: string, message: string, options: { uiLanguage?: string } = {}) {
    const [{ conversation }, { config }, catalog, { snapshots, activeSnapshotId }] = await Promise.all([
        getOrCreateProjectConversation(token, projectId),
        getLlmPromptConfig(token, projectId),
        getLlmProviders(token),
        listPreviewSnapshots(token, projectId),
    ]);
    const base = snapshots.find((snapshot) => snapshot.id === activeSnapshotId) ?? snapshots.find((snapshot) => snapshot.isActive);
    const model = defaultChatModel(catalog.providers, catalog.activeProvider);
    const { message: stored } = await addMessage(token, projectId, conversation.id, { role: "user", content: message });
    const request = buildWorkspaceTurnRequest({
        message,
        conversationId: conversation.id,
        previousMessages: conversation.messages,
        chatDefaults: config.chatDefaults ?? FALLBACK_CHAT_DEFAULTS,
        provider: model?.provider,
        model: model?.model,
        uiLanguage: options.uiLanguage,
        artifactBase: base ? { parentSnapshotId: base.id, baseContentHash: base.metadata?.contentHash } : undefined,
    });
    return startWorkspaceTurnRun(token, projectId, { request, userMessageId: stored.id });
}
