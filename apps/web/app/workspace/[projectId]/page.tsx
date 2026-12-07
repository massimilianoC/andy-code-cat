"use client";

import React from "react";
import { rememberOpenProject } from "@/lib/returnToProject";
import { useTranslation } from "react-i18next";
import dynamic from "next/dynamic";
import { useRouter, useParams, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useCallback, useMemo } from "react";
import {
    getOrCreateProjectConversation,
    getConversation,
    addMessage,
    llmChatPreview,
    getLlmProviders,
    logBackgroundTask,
    getLlmPromptConfig,
    setLlmPromptConfig,
    streamOptimizePrompt,
    getPromptUsageSummary,
    getPipelineRun,
    listPreviewSnapshots,
    createPreviewSnapshot,
    activatePreviewSnapshot,
    deletePreviewSnapshot,
    createWysiwygEditSession,
    saveWysiwygEditState,
    commitWysiwygSession,
    type WysiwygEditOp,
    ApiError,
    getProject,
    getPresets,
    listProjects,
    type Project,
    type ConversationDetail,
    type ProjectPreset,
    type MessageDto,
    type OptimizePromptResult,
    type PreviewSnapshot,
    type LlmProviderCatalogDto,
    type LlmFocusContext,
    type LlmChatDefaults,
    listProjectAssets,
    getProjectAiAnalytics,
    generateProjectImage,
    getStockImageProviderStatus,
    regenerateMediaByKey,
    regenerateStockProjectImage,
    suggestProjectImageIdea,
    downloadProjectAssetDataUrl,
    getPublicAssetUrl,
    type ProjectAssetDto,
    type AiUsageAnalyticsDto,
    type SuggestProjectImageIdeaResult,
    type StockImageProviderStatus,
} from "../../../lib/api";
import { ARTIFACT_BASE_STALE, MODEL_NOT_AVAILABLE, type CreatePreviewSnapshotRequest } from "@andy-code-cat/contracts";
import { getToken } from "../../../lib/token-store";
import { useNotifications } from "../../../lib/notifications";
import { getProjectCostSummary } from "../../../lib/api/cost";
import { saveThumbnail, savePromptExcerpt, incrementSnapCount } from "../../../lib/thumbnail";
import { ProjectHubDialog } from "@/components/projectHub/ProjectHubDialog";
import { MediaPickerDialog } from "@/components/projectHub/MediaPickerDialog";
import { formatHubParam, parseHubParam, type HubLocation } from "@/components/projectHub/projectHubNav";
import MediaInspectorPanel from "../../../components/MediaInspectorPanel";
import { LlmProviderErrorDialog, type LlmProviderErrorDialogState } from "../../../components/LlmProviderErrorDialog";
import { MediaGrid, type MediaItem } from "@/components/media";
import { ExportZipDialog } from "@/components/exports/ExportZipDialog";
import { SiteDataApprovalDialog } from "@/components/siteData/SiteDataApprovalDialog";
import type { BackgroundRunDto } from "@andy-code-cat/contracts";
import {
    cancelBackgroundRun,
    getActiveWorkspaceTurn,
    getBackgroundRun,
    getBackgroundRunResult,
    startWorkspaceTurnRun,
} from "../../../lib/api/backgroundRuns";
import {
    BackgroundTurnError,
    BackgroundTurnResultGone,
    followBackgroundTurn,
    runWorkspaceTurn,
    type BackgroundTurnApi,
} from "../../../lib/workspace/backgroundTurn";
import { ChevronDown, Columns2, FileText, ImageIcon, Loader2, Mic, Paperclip, RefreshCw, Settings, Square, X, Sparkles } from "lucide-react";
import { uploadProjectAsset, getProjectAsset, updateProjectAsset } from "../../../lib/api/assets";
import { useSpeechDictation } from "@/hooks/useSpeechDictation";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import ContextTooLargeDialog from "@/components/llm/ContextTooLargeDialog";
import UnsavedEditorDialog from "@/components/workspace/UnsavedEditorDialog";
import { hasUnsavedEditorChanges, planForUnsavedChoice, type UnsavedEditorChoice } from "@/lib/workspace/unsavedEditor";
import { readContextTooLarge, type ContextTooLarge } from "@/lib/workspace/contextFit";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { DisclosurePanel } from "@/components/ui/disclosure-panel";
import { buildPreviewDoc } from "@/lib/preview/buildPreviewDoc";
import { ProviderModelPicker } from "@/components/llm/ProviderModelPicker";
import { SessionInspectorPanel } from "@/components/workspace/inspector/SessionInspectorPanel";
import { WorkspaceHeader } from "../../../components/workspace/WorkspaceHeader";
import { DidacticPanel } from "../../../components/didactic/DidacticPanel";
import { PreviewViewportSelector, viewportDimensions, viewportWidth } from "../../../components/workspace/PreviewViewportSelector";
import type { PreviewViewport } from "../../../components/workspace/PreviewViewportSelector";
import { SnapshotHistoryPanel } from "../../../components/workspace/SnapshotHistoryPanel";
import { DualView } from "../../../components/workspace/DualView";
import { PF_INSPECT_SCRIPT, PF_EDIT_SCRIPT } from "./iframe-scripts";
import { WorkspaceLayoutProvider, useWorkspaceLayout } from "../contexts/WorkspaceLayoutContext";
import { usePublish } from "../features/header/usePublish";
import { useSiteDataPreview } from "../features/preview/useSiteDataPreview";
import { WORKSPACE_APPROVE_DATA_PARAM } from "@andy-code-cat/contracts";
import { ownerSiteLink } from "../features/header/publishUrl";
import {
    clipIdentifier,
    estimateTokens,
    formatCostEur,
    formatDuration,
    getMediaFailedCount,
    getMediaResolvedCount,
    getMessageOutcomeSummary,
    parseChatFromContent,
    type MessageMediaResolutionView,
} from "../features/chat/messageUtils";
import {
    appendPromptSegment,
    extractMediaKeyFromSelectedElement,
    getElementTargetType,
    inferStockImageQuery,
    isFocusContextValidationError,
    sanitizeMediaElementPayload,
    sanitizeRuntimeMediaUrl,
    sanitizeSelectedElementForFocus,
    type SelectedFocusElement,
} from "../features/focus/focusUtils";
import {
    parseProtectedAssetDownloadUrl,
    resolvePreviewAssetUrls,
    reversePreviewAssetReplacements,
} from "../features/preview/resolvePreviewAssetUrls";
import { buildVersionIndex } from "../features/versions/versionNumbering";
import { useVersionActions } from "../features/versions/useVersionActions";
import { useUiBeta } from "@/lib/uiBeta";
import { AppBar } from "@/components/shell/AppBar";
import { topTemplates } from "@/components/shell/topTemplates";
import type { SearchEntry } from "@/components/shell/searchEntries";
import { LeaveGuardDialog } from "@/components/workspace-v2/LeaveGuardDialog";
import { WorkspaceBar } from "@/components/workspace-v2/WorkspaceBar";
import { PublishMenu } from "@/components/workspace-v2/PublishMenu";
import { ViewportSwitch } from "@/components/workspace-v2/ViewportSwitch";
import { MobilePaneSwitch, type MobilePane } from "@/components/workspace-v2/MobilePaneSwitch";
import { WorkspaceRail, type SidePanel } from "@/components/workspace-v2/WorkspaceRail";
import { VersionsPanel } from "@/components/workspace-v2/VersionsPanel";
import { PreviewFrameBar, type CodeTab, type PreviewTabKey } from "@/components/workspace-v2/PreviewFrameBar";
import { PreviewDock, type CanvasMode } from "@/components/workspace-v2/PreviewDock";
import { CODE_LAYOUT_DEFAULT, CODE_LAYOUT_STORAGE_KEY, currentCodeLayout, parseCodeLayout, splitOrientation, type CodeLayout } from "@/components/workspace-v2/codeLayout";
import { ComposerModelChip } from "@/components/workspace-v2/ComposerModelChip";
import { OpenSiteButton } from "@/components/workspace-v2/OpenSiteButton";
import { clearSession, getRoles } from "@/lib/token-store";

const MonacoEditor = dynamic(() => import("@monaco-editor/react"), {
    ssr: false,
});





type BrowserSpeechRecognitionResult = {
    isFinal: boolean;
    0: { transcript: string };
};

type BrowserSpeechRecognitionEvent = Event & {
    resultIndex: number;
    results: ArrayLike<BrowserSpeechRecognitionResult>;
};

type ChatAttachedFile = {
    id: string;
    name: string;
    mimeType: string;
    fileSize?: number;
};

type PipelineModelOverrideState = {
    provider: string;
    model: string;
    applied: boolean;
};

type BrowserSpeechRecognitionErrorEvent = Event & {
    error?: string;
};

type BrowserSpeechRecognition = {
    continuous: boolean;
    interimResults: boolean;
    lang: string;
    onstart: (() => void) | null;
    onend: (() => void) | null;
    onerror: ((event: BrowserSpeechRecognitionErrorEvent) => void) | null;
    onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
    start: () => void;
    stop: () => void;
    abort: () => void;
};

type BrowserSpeechRecognitionConstructor = new () => BrowserSpeechRecognition;

declare global {
    interface Window {
        SpeechRecognition?: BrowserSpeechRecognitionConstructor;
        webkitSpeechRecognition?: BrowserSpeechRecognitionConstructor;
    }
}

function getStringDetail(details: unknown, key: string): string | undefined {
    if (!details || typeof details !== "object") return undefined;
    const value = (details as Record<string, unknown>)[key];
    return typeof value === "string" ? value : undefined;
}

/**
 * WP1 step 1 (SESSION_TRACING_EXECUTION_PLAN.md (retired)) — the single place that decides
 * what an assistant message looks like at the moment it is allowed to enter `activeConv` state.
 * Exported as a pure function (no closures over component state) so the ordering guarantee this
 * step establishes — a message never reaches state ahead of the PreviewSnapshot it produced —
 * is testable without rendering the page.
 *
 * `snapshot` is `null`/`undefined` in the legitimate cases where this turn produced no
 * snapshot at all (plain chat reply, parse error, an unapplied focus patch, or a stale-base
 * refusal). handleSend calls this exactly once per turn, only once the snapshot commit (or the
 * decision that none applies) has already settled — never before. That is what closes the
 * window `metadata.generatedArtifacts` used to paper over: there is no intermediate render
 * where a message exists in state pointing at one artifact while a snapshot committed
 * moments later disagrees with it.
 *
 * Not exported: Next.js's route typing (`.next/types/app/.../page.ts`) requires a page module
 * to export only what App Router recognizes (the default component, `metadata`, etc.) — any
 * other named export fails `next build`'s generated type check. Kept top-level (rather than a
 * closure inside WorkspacePageContent) purely so it stays free of component state, which is
 * what makes it possible to reason about — and test — in isolation.
 */
function buildAssistantMessageForConv(
    message: MessageDto,
    snapshot?: Pick<PreviewSnapshot, "id"> & { metadata?: { mediaResolution?: NonNullable<MessageDto["metadata"]>["mediaResolution"] } } | null
): MessageDto {
    if (!snapshot) return message;
    return {
        ...message,
        metadata: {
            ...(message.metadata ?? {}),
            snapshotId: snapshot.id,
            mediaResolution: snapshot.metadata?.mediaResolution,
        },
    };
}

function WorkspacePageContent() {
    const { t, i18n } = useTranslation();
    const router = useRouter();
    const params = useParams();
    const searchParams = useSearchParams();
    const projectId = Array.isArray(params.projectId) ? params.projectId[0] : params.projectId;
    // The dashboard brings this project's card back into view when the user returns to it.
    useEffect(() => { if (projectId) rememberOpenProject(projectId); }, [projectId]);

    const { add: addNotification, update: updateNotification, notifications: allNotifications } = useNotifications();

    const [token, setToken] = useState<string | null>(null);
    const [checkingAuth, setCheckingAuth] = useState(true);

    const [activeConv, setActiveConv] = useState<ConversationDetail | null>(null);
    const [activeConvId, setActiveConvId] = useState<string | null>(null);
    const [conversationLoading, setConversationLoading] = useState(true);

    const [projectName, setProjectName] = useState("");
    // Media picker of the edit mode (pick an asset for the selected element). Project settings,
    // media management and data live in the PROGETTO tab (docs/specs/PROJECT_HUB_SPEC.md).
    const [mediaPickerOpen, setMediaPickerOpen] = useState(false);
    const [projectPresetId, setProjectPresetId] = useState<string | undefined>(undefined);
    const [presetCatalog, setPresetCatalog] = useState<ProjectPreset[]>([]);

    const [prompt, setPrompt] = useState("");
    /** True once a recovered prompt has been loaded, so the composer can say why it is prefilled. */
    const [recoveryResumePending, setRecoveryResumePending] = useState(false);

    /**
     * A generation that broke in Vibe hands its recovered context over through sessionStorage
     * (docs/specs/INTERRUPTED_RUN_RECOVERY.md §3). Reading it here is what makes "riprendi in
     * project mode" continue the model's own reasoning instead of restarting it — without this the
     * navigation lands the user in the workspace and nothing happens, which is worse than not
     * offering the recovery at all.
     *
     * The key is removed BEFORE the prompt is placed, so a page reload cannot replay a resumption
     * the user already took.
     */
    useEffect(() => {
        if (!projectId) return;
        try {
            const key = `recovery_resume_${projectId}`;
            const resumePrompt = sessionStorage.getItem(key);
            if (!resumePrompt) return;
            sessionStorage.removeItem(key);
            setPrompt(resumePrompt);
            setRecoveryResumePending(true);
        } catch {
            // sessionStorage unavailable — the user still lands here with their project, and can
            // retry by hand. Degraded, not broken.
        }
    }, [projectId]);

    const [optimizingPrompt, setOptimizingPrompt] = useState(false);
    const [activeOperation, setActiveOperation] = useState<"chat" | "prompt-optimizer" | null>(null);
    const [promptRestoreValue, setPromptRestoreValue] = useState<string | null>(null);
    const [promptOpsSummary, setPromptOpsSummary] = useState({ totalCost: 0, totalTokens: 0, runs: 0 });
    const [sending, setSending] = useState(false);
    const [attachingFile, setAttachingFile] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [llmErrorDialog, setLlmErrorDialog] = useState<LlmProviderErrorDialogState | null>(null);
    const [promptConfigVersion, setPromptConfigVersion] = useState<string>("v1");
    // Chat defaults are driven by the backend (GET /llm/prompt-config).
    // Clients must never hardcode these values — always use what the backend returns.
    const [chatDefaults, setChatDefaults] = useState<LlmChatDefaults>({
        temperature: 0.4,
        pipelineRole: "dialogue",
        capability: "chat",
        historyMaxMessages: 12,
        historyMessageMaxChars: 2000,
        maxCompletionTokens: 8000,
        attachmentMaxFiles: 10,
        attachmentMaxTotalBytes: 100 * 1024 * 1024,
    });
    const maxChatAttachments = Math.max(1, chatDefaults.attachmentMaxFiles ?? 10);
    const [thinkingText, setThinkingText] = useState("");
    const [draftAnswer, setDraftAnswer] = useState("");
    const [streamPromptTokens, setStreamPromptTokens] = useState(0);
    /** Characters the worker has generated so far for the turn in flight (the preview shows only the tail). */
    const [turnGeneratedChars, setTurnGeneratedChars] = useState(0);
    const [streamUsageTokens, setStreamUsageTokens] = useState<{
        promptTokens: number;
        completionTokens: number;
        totalTokens: number;
    } | null>(null);
    const [providersCatalog, setProvidersCatalog] = useState<LlmProviderCatalogDto[]>([]);
    const [selectedProvider, setSelectedProvider] = useState<string>("");
    const [selectedModel, setSelectedModel] = useState<string>("");
    // A follow-up refused because the whole version does not fit the model's context: the message
    // to resend and the numbers the model picker needs (FOCUSED_EDIT_SPEC.md "Whole-version context").
    const [contextRefusal, setContextRefusal] = useState<(ContextTooLarge & { content: string }) | null>(null);
    // A chat turn held because the code editor has unsaved changes the turn would leave out.
    const [unsavedEditorHeld, setUnsavedEditorHeld] = useState(false);
    const [savingEditorForSend, setSavingEditorForSend] = useState(false);
    const [pipelineModelOverride, setPipelineModelOverride] = useState<PipelineModelOverrideState | null>(() => {
        const provider = searchParams?.get("preferredProvider") ?? "";
        const model = searchParams?.get("preferredModel") ?? "";
        return provider || model ? { provider, model, applied: false } : null;
    });
    // Set when a requested/preferred provider or model (from a Zero Effort / Vibe pipeline
    // handoff) could not be resolved against the hydrated catalog and the workspace silently
    // fell through to a different model. Surfaced via a notification only — it never changes
    // which model actually gets used.
    const [modelFallbackNotice, setModelFallbackNotice] = useState<{
        requestedProvider: string;
        requestedModel: string;
        actualProvider: string;
        actualModel: string;
    } | null>(null);
    const imageModelOptions = React.useMemo(() => {
        const imageProviders = providersCatalog.filter((provider) =>
            provider.models.some((model) => model.isActive && model.capabilities.includes("image_generation")),
        );

        return imageProviders.flatMap((provider) => provider.models
            .filter((model) => model.isActive && model.capabilities.includes("image_generation"))
            .map((model) => ({
                id: model.id,
                label: `${model.displayName ?? model.id}${model.priceTier ? ` · ${model.priceTier}` : ""}`,
                provider: provider.provider,
                providerLabel: provider.provider,
            })));
    }, [providersCatalog]);
    const presetRecommendationAppliedRef = useRef<string | null>(null);
    // Preferred provider/model passed as URL params from Guided Mode / Vibe pipeline redirects.
    // Read once on mount so they survive the router.replace that clears autoPrompt.
    const preferredProviderRef = useRef(searchParams?.get("preferredProvider") ?? "");
    const preferredModelRef = useRef(searchParams?.get("preferredModel") ?? "");
    // I15 of the SSOT program — server-owned run handoff. When present, the workspace re-derives
    // the auto-send prompt from PipelineRun.canonicalBrief (not client storage) and the locked
    // modelLock.effective becomes the preferred provider/model (mutated into the refs above once
    // the run loads — see the mount effect below), instead of URL-param hints that can silently
    // fall back to the wrong model.
    const pipelineRunIdRef = useRef(searchParams?.get("pipelineRunId") ?? "");
    const [preferredModelResolutionComplete, setPreferredModelResolutionComplete] = useState(
        () => !preferredProviderRef.current && !preferredModelRef.current && !pipelineRunIdRef.current,
    );
    // Track whether we arrived from the Guided Mode / Vibe pipeline.
    // True when a sessionStorage handoff key exists for the conv param (new path),
    // when an autoPrompt URL param is present (legacy/fallback path), or when a
    // server-owned pipelineRunId handoff is present (I15).
    const fromGuidedRef = useRef(!!(searchParams?.get("conv") && (
        typeof sessionStorage !== "undefined"
            ? !!sessionStorage.getItem(`pipeline_handoff_${searchParams.get("conv")}`)
            : false
    ) || searchParams?.get("autoPrompt") || pipelineRunIdRef.current));
    const projectAssetsBootstrappedRef = useRef(false);
    // voiceListening, voiceSupported, voiceError are provided by useSpeechDictation below
    const [chatAttachedFiles, setChatAttachedFiles] = useState<ChatAttachedFile[]>([]);
    const [isDragOverChat, setIsDragOverChat] = useState(false);
    const chatFileInputRef = useRef<HTMLInputElement>(null);
    const [pendingEnrichmentPolling, setPendingEnrichmentPolling] = useState<string[]>([]);
    const [imageSuggestions, setImageSuggestions] = useState<{ assetId: string; name: string; suggestion: "logo" | "background" | "icon"; dismissed: boolean }[]>([]);
    // When coming from the Guided Mode flow the brief is already structured — skip auto-optimize
    // for that one automated handoff only. After the first generated artifact is saved, restore
    // the workspace default so future prompts are optimized unless the user turns it off.
    const autoOptimizeSuppressedByHandoffRef = useRef(searchParams?.get("skipAutoOptimize") === "1");
    const [autoOptimize, setAutoOptimize] = useState(() => !autoOptimizeSuppressedByHandoffRef.current);

    const {
        leftWidth, setLeftWidth,
        isDragging, setIsDragging,
        chatVSplit, setChatVSplit, chatVSplitRef,
        isDraggingVChat, setIsDraggingVChat, chatBodyRef,
        previewViewport, setPreviewViewport,
        previewTab, setPreviewTab,
        workMode, setWorkMode,
        splitMode, setSplitMode,
    } = useWorkspaceLayout();

    // ── Project Hub: a dialog (owner, 2026-12-01 — the inline tab complicated the workspace). Its tab
    // and sub-tab live in `?hub=` while it is open, so a view can be linked.
    const [hubLocation, setHubLocation] = useState<HubLocation>(() => parseHubParam(searchParams?.get("hub")));
    const [hubOpen, setHubOpen] = useState(() => Boolean(searchParams?.get("hub")));
    // New interface (UI beta): the hub opens with the sidebar layout; costs live in its Costi section.
    const [uiBeta] = useUiBeta();
    // New interface: where the code opens (below / side / full), remembered — see chooseCodeLayout.
    const [preferredCodeLayout, setPreferredCodeLayout] = useState<CodeLayout>(CODE_LAYOUT_DEFAULT);
    useEffect(() => {
        try { setPreferredCodeLayout(parseCodeLayout(window.localStorage.getItem(CODE_LAYOUT_STORAGE_KEY))); } catch { /* keep the default */ }
    }, []);
    // New interface: the global bar needs the user's projects (search, top templates), and every
    // exit asks first when the editor holds changes not saved as a version.
    const [barProjects, setBarProjects] = useState<Project[]>([]);
    const [leaveTo, setLeaveTo] = useState<(() => void) | null>(null);
    const [savingBeforeLeave, setSavingBeforeLeave] = useState(false);
    // Phone (< md): one pane at a time, chosen with the switch under the workspace bar.
    const [mobilePane, setMobilePane] = useState<"chat" | "preview">("chat");
    // New interface: the rail chooses the side panel (Impara = didactic work mode) and can fold it.
    const [sidePanel, setSidePanel] = useState<"chat" | "versions">("chat");
    const [sideCollapsed, setSideCollapsed] = useState(false);
    const [publishMenuOpen, setPublishMenuOpen] = useState(false);
    useEffect(() => {
        if (!uiBeta) return;
        const tok = getToken();
        if (!tok) return;
        let live = true;
        listProjects(tok).then((res) => { if (live) setBarProjects(res.projects); }).catch(() => undefined);
        return () => { live = false; };
    }, [uiBeta]);
    const writeHubParam = useCallback((location: HubLocation | null) => {
        if (typeof window === "undefined") return;
        const params = new URLSearchParams(window.location.search);
        if (location) params.set("hub", formatHubParam(location));
        else params.delete("hub");
        const query = params.toString();
        window.history.replaceState(window.history.state, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
    }, []);
    const navigateHub = useCallback((location: HubLocation) => {
        setHubLocation(location);
        writeHubParam(location);
    }, [writeHubParam]);
    const openProjectHub = useCallback((location: HubLocation) => {
        setHubOpen(true);
        navigateHub(location);
    }, [navigateHub]);
    const closeProjectHub = useCallback(() => {
        setHubOpen(false);
        writeHubParam(null);
    }, [writeHubParam]);
    const [promptTemplate, setPromptTemplate] = useState("");
    const [promptEnabled, setPromptEnabled] = useState(true);
    const [isSavingPrompt, setIsSavingPrompt] = useState(false);
    const [previewSnapshots, setPreviewSnapshots] = useState<PreviewSnapshot[]>([]);
    const [selectedBackendSnapshotId, setSelectedBackendSnapshotId] = useState<string | null>(null);
    const [loadingSnapshots, setLoadingSnapshots] = useState(false);
    const selectedBackendSnapshotIdRef = useRef<string | null>(null);
    const [editorHtml, setEditorHtml] = useState("");
    const [editorCss, setEditorCss] = useState("");
    const [editorJs, setEditorJs] = useState("");
    const editorHtmlRef = useRef("");
    const editorCssRef = useRef("");
    const editorJsRef = useRef("");
    const [editorSelectionLabel, setEditorSelectionLabel] = useState<string>("");
    const [inspectMode, setInspectMode] = useState(false);
    const [selectedElement, setSelectedElement] = useState<LlmFocusContext["selectedElement"] | null>(null);
    const [selectedElementSource, setSelectedElementSource] = useState<"inspect" | "edit-media" | null>(null);
    const [mediaToolsOpen, setMediaToolsOpen] = useState(false);
    const [mediaInspectorSection, setMediaInspectorSection] = useState<"gen-image" | "gallery">("gen-image");
    // EDIT-mode media asset list scanned from the live preview iframe
    const [editMediaList, setEditMediaList] = useState<MediaItem[]>([]);
    const [projectAssets, setProjectAssets] = useState<ProjectAssetDto[]>([]);
    const [loadingProjectAssets, setLoadingProjectAssets] = useState(false);
    const [assetScope, setAssetScope] = useState<"project" | "user">("project");
    const [mediaMode, setMediaMode] = useState<"foreground" | "background">("foreground");
    const [backgroundFit, setBackgroundFit] = useState<"cover" | "contain" | "auto">("cover");
    const [backgroundRepeat, setBackgroundRepeat] = useState<"no-repeat" | "repeat" | "repeat-x" | "repeat-y">("no-repeat");
    const [mediaOpacity, setMediaOpacity] = useState(1);
    const [mediaFilter, setMediaFilter] = useState("none");
    const [generatingMedia, setGeneratingMedia] = useState(false);
    const [suggestingMedia, setSuggestingMedia] = useState(false);
    const [mediaSuggestion, setMediaSuggestion] = useState<SuggestProjectImageIdeaResult | null>(null);
    const [stockProviderStatus, setStockProviderStatus] = useState<StockImageProviderStatus | null>(null);
    const [regeneratingStockImage, setRegeneratingStockImage] = useState(false);
    const stockRegenerationOffsetsRef = useRef<Record<string, number>>({});
    const [selectedImageModel, setSelectedImageModel] = useState("");
    const [selectedImageSize, setSelectedImageSize] = useState("1024x1024");
    const [selectedImageSteps, setSelectedImageSteps] = useState(4);
    const [projectAiAnalytics, setProjectAiAnalytics] = useState<AiUsageAnalyticsDto | null>(null);
    const [loadingAiAnalytics, setLoadingAiAnalytics] = useState(false);
    // DB-backed total for the project — includes didactic costs; refreshed on load and after each didactic op.
    const [projectDbCostEur, setProjectDbCostEur] = useState(0);
    const [codeEditorSelection, setCodeEditorSelection] = useState<LlmFocusContext["codeSelection"] | null>(null);
    const [previewAssetResolved, setPreviewAssetResolved] = useState<{
        sourceHtml: string;
        sourceCss: string;
        html: string;
        css: string;
        // AL-009 — original-URL -> data-URI map, kept so handleCommitEditVersion can reverse
        // the substitution before persisting what WYSIWYG reads back from the iframe DOM.
        replacements: Map<string, string>;
    } | null>(null);
    const iframeRef = useRef<HTMLIFrameElement>(null);
    const assetPreviewUrlCacheRef = useRef<Map<string, string>>(new Map());
    const resolveSidebarMediaSrc = useCallback(async (rawSrc: string): Promise<string> => {
        const trimmed = String(rawSrc ?? "").trim();
        if (!trimmed) return "";
        if (/^(data|blob):/i.test(trimmed)) return trimmed;
        if (!token) return trimmed;

        const parsed = parseProtectedAssetDownloadUrl(trimmed);
        if (!parsed) return trimmed;

        const cacheKey = `${parsed.projectId}:${parsed.assetId}`;
        const cached = assetPreviewUrlCacheRef.current.get(cacheKey);
        if (cached) return cached;

        try {
            const dataUrl = await downloadProjectAssetDataUrl(token, parsed.projectId, parsed.assetId);
            if (dataUrl) {
                assetPreviewUrlCacheRef.current.set(cacheKey, dataUrl);
                return dataUrl;
            }
        } catch {
            // Fall back to the original URL; the thumbnail component will handle any load failure gracefully.
        }

        return trimmed;
    }, [token]);
    const hasPreviewArtifacts = Boolean(editorHtml || editorCss || editorJs);
    const clearSelectedElement = useCallback(() => {
        setSelectedElement(null);
        setSelectedElementSource(null);
        setMediaSuggestion(null);
        setMediaToolsOpen(false);
    }, []);

    // ── WYSIWYG EDIT mode state ──────────────────────────────────────────────
    const [editMode, setEditMode] = useState(false);
    // ── Guided Mode auto-send ─────────────────────────────────────────────────
    // When redirected from the Guided Mode launch page, autoPrompt is passed as a
    // search param. We pre-fill the prompt and auto-trigger generation once the
    // conversation and providers are both ready.
    const autoPromptFiredRef = useRef(false);
    // The text the run handoff dropped into the composer. Kept so a refresh that finds the brief
    // already dispatched can clear the composer without touching anything the user typed.
    const handoffPromptRef = useRef<string | null>(null);
    const [autoPromptPending, setAutoPromptPending] = useState(false);
    const [editSessionId, setEditSessionId] = useState<string | null>(null);
    const [isSavingEditVersion, setIsSavingEditVersion] = useState(false);
    /** Modifica: a text was changed since edit mode turned on or the last save ("Salva come versione" stays off until then). */
    const [editDirty, setEditDirty] = useState(false);
    /** The version the open edit session was started from: when another version becomes current (an image applied), the session follows it. */
    const editSessionOriginRef = useRef<string | null>(null);
    /** New interface: what the last save did, shown above the dock (the notification panel is not visible in the workspace). */
    const [dockNotice, setDockNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
    const editAutosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const handleCommitEditVersionRef = useRef<(ops: WysiwygEditOp[]) => Promise<void>>(null as any);

    // Preview refresh feedback
    const [previewRefreshing, setPreviewRefreshing] = useState(false);
    const [exportDialogOpen, setExportDialogOpen] = useState(false);
    const [previewPending, setPreviewPending] = useState(false);
    // Watchdog: bumped when iframe fails to fire onLoad within timeout
    const [previewForceKey, setPreviewForceKey] = useState(0);
    const iframeLoadedRef = useRef(false);
    const {
        export: {
            state: exportState,
            error: exportError,
            run: handleExportLayer1,
        },
        capture: {
            state: captureState,
            dropdownOpen: captureDropdownOpen,
            dropdownRef: captureDropdownRef,
            toggleDropdown: toggleCaptureDropdown,
            run: handleCaptureSnapshot,
        },
        publish: {
            state: publishState,
            deployment: publishDeployment,
            url: publishUrl,
            copied: publishCopied,
            run: handlePublish,
            unpublish: handleUnpublish,
            copyLink: handleCopyPublishLink,
        },
        dataApproval,
        slug: {
            editMode: slugEditMode,
            input: slugInput,
            checkState: slugCheckState,
            saving: slugSaving,
            toggleEditor: toggleSlugEditor,
            updateInput: updateSlugInput,
            save: handleSlugSave,
            remove: handleSlugRemove,
            cancel: cancelSlugEdit,
        },
    } = usePublish({
        token,
        projectId,
        selectedBackendSnapshotId,
        previewSnapshots,
        addNotification,
        updateNotification,
    });

    useEffect(() => {
        if (!token) return;
        getPromptUsageSummary(token, projectId)
            .then((summary) => setPromptOpsSummary(summary))
            .catch(() => setPromptOpsSummary({ totalCost: 0, totalTokens: 0, runs: 0 }));
    }, [token, projectId]);

    const handleSavePromptConfig = useCallback(async () => {
        if (!token) return;
        setIsSavingPrompt(true);
        try {
            const r = await setLlmPromptConfig(token, projectId, {
                enabled: promptEnabled,
                responseFormatVersion: promptConfigVersion,
                prePromptTemplate: promptTemplate,
            });
            setPromptConfigVersion(r.config.responseFormatVersion);
            setPromptTemplate(r.config.prePromptTemplate);
            setPromptEnabled(r.config.enabled);
        } catch (err) {
            if (err instanceof ApiError && err.status === 401) {
                window.dispatchEvent(new CustomEvent("session-expired"));
            }
        } finally {
            setIsSavingPrompt(false);
        }
    }, [token, projectId, promptTemplate, promptEnabled, promptConfigVersion]);

    const messagesEndRef = useRef<HTMLDivElement>(null);
    const thinkingFlowRef = useRef<HTMLDivElement>(null);
    const draftBoxRef = useRef<HTMLDivElement>(null);
    const chatContainerRef = useRef<HTMLDivElement>(null);
    const abortControllerRef = useRef<AbortController | null>(null);
    const prevScrollTopRef = useRef(0);
    const [isUserScrolled, setIsUserScrolled] = useState(false);

    useEffect(() => {
        const t = getToken();
        if (!t) {
            router.replace("/login");
            return;
        }
        setToken(t);
        setCheckingAuth(false);

        // Load project name and preset
        void getProject(t, projectId).then((r) => {
            setProjectName(r.project.name);
            setProjectPresetId(r.project.presetId);
        }).catch(() => {});

        // Load preset catalog (public, no token needed)
        void getPresets().then((r) => setPresetCatalog(r.presets)).catch(() => {});

    }, [router]);

    const loadProjectConversation = useCallback(
        async (authToken: string) => {
            setConversationLoading(true);
            try {
                const convParam = searchParams?.get("conv");
                const res = convParam
                    ? await getConversation(authToken, projectId, convParam)
                    : await getOrCreateProjectConversation(authToken, projectId);
                setActiveConv(res.conversation);
                setActiveConvId(res.conversation.id);
            } catch (err) {
                setError(err instanceof ApiError ? String(err.message) : t("workspace.notifications.conversation.loadError"));
            } finally {
                setConversationLoading(false);
            }
        },
        [projectId, searchParams, t]
    );

    useEffect(() => {
        if (!token) return;
        void loadProjectConversation(token);
        void getLlmProviders(token)
            .then((r) => {
                const providers = r.providers.filter((p) => p.isActive);
                setProvidersCatalog(providers);

                const defaultProvider = providers.find((p) => p.provider === r.activeProvider) ?? providers[0];
                if (!defaultProvider) {
                    setSelectedProvider("");
                    setSelectedModel("");
                    return;
                }

                setSelectedProvider(defaultProvider.provider);
                const defaultModel =
                    defaultProvider.models.find((m) => m.isActive && m.isDefault && m.role === "dialogue") ??
                    defaultProvider.models.find((m) => m.isActive && m.isDefault) ??
                    defaultProvider.models.find((m) => m.isActive);
                setSelectedModel(defaultModel?.id ?? "");
            })
            .catch(() => {
                setProvidersCatalog([]);
            });
        void getLlmPromptConfig(token, projectId)
            .then((r) => {
                setPromptConfigVersion(r.config.responseFormatVersion);
                setPromptTemplate(r.config.prePromptTemplate);
                setPromptEnabled(r.config.enabled);
                if (r.config.chatDefaults) {
                    setChatDefaults(r.config.chatDefaults);
                }
            })
            .catch(() => undefined);
    }, [token, loadProjectConversation, projectId]);

    // ── I15: server-owned run handoff (PipelineRun.canonicalBrief, not client storage) ──
    // Takes priority over both legacy handoff paths below when a pipelineRunId is present —
    // it's only ever set by the new launch-workspace flow, which never also writes the legacy
    // sessionStorage/autoPrompt handoff for the same navigation.
    useEffect(() => {
        const runId = pipelineRunIdRef.current;
        if (!runId) return;
        const authToken = getToken();
        if (!authToken) return;
        let cancelled = false;
        void getPipelineRun(authToken, projectId, runId)
            .then(({ run }) => {
                if (cancelled) return;
                // The run's optimizationPolicy is authoritative — the workspace must not decide
                // this for itself. "skip" means the brief arriving here IS the optimized artifact
                // of the guided flow: re-optimizing it rewrites the very text whose contentHash
                // is frozen on the run, so what reaches the model stops matching the run's own
                // record of what was supposed to reach it.
                //
                // Written to the ref (not just state) because this runs inside an async .then():
                // the auto-send below reads it during the same tick and would otherwise still see
                // the mount-time default of "optimize".
                if (run.optimizationPolicy === "skip") {
                    autoOptimizeSuppressedByHandoffRef.current = true;
                    setAutoOptimize(false);
                }
                if (run.canonicalBrief?.content) {
                    handoffPromptRef.current = run.canonicalBrief.content;
                    setPrompt(run.canonicalBrief.content);
                    setAutoPromptPending(true);
                }
                // Locked model is authoritative for this run — feed it into the existing
                // preferred-provider/model resolution effect (which already validates against
                // the hydrated catalog and shows a fallback notice if it's since gone inactive)
                // instead of trusting a client-supplied URL param.
                preferredProviderRef.current = run.modelLock.effective.providerId;
                preferredModelRef.current = run.modelLock.effective.modelId;
                setPreferredModelResolutionComplete(false);
            })
            .catch(() => {
                // Run fetch failed (flag flipped off after launch, run not found, network) —
                // fall through with an empty prompt; the user can still type/send manually.
            });
        return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []); // run once on mount — searchParams/projectId are stable

    // ── Guided Mode auto-send: read prompt from sessionStorage (primary) or URL param (fallback) ──
    // Skipped entirely when a pipelineRunId handoff is present (I15 path above owns it instead).
    useEffect(() => {
        if (pipelineRunIdRef.current) return;
        const convId = searchParams?.get("conv");
        // Primary path: sessionStorage handoff (avoids URI-length limits and encoding errors).
        const handoffKey = convId ? `pipeline_handoff_${convId}` : null;
        const storedPrompt = handoffKey ? sessionStorage.getItem(handoffKey) : null;
        if (storedPrompt) {
            sessionStorage.removeItem(handoffKey!);
            setPrompt(storedPrompt);
            setAutoPromptPending(true);
            return;
        }
        // Fallback: legacy URL param (short prompts / direct deep-links).
        const rawAutoPrompt = searchParams?.get("autoPrompt");
        if (!rawAutoPrompt) return;
        try {
            const decoded = decodeURIComponent(rawAutoPrompt);
            if (!decoded.trim()) return;
            setPrompt(decoded);
            setAutoPromptPending(true);
        } catch {
            // Malformed URI — skip silently, do not crash the page.
        }
        // Remove the param so a page refresh does not re-trigger the auto-send.
        router.replace(`/workspace/${projectId}`, { scroll: false } as Parameters<typeof router.replace>[1]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []); // run once on mount — searchParams is stable

    // ── Guided Mode auto-send: fire when conversation + providers are ready ───
    useEffect(() => {
        if (!autoPromptPending) return;
        if (autoPromptFiredRef.current) return;
        if (!preferredModelResolutionComplete) return;
        if (conversationLoading || !selectedModel || sending || !token) return;
        // A reload re-runs this effect with the same pipelineRunId still in the URL, and the ref
        // above is fresh on every mount — so without a stored signal the brief would be sent
        // again on every refresh. The conversation itself is that signal: LaunchGuidedProject
        // creates it EMPTY on purpose (see its comment), so "no messages yet" is the precise,
        // server-owned answer to "has this brief already been dispatched?".
        if ((activeConv?.messages.length ?? 0) > 0) {
            autoPromptFiredRef.current = true;
            setAutoPromptPending(false);
            // Drop the pre-filled brief so the composer doesn't come back holding a 7 000-character
            // prompt the user never typed and has already sent. Anything else is left alone.
            setPrompt((current) => (current === handoffPromptRef.current ? "" : current));
            return;
        }
        autoPromptFiredRef.current = true;
        setAutoPromptPending(false);
        // Trigger send with a fake FormEvent — handleSend will read the current prompt state.
        void handleSend({ preventDefault: () => {} } as React.FormEvent);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeConv, autoPromptPending, conversationLoading, preferredModelResolutionComplete, selectedModel, sending, token]);

    useEffect(() => {
        if (!selectedProvider) return;
        const provider = providersCatalog.find((p) => p.provider === selectedProvider);
        if (!provider) return;

        const selectedStillValid = provider.models.some((m) => m.isActive && m.id === selectedModel);
        if (selectedStillValid) return;

        const nextModel =
            provider.models.find((m) => m.isActive && m.isDefault && m.role === "dialogue") ??
            provider.models.find((m) => m.isActive && m.isDefault) ??
            provider.models.find((m) => m.isActive);
        setSelectedModel(nextModel?.id ?? "");
    }, [selectedProvider, selectedModel, providersCatalog]);

    useEffect(() => {
        if (imageModelOptions.length === 0) {
            setSelectedImageModel("");
            return;
        }
        if (imageModelOptions.some((model) => model.id === selectedImageModel)) {
            return;
        }
        const siliconFlowFast = imageModelOptions.find((m) => m.provider === "siliconflow" && /schnell|turbo|fast/i.test(m.id));
        const anyFast = imageModelOptions.find((m) => /schnell|turbo|fast/i.test(m.id));
        const nextModel = siliconFlowFast ?? anyFast ?? imageModelOptions[0];
        setSelectedImageModel(nextModel?.id ?? "");
    }, [imageModelOptions, selectedImageModel]);

    useEffect(() => {
        if (!projectPresetId || presetRecommendationAppliedRef.current === projectPresetId) return;
        if (presetCatalog.length === 0 || providersCatalog.length === 0) return;

        const preset = presetCatalog.find((entry) => entry.id === projectPresetId);
        const recommendation = preset?.recommendedModel;
        if (!recommendation?.provider || !recommendation.modelId) return;

        const provider = providersCatalog.find((entry) => entry.provider === recommendation.provider);
        const model = provider?.models.find((entry) => entry.isActive && entry.id === recommendation.modelId);
        if (!provider || !model) return;

        setSelectedProvider(provider.provider);
        setSelectedModel(model.id);
        presetRecommendationAppliedRef.current = projectPresetId;
    }, [projectPresetId, presetCatalog, providersCatalog]);

    // ── Guided Mode / Vibe pipeline: apply preferred model from URL params ────
    // Runs after the catalog and preset recommendation have been applied so that
    // the pipeline-configured model always wins over the preset default.
    useEffect(() => {
        if (preferredModelResolutionComplete) return;
        const prefProvider = preferredProviderRef.current;
        const prefModel = preferredModelRef.current;
        if (!prefProvider && !prefModel) {
            setPreferredModelResolutionComplete(true);
            return;
        }
        if (providersCatalog.length === 0) return;

        const provider = prefProvider
            ? providersCatalog.find((p) => p.provider === prefProvider)
            : providersCatalog.find((p) => p.models.some((m) => m.isActive && m.id === prefModel));
        if (!provider) {
            // The requested provider isn't active in the hydrated catalog — silently falls
            // through to whatever provider/model the earlier catalog-default / preset-
            // recommendation effects already selected. Behavior is unchanged; surface it.
            setPipelineModelOverride(null);
            setPreferredModelResolutionComplete(true);
            setModelFallbackNotice({ requestedProvider: prefProvider, requestedModel: prefModel, actualProvider: selectedProvider, actualModel: selectedModel });
            addNotification({
                label: t("workspace.notifications.modelFallback.label"),
                status: "done",
                message: t("workspace.notifications.modelFallback.message", {
                    requested: prefProvider || prefModel || "—",
                    actual: selectedModel || selectedProvider || "—",
                }),
            });
            return;
        }

        const model = prefModel
            ? provider.models.find((m) => m.isActive && m.id === prefModel)
            : provider.models.find((m) => m.isActive && m.isDefault) ?? provider.models.find((m) => m.isActive);
        if (!model) {
            // The requested model isn't active on the resolved provider — same silent
            // fallthrough as above, scoped to the model within an otherwise-valid provider.
            setPipelineModelOverride(null);
            setPreferredModelResolutionComplete(true);
            setModelFallbackNotice({ requestedProvider: prefProvider, requestedModel: prefModel, actualProvider: selectedProvider, actualModel: selectedModel });
            addNotification({
                label: t("workspace.notifications.modelFallback.label"),
                status: "done",
                message: t("workspace.notifications.modelFallback.message", {
                    requested: prefModel || prefProvider || "—",
                    actual: selectedModel || selectedProvider || "—",
                }),
            });
            return;
        }

        setSelectedProvider(provider.provider);
        setSelectedModel(model.id);
        setPipelineModelOverride({ provider: provider.provider, model: model.id, applied: true });
        setPreferredModelResolutionComplete(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [preferredModelResolutionComplete, providersCatalog]);

    // Track user scroll direction: only set isUserScrolled = true when scrolling UP,
    // reset to false when reaching the bottom. This prevents programmatic smooth-scroll
    // from accidentally toggling isUserScrolled via intermediate scroll events.
    useEffect(() => {
        const el = chatContainerRef.current;
        if (!el) return;
        function onScroll() {
            if (!el) return;
            const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
            if (atBottom) {
                setIsUserScrolled(false);
            } else if (el.scrollTop < prevScrollTopRef.current) {
                // User intentionally scrolled up
                setIsUserScrolled(true);
            }
            prevScrollTopRef.current = el.scrollTop;
        }
        el.addEventListener("scroll", onScroll, { passive: true });
        return () => el.removeEventListener("scroll", onScroll);
    }, []);

    useEffect(() => {
        if (!isUserScrolled) {
            messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
        }
    }, [activeConv?.messages, isUserScrolled]);

    useEffect(() => {
        if ((sending || optimizingPrompt) && !isUserScrolled) {
            messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
        }
    }, [sending, optimizingPrompt, thinkingText, draftAnswer, isUserScrolled]);

    useEffect(() => {
        if (!sending && !optimizingPrompt) return;
        if (!thinkingFlowRef.current) return;
        thinkingFlowRef.current.scrollTop = thinkingFlowRef.current.scrollHeight;
    }, [sending, optimizingPrompt, thinkingText]);

    useEffect(() => {
        if (!draftBoxRef.current || !draftAnswer) return;
        draftBoxRef.current.scrollTop = draftBoxRef.current.scrollHeight;
    }, [draftAnswer]);

    const loadSnapshots = useCallback(
        async (t: string) => {
            setLoadingSnapshots(true);
            try {
                const res = await listPreviewSnapshots(t, projectId);
                const active = res.snapshots.find((s) => s.isActive) ?? res.snapshots[0] ?? null;
                // Batch all state in one render to avoid the two-render gap where
                // the iframe remounts with stale/empty editorHtml.
                if (active?.artifacts) {
                    setEditorHtml(active.artifacts.html ?? "");
                    setEditorCss(active.artifacts.css ?? "");
                    setEditorJs(active.artifacts.js ?? "");
                }
                setPreviewSnapshots(res.snapshots);
                setSelectedBackendSnapshotId(active?.id ?? null);
            } catch {
                // silent — snapshots are supplementary
            } finally {
                setLoadingSnapshots(false);
            }
        },
        [projectId]
    );

    useEffect(() => {
        selectedBackendSnapshotIdRef.current = selectedBackendSnapshotId;
    }, [selectedBackendSnapshotId]);

    // AL-042 — the versions as the server described them, readable from inside callbacks.
    // The certification a write declares is read from here, never recomputed from what the
    // editor happens to be holding.
    const previewSnapshotsRef = useRef<PreviewSnapshot[]>([]);
    useEffect(() => { previewSnapshotsRef.current = previewSnapshots; }, [previewSnapshots]);

    /**
     * AL-042/043 — the single client write path for an artifact version.
     *
     * Every editing mode goes through here, so every mode declares the same base: the version
     * the user has selected, plus the contentHash the server issued for it. Four call sites
     * each assembling their own declaration is exactly how they came to disagree — one of them
     * used to omit the parent entirely and silently start a second root.
     *
     * The hash is echoed, never recomputed. What the API returns has been compiled for the
     * preview runtime (forms, inline assets) and legitimately differs from the canonical
     * artifacts the hash certifies, so a locally computed one would never match.
     *
     * When the base predates AL-039 there is no hash to declare; the server accepts the write
     * and records it as unverifiable rather than locking the user out of their own history.
     */
    const certifiedHashOf = useCallback((snapshotId: string | null | undefined): string | undefined => {
        if (!snapshotId) return undefined;
        return previewSnapshotsRef.current.find((snapshot) => snapshot.id === snapshotId)?.metadata?.contentHash;
    }, []);

    const commitArtifactVersion = useCallback(async (
        authToken: string,
        input: Omit<CreatePreviewSnapshotRequest, "parentSnapshotId" | "baseContentHash">,
    ) => {
        const baseId = selectedBackendSnapshotIdRef.current ?? undefined;
        const result = await createPreviewSnapshot(authToken, projectId, {
            ...input,
            parentSnapshotId: baseId,
            baseContentHash: certifiedHashOf(baseId),
        });
        // Keep the certification current without waiting for the list to reload, so a second
        // save in the same interaction declares the version the first one just produced.
        previewSnapshotsRef.current = [
            result.snapshot,
            ...previewSnapshotsRef.current.filter((snapshot) => snapshot.id !== result.snapshot.id),
        ];
        return result;
    }, [projectId, certifiedHashOf]);

    /**
     * AL-042 — the server refused the write because its base is no longer current. Re-read the
     * history and say so; do not retry. Retrying would send an edit built on something that is
     * not there any more, which is the overwrite this rule exists to prevent.
     *
     * Returns true when it handled the error, so callers can fall through to their own
     * handling for everything else.
     */
    const handleStaleArtifactBase = useCallback(async (err: unknown): Promise<boolean> => {
        if (!(err instanceof ApiError) || err.code !== ARTIFACT_BASE_STALE) return false;
        if (token) await loadSnapshots(token);
        addNotification({
            label: t("workspace.notifications.snapshot.staleBaseLabel"),
            status: "error",
            message: err.userMessage ?? t("workspace.notifications.snapshot.staleBase"),
        });
        return true;
    }, [token, loadSnapshots, addNotification]);

    useEffect(() => { editorHtmlRef.current = editorHtml; }, [editorHtml]);
    useEffect(() => { editorCssRef.current = editorCss; }, [editorCss]);
    useEffect(() => { editorJsRef.current = editorJs; }, [editorJs]);

    useEffect(() => {
        if (!token) {
            setPreviewSnapshots([]);
            setSelectedBackendSnapshotId(null);
            return;
        }
        void loadSnapshots(token);
    }, [token, loadSnapshots]);

    const loadProjectAssets = useCallback(async (activeToken?: string) => {
        const resolvedToken = activeToken ?? token;
        if (!resolvedToken) return;
        setLoadingProjectAssets(true);
        try {
            const res = await listProjectAssets(resolvedToken, projectId);
            setProjectAssets(res.assets);
        } catch {
            setProjectAssets([]);
        } finally {
            setLoadingProjectAssets(false);
        }
    }, [token, projectId]);

    const loadProjectAiUsage = useCallback(async (activeToken?: string) => {
        const resolvedToken = activeToken ?? token;
        if (!resolvedToken) return;
        setLoadingAiAnalytics(true);
        try {
            const analytics = await getProjectAiAnalytics(resolvedToken, projectId);
            setProjectAiAnalytics(analytics);
        } catch {
            setProjectAiAnalytics(null);
        } finally {
            setLoadingAiAnalytics(false);
        }
    }, [token, projectId]);

    const refreshProjectDbCost = useCallback(async () => {
        if (!projectId) return;
        try {
            const summary = await getProjectCostSummary(projectId);
            setProjectDbCostEur(summary.summary.totalEur);
        } catch {
            // non-blocking — leave previous value
        }
    }, [projectId]);

    useEffect(() => {
        if (!token) return;
        void loadProjectAssets(token);
        void loadProjectAiUsage(token);
        void refreshProjectDbCost();
    }, [token, loadProjectAssets, loadProjectAiUsage, refreshProjectDbCost]);

    // Bridge Guided Mode project assets into the chat attachment strip on first load.
    // Runs once after projectAssets settles so that files uploaded during the Vibe/Guided
    // pipeline appear as active chat attachments without the user having to re-attach them.
    useEffect(() => {
        if (!fromGuidedRef.current) return;
        if (projectAssetsBootstrappedRef.current) return;
        if (projectAssets.length === 0) return;
        projectAssetsBootstrappedRef.current = true;
        const candidates = projectAssets.filter((a) => a.useInProject);
        if (candidates.length === 0) return;
        setChatAttachedFiles((prev) => {
            if (prev.length > 0) return prev; // already populated, do not override
            return candidates.map((a) => ({
                id: a.id,
                name: a.label ?? a.originalName,
                mimeType: a.mimeType,
                fileSize: a.fileSize,
            }));
        });
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [projectAssets]);

    useEffect(() => {
        if (!token || !editMode || !selectedElement) return;
        let disposed = false;
        getStockImageProviderStatus(token, projectId)
            .then((status) => {
                if (!disposed) setStockProviderStatus(status);
            })
            .catch(() => {
                if (!disposed) setStockProviderStatus(null);
            });
        return () => {
            disposed = true;
        };
    }, [token, projectId, editMode, selectedElement?.stableNodeId]);

    useEffect(() => {
        if (!selectedElement) return;
        if (selectedElement.mediaMode === "background") {
            setMediaMode("background");
        } else if (selectedElement.mediaMode === "foreground" || selectedElement.tag === "img") {
            setMediaMode("foreground");
        }
    }, [selectedElement]);

    useEffect(() => {
        setMediaSuggestion(null);
    }, [selectedElement?.stableNodeId, mediaMode]);

    useEffect(() => {
        if (!selectedElement?.aspectRatio) return;
        if (selectedElement.aspectRatio >= 1.45) {
            setSelectedImageSize("1280x720");
            return;
        }
        if (selectedElement.aspectRatio <= 0.8) {
            setSelectedImageSize("720x1280");
            return;
        }
        setSelectedImageSize("1024x1024");
    }, [selectedElement?.aspectRatio]);

    const applyMediaToPreview = useCallback((url: string): string => {
        if (!selectedElement) return "";

        iframeRef.current?.contentWindow?.postMessage({
            type: "pf-apply-media",
            selector: selectedElement.selector,
            mode: mediaMode,
            url,
            fit: backgroundFit,
            repeat: backgroundRepeat,
            opacity: mediaOpacity,
            filter: mediaFilter,
            alt: selectedElement.currentAlt ?? "",
            preserveWidth: selectedElement.originalWidth,
            preserveHeight: selectedElement.originalHeight,
            aspectRatio: selectedElement.aspectRatio,
        }, "*");

        const currentHtml = editorHtmlRef.current;
        let nextHtml = currentHtml;

        if (currentHtml.trim()) {
            try {
                const parser = new DOMParser();
                const doc = parser.parseFromString(currentHtml, "text/html");
                const target = doc.querySelector(selectedElement.selector);
                if (target) {
                    if (mediaMode === "background") {
                        const targetEl = target as HTMLElement;
                        targetEl.style.backgroundImage = `url("${url}")`;
                        targetEl.style.backgroundPosition = "center center";
                        targetEl.style.backgroundSize = backgroundFit;
                        targetEl.style.backgroundRepeat = backgroundRepeat;
                        targetEl.style.opacity = String(mediaOpacity);
                        targetEl.style.filter = mediaFilter;
                    } else {
                        const img = target.tagName.toLowerCase() === "img"
                            ? target as HTMLImageElement
                            : target.querySelector("img");
                        if (img) {
                            img.setAttribute("src", url);
                            if (selectedElement.currentAlt) img.setAttribute("alt", selectedElement.currentAlt);
                            const imgEl = img as HTMLImageElement & HTMLElement;
                            imgEl.style.opacity = String(mediaOpacity);
                            imgEl.style.filter = mediaFilter;
                            imgEl.style.objectFit = backgroundFit === "auto" ? "cover" : backgroundFit;
                            imgEl.style.maxWidth = imgEl.style.maxWidth || "100%";
                            imgEl.style.display = imgEl.style.display || "block";
                            if (!img.getAttribute("width") && !imgEl.style.width && selectedElement.originalWidth) {
                                imgEl.style.width = `${selectedElement.originalWidth}px`;
                            }
                            if (!img.getAttribute("height") && !imgEl.style.height && selectedElement.originalHeight) {
                                imgEl.style.height = `${selectedElement.originalHeight}px`;
                            }
                            if (selectedElement.aspectRatio && !imgEl.style.aspectRatio) {
                                imgEl.style.aspectRatio = String(selectedElement.aspectRatio);
                            }
                        }
                    }

                    nextHtml = /<!doctype/i.test(currentHtml)
                        ? `<!doctype html>${doc.documentElement.outerHTML}`
                        : doc.body.innerHTML;
                }
            } catch {
                nextHtml = currentHtml;
            }
        }

        if (nextHtml !== currentHtml) {
            setEditorHtml(nextHtml);
        }

        setSelectedElement((prev) => prev ? {
            ...prev,
            currentSrc: mediaMode === "foreground" ? url : prev.currentSrc,
            backgroundImageUrl: mediaMode === "background" ? url : prev.backgroundImageUrl,
            mediaMode,
        } : prev);

        return nextHtml;
    }, [selectedElement, mediaMode, backgroundFit, backgroundRepeat, mediaOpacity, mediaFilter]);

    const persistWorkspaceSnapshot = useCallback(async (
        snapshotId: string,
        artifacts: { html: string; css: string; js: string },
        options?: { promptExcerpt?: string; refreshList?: boolean; setSelected?: boolean },
    ) => {
        saveThumbnail(projectId, artifacts);
        if (options?.promptExcerpt) {
            savePromptExcerpt(projectId, options.promptExcerpt);
        }
        incrementSnapCount(projectId);

        // Fetch the snapshot list BEFORE setting state so we can batch ALL
        // state updates into ONE synchronous React render.  If the list fetch
        // and the selectedId update land in different batches, React may fire
        // an intermediate render where artifactsKey already points to the new
        // snapshot but editorHtml still holds stale content — the iframe
        // remounts with blank/stale srcDoc.  (Same pattern used by the
        // streaming flow at the handleSend level.)
        let freshSnapshots: typeof previewSnapshots | null = null;
        if (token && options?.refreshList !== false) {
            try {
                const res = await listPreviewSnapshots(token, projectId);
                freshSnapshots = res.snapshots;
            } catch { /* silent — snapshot list is supplementary */ }
        }

        // --- single batched render from here ---
        if (freshSnapshots) {
            setPreviewSnapshots(freshSnapshots);
        }
        if (options?.setSelected !== false) {
            setSelectedBackendSnapshotId(snapshotId);
            // Pre-populate editor state in the same render so the iframe
            // remounts with correct content, not a stale/blank doc.
            setEditorHtml(artifacts.html);
            setEditorCss(artifacts.css);
            setEditorJs(artifacts.js);
        }
    }, [projectId, token]);

    const saveMediaVersion = useCallback(async (
        html: string,
        finishReason: string,
        options?: { promptExcerpt?: string; refreshList?: boolean; setSelected?: boolean },
    ): Promise<boolean> => {
        if (!token || !html.trim()) return false;

        try {
            let conversationId = activeConvId;
            if (!conversationId) {
                const response = await getOrCreateProjectConversation(token, projectId);
                setActiveConv(response.conversation);
                setActiveConvId(response.conversation.id);
                conversationId = response.conversation.id;
            }

            if (!conversationId) return false;

            const result = await commitArtifactVersion(token, {
                conversationId,
                artifacts: { html, css: editorCssRef.current, js: editorJsRef.current },
                metadata: { finishReason },
                activate: true,
            });
            await persistWorkspaceSnapshot(result.snapshot.id, { html, css: editorCssRef.current, js: editorJsRef.current }, options);
            // The image change is already a version: say so (nothing left to save for it).
            if (result.created !== false) setDockNotice({ tone: "ok", text: t("workspaceV2.dock.imageSavedNotice") });
            return true;
        } catch (err) {
            // AL-042 — a refused base is a real answer, not a failed save to swallow silently.
            if (await handleStaleArtifactBase(err)) {
                setDockNotice({ tone: "error", text: (err instanceof ApiError && err.userMessage) || t("workspace.notifications.snapshot.staleBase") });
            }
            return false;
        }
    }, [token, activeConvId, projectId, persistWorkspaceSnapshot, handleStaleArtifactBase]);

    const handleApplyAsset = useCallback(async (asset: ProjectAssetDto) => {
        if (!token || !selectedElement) return;

        try {
            const resolvedUrl = asset.source === "url_reference"
                ? (asset.externalUrl ?? "")
                : asset.mimeType.startsWith("image/")
                    ? getPublicAssetUrl(asset.id)
                    : "";

            if (!resolvedUrl) {
                addNotification({
                    label: t("workspace.notifications.media.notApplicableLabel"),
                    status: "error",
                    message: t("workspace.notifications.media.notApplicable"),
                });
                return;
            }

            const updatedHtml = applyMediaToPreview(resolvedUrl);
            const versioned = await saveMediaVersion(updatedHtml || editorHtmlRef.current, "media-apply");
            setMediaPickerOpen(false);
            addNotification({
            label: versioned ? t("workspace.notifications.media.doneSaved") : t("workspace.notifications.media.done"),
                status: "done",
                message: versioned
                    ? t("workspace.notifications.media.doneSavedMessage", { name: asset.label ?? asset.originalName })
                    : t("workspace.notifications.media.doneMessage", { name: asset.label ?? asset.originalName }),
            });
        } catch (err) {
            const message = err instanceof ApiError ? err.message : t("workspace.notifications.media.error");
            addNotification({ label: t("workspace.notifications.media.errorLabel"), status: "error", message });
        }
    }, [token, selectedElement, projectId, addNotification, applyMediaToPreview, saveMediaVersion]);

    const handleApplyCurrentStyles = useCallback(async () => {
        if (!selectedElement) return;
        const currentUrl = mediaMode === "background"
            ? (selectedElement.backgroundImageUrl || selectedElement.currentSrc)
            : (selectedElement.currentSrc || selectedElement.backgroundImageUrl);

        if (!currentUrl) {
            addNotification({
                label: t("workspace.notifications.media.noActiveLabel"),
                status: "error",
                message: t("workspace.notifications.media.noActive"),
            });
            return;
        }

        const updatedHtml = applyMediaToPreview(currentUrl);
        const versioned = await saveMediaVersion(updatedHtml || editorHtmlRef.current, "media-style-update");
        addNotification({
            label: versioned ? t("workspace.notifications.style.doneSaved") : t("workspace.notifications.style.done"),
            status: "done",
            message: versioned
                ? t("workspace.notifications.style.doneSavedMessage")
                : t("workspace.notifications.style.doneMessage"),
        });
    }, [selectedElement, mediaMode, addNotification, applyMediaToPreview, saveMediaVersion]);

    const handleRegenerateStockImage = useCallback(async () => {
        if (!token || !selectedElement) return;

        const query = inferStockImageQuery(selectedElement, prompt);
        const key = selectedElement.stableNodeId || selectedElement.selector || query;
        const offset = (stockRegenerationOffsetsRef.current[key] ?? 0) + 1;
        stockRegenerationOffsetsRef.current[key] = offset;

        setRegeneratingStockImage(true);
        const notifId = addNotification({
            label: "Stock image",
            status: "running",
            message: `Fetching ${stockProviderStatus?.activeProvider ?? "configured provider"} image for "${query}"...`,
        });

        try {
            const mediaKey = extractMediaKeyFromSelectedElement(selectedElement);
            const result = mediaKey
                ? await regenerateMediaByKey(token, projectId, mediaKey, {
                    width: selectedElement.originalWidth,
                    height: selectedElement.originalHeight,
                    offset,
                    targetSelector: selectedElement.selector,
                    targetMode: mediaMode,
                    scope: assetScope,
                    // A placeholder of an image never found has no stored search: start from this one.
                    fallbackQuery: query,
                })
                : await regenerateStockProjectImage(token, projectId, {
                    query,
                    width: selectedElement.originalWidth,
                    height: selectedElement.originalHeight,
                    offset,
                    targetSelector: selectedElement.selector,
                    targetMode: mediaMode,
                    scope: assetScope,
                });

            setProjectAssets((prev) => [result.asset, ...prev.filter((entry) => entry.id !== result.asset.id)]);
            const nextHtml = applyMediaToPreview(result.assetUrl);
            const versioned = await saveMediaVersion(
                nextHtml || editorHtmlRef.current,
                "stock-image-regenerated",
                { promptExcerpt: query },
            );
            void loadProjectAssets(token);
            void loadProjectAiUsage(token);

            updateNotification(notifId, {
                label: result.fallbackUsed ? "Stock image fallback" : "Stock image ready",
                status: "done",
                message: versioned
                    ? `${result.provider} asset saved and versioned.`
                    : `${result.provider} asset saved.`,
            });
        } catch (err) {
            const message = err instanceof ApiError ? err.message : "Unable to fetch and save stock image";
            updateNotification(notifId, { label: "Stock image failed", status: "error", message });
        } finally {
            setRegeneratingStockImage(false);
        }
    }, [
        token,
        selectedElement,
        prompt,
        addNotification,
        stockProviderStatus?.activeProvider,
        projectId,
        mediaMode,
        assetScope,
        applyMediaToPreview,
        saveMediaVersion,
        loadProjectAssets,
        loadProjectAiUsage,
        updateNotification,
    ]);

    const handleSuggestMedia = useCallback(async () => {
        if (!token || !selectedElement) return;

        setSuggestingMedia(true);
        const notifId = addNotification({
            label: t("workspace.notifications.imageSuggestion.label"),
            status: "running",
            message: t("workspace.notifications.imageSuggestion.running"),
        });

        try {
            const result = await suggestProjectImageIdea(token, projectId, {
                prompt: prompt.trim().slice(0, 2000) || undefined,
                targetMode: mediaMode,
                selectedElement: sanitizeMediaElementPayload(selectedElement),
            });

            setMediaSuggestion(result);
            updateNotification(notifId, {
                label: t("workspace.notifications.imageSuggestion.done"),
                status: "done",
                message: result.suggestion,
            });
        } catch (err) {
            const message = err instanceof ApiError ? err.message : t("workspace.notifications.imageSuggestion.error");
            updateNotification(notifId, { label: t("workspace.notifications.imageSuggestion.failed"), status: "error", message });
        } finally {
            setSuggestingMedia(false);
        }
    }, [token, selectedElement, prompt, projectId, mediaMode, addNotification, updateNotification]);

    const handleUseSuggestedMediaPrompt = useCallback(() => {
        if (!mediaSuggestion?.suggestedPrompt) return;
        setPrompt(mediaSuggestion.suggestedPrompt);
        addNotification({
            label: t("workspace.notifications.prompt.updated"),
            status: "done",
            message: t("workspace.notifications.prompt.updatedMessage"),
        });
    }, [mediaSuggestion, addNotification]);

    const runMediaGeneration = useCallback(async (
        generationPromptRaw: string,
        options?: { label?: string; initialMessage?: string; notificationId?: string },
    ): Promise<boolean> => {
        const generationPrompt = generationPromptRaw.trim().slice(0, 2000);
        if (!token || !selectedElement) return false;
        if (!generationPrompt) {
            const message = t("workspace.notifications.prompt.missing");
            if (options?.notificationId) {
                updateNotification(options.notificationId, { label: t("workspace.notifications.prompt.missingLabel"), status: "error", message });
            } else {
                addNotification({ label: t("workspace.notifications.prompt.missingLabel"), status: "error", message });
            }
            return false;
        }

        setGeneratingMedia(true);
        const notifId = options?.notificationId ?? addNotification({
            label: options?.label ?? t("workspace.notifications.imageGeneration.label"),
            status: "running",
            message: options?.initialMessage ?? t("workspace.notifications.imageGeneration.running"),
        });

        try {
            const result = await generateProjectImage(token, projectId, {
                prompt: generationPrompt,
                fileNameHint: `${selectedElement.tag || "media"}-${Date.now()}`,
                scope: assetScope,
                provider: imageModelOptions.find((m) => m.id === selectedImageModel)?.provider || "siliconflow",
                model: selectedImageModel || undefined,
                imageSize: selectedImageSize,
                numInferenceSteps: selectedImageSteps,
                targetMode: mediaMode,
                selectedElement: sanitizeMediaElementPayload(selectedElement),
                mediaConfig: {
                    fit: backgroundFit,
                    repeat: backgroundRepeat,
                    opacity: mediaOpacity,
                    filter: mediaFilter,
                },
            });

            setProjectAssets((prev) => [result.asset, ...prev.filter((entry) => entry.id !== result.asset.id)]);
            void loadProjectAiUsage(token);

            let placeholderApplied = false;
            let placeholderVersioned = false;
            try {
                const placeholderUrl = getPublicAssetUrl(result.asset.id);
                const placeholderHtml = applyMediaToPreview(placeholderUrl);
                placeholderApplied = true;
                placeholderVersioned = await saveMediaVersion(
                    placeholderHtml || editorHtmlRef.current,
                    "image-generation-placeholder",
                    { promptExcerpt: generationPrompt, setSelected: false },
                );
            } catch {
                placeholderApplied = false;
                placeholderVersioned = false;
            }

            updateNotification(notifId, {
                label: t("workspace.notifications.imageGeneration.started"),
                status: "running",
                message: placeholderApplied
                    ? (placeholderVersioned
                        ? t("workspace.notifications.imageGeneration.placeholderVersionedMsg")
                        : t("workspace.notifications.imageGeneration.placeholderAppliedMsg"))
                    : t("workspace.notifications.imageGeneration.sentMsg"),
            });

            void (async () => {
                const startedAt = Date.now();
                const maxWaitMs = 45_000;
                const pollIntervalMs = 2_000;

                try {
                    while (Date.now() - startedAt < maxWaitMs) {
                        await new Promise((resolve) => window.setTimeout(resolve, pollIntervalMs));

                        let trackedAsset: ProjectAssetDto | undefined;
                        try {
                            const refreshed = await listProjectAssets(token, projectId);
                            setProjectAssets(refreshed.assets);
                            void loadProjectAiUsage(token);
                            trackedAsset = refreshed.assets.find((entry) => entry.id === result.asset.id);
                        } catch {
                            continue;
                        }

                        if (!trackedAsset) {
                            continue;
                        }

                        if (trackedAsset.generationStatus === "failed") {
                            updateNotification(notifId, {
                                label: t("workspace.notifications.imageGeneration.failed"),
                                status: "error",
                                message: t("workspace.notifications.imageGeneration.failedMessage", { error: trackedAsset.generationMetadata?.errorMessage ?? "" }),
                            });
                            return;
                        }

                        if (trackedAsset.generationStatus === "ready" && trackedAsset.mimeType.startsWith("image/")) {
                            const finalUrl = getPublicAssetUrl(trackedAsset.id);
                            const finalHtml = applyMediaToPreview(finalUrl);
                            const finalVersioned = await saveMediaVersion(
                                finalHtml || editorHtmlRef.current,
                                "image-generation-ready",
                                { promptExcerpt: generationPrompt },
                            );
                            updateNotification(notifId, {
                                label: finalVersioned ? t("workspace.notifications.imageGeneration.doneSaved") : t("workspace.notifications.imageGeneration.done"),
                                status: "done",
                                message: finalVersioned
                                    ? t("workspace.notifications.imageGeneration.doneSavedMessage", { name: trackedAsset.label ?? trackedAsset.originalName })
                                    : t("workspace.notifications.imageGeneration.doneMessage", { name: trackedAsset.label ?? trackedAsset.originalName }),
                            });
                            return;
                        }
                    }

                    updateNotification(notifId, {
                        label: t("workspace.notifications.imageGeneration.stillRunning"),
                        status: "running",
                        message: t("workspace.notifications.imageGeneration.stillRunningMessage"),
                    });
                    void loadProjectAssets(token);
                    void loadProjectAiUsage(token);
                } catch {
                    void loadProjectAssets(token);
                    void loadProjectAiUsage(token);
                }
            })();

            return true;
        } catch (err) {
            const message = err instanceof ApiError ? err.message : t("workspace.notifications.imageGeneration.error");
            updateNotification(notifId, { label: t("workspace.notifications.imageGeneration.failed"), status: "error", message });
            return false;
        } finally {
            setGeneratingMedia(false);
        }
    }, [token, selectedElement, projectId, assetScope, selectedImageModel, selectedImageSize, selectedImageSteps, mediaMode, backgroundFit, backgroundRepeat, mediaOpacity, mediaFilter, imageModelOptions, updateNotification, addNotification, loadProjectAiUsage, applyMediaToPreview, saveMediaVersion, loadProjectAssets]);

    const handleGenerateMedia = useCallback(async () => {
        const generationPrompt = (prompt.trim() || mediaSuggestion?.suggestedPrompt?.trim() || "").trim().slice(0, 2000);
        await runMediaGeneration(generationPrompt, { label: t("workspace.notifications.imageGeneration.label") });
    }, [prompt, mediaSuggestion, runMediaGeneration]);

    const handleQuickGenerateMedia = useCallback(async () => {
        if (!token || !selectedElement) return;

        setSuggestingMedia(true);
        const notifId = addNotification({
            label: t("workspace.notifications.imageGeneration.autoLabel"),
            status: "running",
            message: t("workspace.notifications.imageGeneration.autoRunning"),
        });

        try {
            const suggestionResult = await suggestProjectImageIdea(token, projectId, {
                prompt: prompt.trim().slice(0, 2000) || undefined,
                targetMode: mediaMode,
                selectedElement: sanitizeMediaElementPayload(selectedElement),
            });

            setMediaSuggestion(suggestionResult);

            const autoPrompt = (
                suggestionResult.suggestedPrompt?.trim()
                || suggestionResult.suggestion?.trim()
                || "Refresh or improve the selected image while preserving the page style."
            ).slice(0, 2000);

            updateNotification(notifId, {
                label: t("workspace.notifications.imageGeneration.autoLabel"),
                status: "running",
                message: t("workspace.notifications.imageGeneration.autoBrief"),
            });

            await runMediaGeneration(autoPrompt, {
                label: t("workspace.notifications.imageGeneration.autoLabel"),
                initialMessage: t("workspace.notifications.imageGeneration.autoBrief"),
                notificationId: notifId,
            });
        } catch (err) {
            const message = err instanceof ApiError ? err.message : t("workspace.notifications.imageGeneration.autoError");
            updateNotification(notifId, { label: t("workspace.notifications.imageGeneration.autoLabel"), status: "error", message });
        } finally {
            setSuggestingMedia(false);
        }
    }, [token, selectedElement, addNotification, projectId, prompt, mediaMode, updateNotification, runMediaGeneration]);

    const [isSavingEditorSnapshot, setIsSavingEditorSnapshot] = useState(false);

    /** Saves the editor content as a version; returns its id, or null when nothing was saved. */
    const handleSaveEditorSnapshot = useCallback(async (): Promise<string | null> => {
        if (!token || !activeConvId) return null;
        setIsSavingEditorSnapshot(true);
        try {
            const result = await commitArtifactVersion(token, {
                conversationId: activeConvId,
                artifacts: { html: editorHtml, css: editorCss, js: editorJs },
                metadata: { finishReason: "manual-save" },
                activate: true,
            });
            saveThumbnail(projectId, { html: editorHtml, css: editorCss, js: editorJs });
            incrementSnapCount(projectId);
            await loadSnapshots(token);
            setSelectedBackendSnapshotId(result.snapshot.id);
            // The next write or chat turn in this same interaction is based on this version,
            // before the state above reaches the ref on the next render.
            selectedBackendSnapshotIdRef.current = result.snapshot.id;
            // AL-045 — say which of the two things happened. Reporting "version saved" when
            // the content was identical teaches the user to distrust the history panel.
            addNotification(result.created
                ? { label: t("workspace.notifications.snapshot.savedLabel"), status: "done", message: t("workspace.notifications.snapshot.saved") }
                : { label: t("workspace.notifications.snapshot.noChangeLabel"), status: "done", message: t("workspace.notifications.snapshot.noChange") });
            return result.snapshot.id;
        } catch (err) {
            if (await handleStaleArtifactBase(err)) return null;
            if (err instanceof ApiError && err.status === 401) {
                window.dispatchEvent(new CustomEvent("session-expired"));
            }
            return null;
        } finally {
            setIsSavingEditorSnapshot(false);
        }
    }, [token, projectId, activeConvId, editorHtml, editorCss, editorJs, loadSnapshots, addNotification, handleStaleArtifactBase]);

    // EDIT saves are accepted only while EDIT mode is on (read from a ref: the listener is long-lived).
    const editModeRef = useRef(editMode);
    useEffect(() => { editModeRef.current = editMode; }, [editMode]);

    // Receive element selections + EDIT mode messages from the sandboxed preview iframe
    useEffect(() => {
        function onMessage(event: MessageEvent) {
            // Only this session's preview iframe may talk to the workspace. Without this check any
            // window holding a handle on the tab (an opener, a frame nested inside the preview,
            // another site) could post pf-edit-save and have a version saved with the owner's token.
            if (!iframeRef.current || event.source !== iframeRef.current.contentWindow) return;
            if (!event.data || typeof event.data !== "object") return;
            if (event.data.type === "pf-select") {
                const safeElement = sanitizeSelectedElementForFocus(event.data.element as LlmFocusContext["selectedElement"]);
                setSelectedElement(safeElement);
                setSelectedElementSource(safeElement ? "inspect" : null);
                setMediaToolsOpen(false);
                return;
            }
            if (event.data.type === "pf-edit-dirty") {
                setEditDirty(true);
                return;
            }
            if (event.data.type === "pf-edit-img-click") {
                const safeElement = sanitizeSelectedElementForFocus((event.data.element ?? event.data) as LlmFocusContext["selectedElement"]);
                setSelectedElement(safeElement);
                setSelectedElementSource(safeElement ? "edit-media" : null);
                if (!safeElement) {
                    setMediaToolsOpen(false);
                }
                return;
            }
            if (event.data.type === "pf-edit-save") {
                // Triggered when user confirms save from EDIT Light mode — never outside EDIT mode.
                if (!editModeRef.current) return;
                const ops = Array.isArray(event.data.ops) ? (event.data.ops as WysiwygEditOp[]) : [];
                void handleCommitEditVersionRef.current(ops);
            }
            if (event.data.type === "pf-edit-platform-owned") {
                if (!editModeRef.current) return;
                setDockNotice({ tone: "error", text: t("workspace.edit.platformOwned", "Il modulo è generato dalla piattaforma: si modifica dalle impostazioni del form, non nel testo della pagina.") });
                return;
            }
            if (event.data.type === "pf-edit-media-list") {
                // Map iframe-scanned items to the reusable MediaItem shape.
                // Protected project asset URLs are resolved with auth; generated data URLs must stay intact.
                const raw: Array<{ selector: string; stableNodeId: string; tag: string; src: string; alt: string; mediaMode: string; w: number; h: number }> =
                    Array.isArray(event.data.items) ? event.data.items : [];

                void (async () => {
                    const items = await Promise.all(
                        raw.map(async (r) => ({
                            id: r.stableNodeId || r.selector,
                            src: await resolveSidebarMediaSrc(r.src),
                            alt: r.alt,
                            label: r.tag,
                            mediaType: r.mediaMode === "background" ? "background" as const : "image" as const,
                            width: r.w,
                            height: r.h,
                            meta: { selector: r.selector, stableNodeId: r.stableNodeId },
                        })),
                    );

                    setEditMediaList(items);
                })();
            }
        }
        window.addEventListener("message", onMessage);
        return () => window.removeEventListener("message", onMessage);
    }, [resolveSidebarMediaSrc]);

    // Picking an image from the page's list (classic side grid, beta dock): the iframe scrolls to it
    // and answers with pf-edit-img-click — the same flow as clicking the image in the preview.
    const selectEditMediaItem = useCallback((item: MediaItem) => {
        const selector = item.meta?.selector as string | undefined;
        const pfId = item.meta?.stableNodeId as string | undefined;
        iframeRef.current?.contentWindow?.postMessage({
            type: "pf-edit-scroll-to",
            selector: selector || "",
            pfId: pfId?.startsWith("pf:") ? pfId.slice(3) : undefined,
        }, "*");
    }, []);
    const rescanEditMedia = useCallback(() => {
        iframeRef.current?.contentWindow?.postMessage({ type: "pf-edit-scan-media" }, "*");
    }, []);
    const editMediaSelectedId = selectedElement?.selector
        ? editMediaList.find((m) => m.meta?.selector === selectedElement.selector)?.id ?? null
        : null;

    useEffect(() => {
        if (!hasPreviewArtifacts && inspectMode) {
            setInspectMode(false);
            clearSelectedElement();
        }
    }, [clearSelectedElement, hasPreviewArtifacts, inspectMode]);

    // Propagate inspect mode toggles to the iframe via postMessage
    useEffect(() => {
        const win = iframeRef.current?.contentWindow;
        if (!win) return;
        win.postMessage({ type: "pf-inspect", on: inspectMode }, "*");
    }, [inspectMode]);

    // Propagate EDIT mode to the iframe via postMessage
    useEffect(() => {
        const win = iframeRef.current?.contentWindow;
        if (!win) return;
        win.postMessage({ type: "pf-edit", on: editMode }, "*");
    }, [editMode]);

    // A version created while Modifica is open (an image applied from the image tools) becomes the
    // current one: reopen the edit session on it, or the save would be refused as based on an old
    // version (owner, 2026-12-04: "Salva come versione" gave no feedback after replacing a photo).
    useEffect(() => {
        if (!editMode || !token || !activeConvId || !editSessionId) return;
        const current = selectedBackendSnapshotId;
        if (!current || current === editSessionOriginRef.current) return;
        editSessionOriginRef.current = current;
        setEditDirty(false);
        void createWysiwygEditSession(token, projectId, {
            conversationId: activeConvId,
            originSnapshotId: current,
        }).then((res) => setEditSessionId(res.session.id)).catch(() => setEditSessionId(null));
    }, [editMode, token, activeConvId, editSessionId, selectedBackendSnapshotId, projectId]);
    useEffect(() => {
        if (!dockNotice) return;
        const timer = window.setTimeout(() => setDockNotice(null), 10_000);
        return () => window.clearTimeout(timer);
    }, [dockNotice]);

    /**
     * Toggle EDIT Light mode.
     * When activating: creates (or resumes) a WysiwygEditSession on the backend
     * so that crash-recovery and history are persisted from the first interaction.
     */
    const handleToggleEditMode = useCallback(async () => {
        if (!token || !activeConvId) return;
        const next = !editMode;
        setEditMode(next);
        setEditDirty(false);

        if (!next) {
            // Turning OFF — cancel any pending autosave
            if (editAutosaveTimerRef.current) {
                clearTimeout(editAutosaveTimerRef.current);
                editAutosaveTimerRef.current = null;
            }
            clearSelectedElement();
            setEditMediaList([]);
            return;
        }

        setInspectMode(false);
        clearSelectedElement();

        // Turning ON — ensure a backend session exists
        try {
            const snapshotId = selectedBackendSnapshotId;
            if (!snapshotId) return;
            const res = await createWysiwygEditSession(token, projectId, {
                conversationId: activeConvId,
                originSnapshotId: snapshotId,
            });
            setEditSessionId(res.session.id);
            editSessionOriginRef.current = snapshotId;
        } catch (err) {
            if (err instanceof ApiError && err.status === 401) {
                window.dispatchEvent(new CustomEvent("session-expired"));
            }
            // Retried at save: a visual edit is saved only through a session (no degraded path).
        }
    }, [token, activeConvId, editMode, selectedBackendSnapshotId, projectId, clearSelectedElement]);

    /**
     * Ask the iframe for its edits (pf-edit-save { ops }), then commit them as a new version.
     */
    const handleTriggerEditSave = useCallback(() => {
        iframeRef.current?.contentWindow?.postMessage({ type: "pf-edit-trigger-save" }, "*");
    }, []);

    /**
     * Called after receiving pf-edit-save from the iframe: the edits, as operations on the source.
     *
     * The server applies them to the origin version's stored source (applyEditOps) and commits
     * through the one version pipeline. The page the editor shows is never sent back: it has been
     * through the platform runtime and the site's own scripts (2026-12-07: a serialised preview
     * stored the inlined CSS, the compiled form and the page state as the version).
     */
    const handleCommitEditVersion = useCallback(async (rawOps: WysiwygEditOp[]) => {
        if (!token || !activeConvId) return;
        setIsSavingEditVersion(true);
        let editProducedVersion = true;
        try {
            // AL-009 — the preview shows project assets as data URIs (resolvePreviewAssetUrls);
            // an edited element's html may carry one. Back to the source URLs before it is sent.
            const ops = rawOps.map((op) => ({
                ...op,
                html: reversePreviewAssetReplacements(op.html, previewAssetResolved?.replacements ?? new Map()),
            }));
            let sessionId = editSessionId;
            if (!sessionId) {
                const originSnapshotId = selectedBackendSnapshotIdRef.current;
                if (!originSnapshotId) throw new Error("No version to edit");
                const opened = await createWysiwygEditSession(token, projectId, { conversationId: activeConvId, originSnapshotId });
                sessionId = opened.session.id;
                editSessionOriginRef.current = originSnapshotId;
            }
            const saved = await saveWysiwygEditState(token, projectId, sessionId, { ops });
            if (saved.rejected.length > 0) {
                addNotification({
                    label: t("workspace.notifications.snapshot.editRejectedLabel", "Modifiche non applicate"),
                    status: "error",
                    message: t("workspace.notifications.snapshot.editRejected", "{{count}} modifica/e non applicata/e: l'elemento nel sorgente è diverso da quello mostrato (generato da uno script o gestito dalla piattaforma).")
                        .replace("{{count}}", String(saved.rejected.length)),
                });
            }
            const res = await commitWysiwygSession(token, projectId, sessionId, {
                description: "EDIT Light",
                // AL-043 — the session pinned its origin when it opened; the certification
                // travels at commit, which is the moment the base could have moved.
                baseContentHash: certifiedHashOf(selectedBackendSnapshotIdRef.current),
            });
            saveThumbnail(projectId, res.snapshot.artifacts);
            incrementSnapCount(projectId);
            await loadSnapshots(token);
            setSelectedBackendSnapshotId(res.snapshot.id);
            setEditSessionId(null);
            editProducedVersion = res.created;
            addNotification(editProducedVersion
                ? { label: t("workspace.notifications.snapshot.editSavedLabel"), status: "done", message: t("workspace.notifications.snapshot.editSaved") }
                : { label: t("workspace.notifications.snapshot.noChangeLabel"), status: "done", message: t("workspace.notifications.snapshot.noChange") });
            setDockNotice({ tone: "ok", text: editProducedVersion ? t("workspaceV2.dock.savedNotice") : t("workspace.notifications.snapshot.noChange") });
            setEditDirty(false);
            setEditMode(false);
        } catch (err) {
            if (await handleStaleArtifactBase(err)) {
                setDockNotice({ tone: "error", text: (err instanceof ApiError && err.userMessage) || t("workspace.notifications.snapshot.staleBase") });
                return;
            }
            setDockNotice({ tone: "error", text: (err instanceof ApiError && err.userMessage) || t("workspace.unsavedEditor.saveFailed") });
            if (err instanceof ApiError && err.status === 401) {
                window.dispatchEvent(new CustomEvent("session-expired"));
            }
        } finally {
            setIsSavingEditVersion(false);
        }
    }, [token, projectId, activeConvId, editSessionId, loadSnapshots, addNotification, previewAssetResolved, certifiedHashOf, handleStaleArtifactBase, t]);
    handleCommitEditVersionRef.current = handleCommitEditVersion;

    // ── Derived values ──────────────────────────────────────────────────────
    // Computed BEFORE hooks that depend on them
    // and before early-return guard so handleSend can access them via closure.

    const latestAssistant = (activeConv?.messages ?? [])
        .slice()
        .reverse()
        .find((m) => m.role === "assistant");

    // Ground-truth: the exact messages ACTUALLY sent to the LLM for the SELECTED snapshot's
    // generation, recorded in the message's promptingTrace. The Prompt panel shows THIS — the
    // real prompt, structured into system sections + message history — not a live recomposed
    // estimate.
    //
    // I16 of the SSOT program: this used to always resolve to the LATEST assistant message's
    // trace regardless of which snapshot was selected in the preview panel, so switching to an
    // older version in the preview silently kept showing the newest generation's prompt. Each
    // assistant message is stamped with metadata.snapshotId for the snapshot it produced (see
    // handleSend), so the selected snapshot's own message can be found directly. Falls back to
    // the latest trace when nothing is explicitly selected yet, or when the selected snapshot
    // predates snapshotId-tagged messages (legacy data).
    const selectedSnapshotTrace = selectedBackendSnapshotId
        ? (activeConv?.messages ?? []).find((m) => m.metadata?.snapshotId === selectedBackendSnapshotId)?.metadata?.promptingTrace
        : undefined;
    const lastSentTrace = selectedSnapshotTrace ?? (activeConv?.messages ?? [])
        .slice()
        .reverse()
        .map((m) => m.metadata?.promptingTrace)
        .find((tr) => Boolean(tr && ((tr.messagesSentToLlm?.length ?? 0) > 0 || tr.effectiveSystemPrompt)));
    // Every finished turn appends one assistant message, with or without code. The Prompt view
    // re-reads the journal when this changes — including the first Project Mode generation, which
    // is the turn that opens the work session the view is waiting for.
    const completedTurnCount = (activeConv?.messages ?? []).filter((m) => m.role === "assistant").length;
    const lastSentMessages: Array<{ role: "system" | "user" | "assistant"; content: string }> = lastSentTrace
        ? ((lastSentTrace.messagesSentToLlm?.length ?? 0) > 0
            ? lastSentTrace.messagesSentToLlm!
            : lastSentTrace.effectiveSystemPrompt
                ? [{ role: "system", content: lastSentTrace.effectiveSystemPrompt }]
                : [])
        : [];

    // Active baseline: the snapshot marked isActive (used as LLM context on next turn).
    // If the active snapshot has empty HTML (corrupted), fall back to the first
    // snapshot with actual content to prevent sending blank context to the LLM.
    const activeMarked = previewSnapshots.find((s) => s.isActive);

    // AL-011 — number = depth along the seed chain, not list position (see
    // versionNumbering.ts). Shared by the Live banner below and SnapshotHistoryPanel so the
    // two never disagree about which version a given badge refers to.
    const versionIndex = useMemo(() => buildVersionIndex(previewSnapshots), [previewSnapshots]);

    // Published version tracking — for the Live banner stale warning.
    const publishedVersionNumber = publishDeployment
        ? versionIndex.get(publishDeployment.snapshotId) ?? null
        : null;
    const activeVersionNumber = activeMarked ? versionIndex.get(activeMarked.id) ?? null : null;

    // AL-014 — branch notice near the composer. previewSnapshots is newest-first (backend
    // sorts createdAt desc), so index 0 is whatever was created most recently, independent of
    // its chain depth. The seed of the next edit is the active version (AL-012); if that isn't
    // the newest snapshot, the next change branches rather than continuing the tip.
    const newestSnapshot = previewSnapshots[0] ?? null;
    const willBranchOnNextEdit = !!activeMarked && !!newestSnapshot && activeMarked.id !== newestSnapshot.id;
    const newestVersionNumberForBranchNotice = newestSnapshot ? versionIndex.get(newestSnapshot.id) ?? null : null;
    const isPublishStale =
        publishDeployment?.status === "live" &&
        !!activeMarked &&
        publishDeployment.snapshotId !== activeMarked.id;

    const activeBaselineSnapshot =
        (activeMarked && activeMarked.artifacts?.html ? activeMarked : null) ??
        previewSnapshots.find((s) => !!s.artifacts?.html) ??
        previewSnapshots[0] ??
        null;

    // Selected snapshot: the one currently displayed in the preview panel
    const selectedBackendSnapshot =
        previewSnapshots.find((s) => s.id === selectedBackendSnapshotId) ?? activeBaselineSnapshot;
    // Deep link of a background run held for data approval: open the approval of that version once.
    const approveDataHandledRef = useRef(false);
    useEffect(() => {
        const snapshotId = searchParams?.get(WORKSPACE_APPROVE_DATA_PARAM);
        if (!token || !snapshotId || approveDataHandledRef.current) return;
        approveDataHandledRef.current = true;
        void dataApproval.openForSnapshot(snapshotId);
    }, [token, searchParams, dataApproval]);
    // Site data (D3b): the records the previewed version's lists read.
    const siteDataPreview = useSiteDataPreview(token, projectId, selectedBackendSnapshot);

    // WP1 step 2 (SESSION_TRACING_EXECUTION_PLAN.md (retired)) — the PreviewSnapshot is the
    // only source the preview panel reads from. Step 1 guarantees a snapshot already exists (or
    // that this turn produced none, in which case there is nothing to display anyway) by the
    // time a message can appear in activeConv, so there is no longer a render window where
    // falling back to metadata.generatedArtifacts on the conversation's latest message would
    // pick up a copy that could disagree with the snapshot.
    const artifacts = selectedBackendSnapshot?.artifacts;

    const artifactsKey = selectedBackendSnapshot?.id ?? latestAssistant?.id ?? "no-artifacts";

    useEffect(() => {
        setEditorHtml(artifacts?.html ?? "");
        setEditorCss(artifacts?.css ?? "");
        setEditorJs(artifacts?.js ?? "");
        setPreviewAssetResolved(null);
        setEditorSelectionLabel("");
        setCodeEditorSelection(null);
        // Clear the selected element when the active snapshot changes.
        // data-pf-id values are snapshot-version-specific: if the snapshot HTML was
        // rebuilt or a focused patch replaced the root element, the element gets a new
        // ID. Keeping the old outerHtml (with the stale ID) would make Strategy 0 fail
        // on the next focused-edit turn because the ID is no longer present in the base.
        clearSelectedElement();
    }, [artifactsKey, artifacts?.html, artifacts?.css, artifacts?.js, clearSelectedElement]);

    useEffect(() => {
        if (!token || (!editorHtml && !editorCss)) {
            setPreviewAssetResolved(null);
            return;
        }

        let cancelled = false;
        void resolvePreviewAssetUrls({
            html: editorHtml,
            css: editorCss,
            token,
            projectId,
        }).then((resolved) => {
            if (cancelled) return;
            setPreviewAssetResolved({
                sourceHtml: editorHtml,
                sourceCss: editorCss,
                html: resolved.html,
                css: resolved.css,
                replacements: resolved.replacements,
            });
        });

        return () => {
            cancelled = true;
        };
    }, [editorHtml, editorCss, projectId, token]);

    // Watchdog: if the iframe key changes but onLoad never fires within 4 s
    // (browser bug, blank srcDoc race), bump previewForceKey to force a new mount.
    useEffect(() => {
        if (artifactsKey === "no-artifacts") return;
        iframeLoadedRef.current = false;
        const watchdog = setTimeout(() => {
            if (!iframeLoadedRef.current) {
                setPreviewForceKey((k) => k + 1);
            }
        }, 4000);
        return () => clearTimeout(watchdog);
    }, [artifactsKey]); // intentionally omits previewDocWithInspect to avoid running on every keystroke

    const liveGeneratedTokens = Math.max(0, Math.round(Math.max(turnGeneratedChars, thinkingText.length + draftAnswer.length) / 4));
    const liveTotalTokens = streamPromptTokens + liveGeneratedTokens;
    const currentProvider = providersCatalog.find((p) => p.provider === selectedProvider) ?? null;
    const currentProviderMissingKey = Boolean(currentProvider?.requiresKey && !currentProvider.hasApiKeyConfigured);

    const presentLlmError = useCallback((err: unknown): string => {
        const fallbackMessage = err instanceof Error ? err.message : String(err);

        if (!(err instanceof ApiError)) {
            addNotification({
                label: t("workspace.notifications.llm.errorLabel"),
                status: "error",
                message: fallbackMessage,
            });
            return fallbackMessage;
        }

        const provider = getStringDetail(err.details, "provider") ?? currentProvider?.provider ?? undefined;
        const model = getStringDetail(err.details, "model") ?? (selectedModel || undefined);
        const keyEnvironmentVariable = getStringDetail(err.details, "keyEnvironmentVariable");
        const rawMessage = err.userMessage ?? err.message;
        const looksLikeValidationOverflow = err.code === "VALIDATION_ERROR"
            || /request validation failed|campi della richiesta non sono validi/i.test(rawMessage);
        const message = looksLikeValidationOverflow
            ? t("workspace.llmErrors.contextTooLongMessage")
            : rawMessage;
        const title = err.code === "LLM_PROVIDER_API_KEY_MISSING"
            ? t("workspace.llmErrors.configureApiKey")
            : looksLikeValidationOverflow
                ? t("workspace.llmErrors.contextTooLong")
                : t("workspace.llmErrors.providerCallError");
        const shouldOpenDialog = Boolean(err.code?.startsWith("LLM_") || looksLikeValidationOverflow);

        addNotification({
            label: err.code === "LLM_PROVIDER_API_KEY_MISSING" ? t("workspace.llmErrors.providerNotConfigured") : t("workspace.llmErrors.generic"),
            status: "error",
            message,
        });

        if (shouldOpenDialog) {
            setLlmErrorDialog({
                title,
                message,
                code: err.code,
                provider,
                model,
                keyEnvironmentVariable,
            });
        }

        return t("workspace.llmErrors.errorWithStatus", { status: err.status, message });
    }, [addNotification, currentProvider?.provider, selectedModel]);

    const previewHtml = previewAssetResolved?.sourceHtml === editorHtml && previewAssetResolved.sourceCss === editorCss
        ? previewAssetResolved.html
        : editorHtml;
    const previewCss = previewAssetResolved?.sourceHtml === editorHtml && previewAssetResolved.sourceCss === editorCss
        ? previewAssetResolved.css
        : editorCss;

        const previewResult = previewHtml || previewCss || editorJs
        ? buildPreviewDoc(
                        previewHtml,
                        previewCss,
                        editorJs,
                        undefined,
                        siteDataPreview.data !== undefined ? { data: siteDataPreview.data } : {},
          )
        : null;
    const previewDoc = previewResult?.doc ?? "";
    const previewQuality = previewResult?.quality ?? "none";

    // Inject inspect infrastructure script so the iframe is always ready to receive postMessages.
    // When EDIT mode is active, also inject PF_EDIT_SCRIPT for contentEditable WYSIWYG.
    // Memoized to prevent spurious srcDoc changes (and iframe reloads) on unrelated re-renders.
    const previewDocWithInspect = useMemo(() => {
        if (!previewDoc) return "";
        const scripts = PF_INSPECT_SCRIPT + (editMode ? PF_EDIT_SCRIPT : "");
        return previewDoc.includes("</body>")
            ? previewDoc.replace(/<\/body>/i, `${scripts}</body>`)
            : `${previewDoc}${scripts}`;
    }, [previewDoc, editMode]);



    useEffect(() => {
        if (llmErrorDialog?.code === "LLM_PROVIDER_API_KEY_MISSING" && !currentProviderMissingKey) {
            setLlmErrorDialog(null);
        }
    }, [currentProviderMissingKey, llmErrorDialog?.code]);

    function setUserAutoOptimize(next: React.SetStateAction<boolean>) {
        autoOptimizeSuppressedByHandoffRef.current = false;
        setAutoOptimize(next);
    }

    function restoreAutoOptimizeAfterAutomatedArtifact() {
        if (!autoOptimizeSuppressedByHandoffRef.current) return;
        autoOptimizeSuppressedByHandoffRef.current = false;
        setAutoOptimize(true);
    }

    /** Reads the conversation and the versions back from the store after a turn the worker finished. */
    async function reloadAfterBackgroundTurn() {
        if (!token || !activeConvId) return;
        try {
            const res = await getConversation(token, projectId, activeConvId);
            setActiveConv(res.conversation);
        } catch { /* the next load shows it */ }
        await loadSnapshots(token);
    }

    // A turn the worker is still generating for this conversation (the page was left and opened
    // again, or opened in another tab): follow it here, and read the result back when it is done.
    useEffect(() => {
        if (!token || !activeConvId || sending) return;
        let cancelled = false;
        const controller = new AbortController();
        void (async () => {
            const found = await getActiveWorkspaceTurn(token, projectId, activeConvId).catch(() => null);
            if (cancelled || !found?.run) return;
            abortControllerRef.current = controller;
            setSending(true);
            setActiveOperation("chat");
            setDraftAnswer(found.run.progress?.previewText ?? "");
            const api: BackgroundTurnApi = {
                start: () => Promise.reject(new Error("not used")),
                get: (id) => getBackgroundRun(token, id),
                result: (id) => getBackgroundRunResult(token, id),
                cancel: (id) => cancelBackgroundRun(token, id),
            };
            try {
                await followBackgroundTurn(api, found.run, controller.signal, (run) => {
                    if (run.progress?.previewText) setDraftAnswer(run.progress.previewText);
                    if (run.progress) setTurnGeneratedChars(run.progress.generatedChars);
                });
            } catch (error) {
                if (!(error instanceof BackgroundTurnResultGone) && !(error instanceof Error && error.name === "AbortError")) {
                    setError(presentLlmError(error));
                }
            } finally {
                if (!cancelled) {
                    await reloadAfterBackgroundTurn();
                    abortControllerRef.current = null;
                    setSending(false);
                    setActiveOperation(null);
                    setDraftAnswer("");
                    setThinkingText("");
                    setTurnGeneratedChars(0);
                }
            }
        })();
        return () => {
            cancelled = true;
        };
        // Only when the conversation (or the session) changes: a turn sent from this page is followed by handleSend.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [token, activeConvId]);

    /**
     * `resend`: the same message again with another model — the context-too-large dialog. The
     * message is sent as it was (already optimized, no second optimizer pass) and the model is the
     * one picked there, not the selector's value of this render.
     */
    async function handleSend(e?: React.FormEvent, resend?: { content: string; provider: string; model: string }, editorChoiceMade = false) {
        e?.preventDefault();
        let content = resend ? resend.content : prompt.trim();
        if (!content || !token || sending || conversationLoading || optimizingPrompt) return;

        // A turn on a saved version is evolved from that version, not from the editor: unsaved
        // editor changes would be left out silently. Hold the turn and let the user choose.
        if (!resend && !editorChoiceMade) {
            const baseId = selectedBackendSnapshotIdRef.current;
            const held = hasUnsavedEditorChanges({
                editor: { html: editorHtml, css: editorCss, js: editorJs },
                base: baseId ? previewSnapshotsRef.current.find((snapshot) => snapshot.id === baseId)?.artifacts : null,
                focused: (inspectMode && !!selectedElement) || Boolean(codeEditorSelection && previewTab !== "preview"),
            });
            if (held) {
                setUnsavedEditorHeld(true);
                return;
            }
        }
        const dispatchProviderId = resend?.provider ?? selectedProvider;
        const dispatchModel = resend?.model ?? selectedModel;
        const dispatchProvider = providersCatalog.find((p) => p.provider === dispatchProviderId) ?? null;

        // Auto-optimize pipeline: run optimizer first, then send with the result.
        // The ref wins over the state: a handoff that arrives asynchronously (the I15 run fetch)
        // sets it after this component has already rendered with autoOptimize = true.
        if (!resend && autoOptimize && !autoOptimizeSuppressedByHandoffRef.current) {
            const optimized = await runOptimizeAsync(content);
            if (optimized === null) return; // aborted or failed — don't send
            content = optimized;
        }

        setPrompt("");
        setSending(true);
        setActiveOperation("chat");
        setError(null);
        setThinkingText("");
        setDraftAnswer("");
        setTurnGeneratedChars(0);
        setIsUserScrolled(false);
        setStreamPromptTokens(Math.max(1, Math.round(content.length / 4)));
        setStreamUsageTokens(null);

        const abortController = new AbortController();
        abortControllerRef.current = abortController;

        let trackedConversationId: string | null = activeConvId;
        let trackedUserMessageId: string | null = null;
        const streamStartedAt = Date.now();
        const notifId = addNotification({
            label: inspectMode ? t("workspace.notifications.llm.labelFocus") : t("workspace.notifications.llm.label"),
            status: "running",
            message: inspectMode
                ? t("workspace.notifications.llm.runningFocus")
                : t("workspace.notifications.llm.running"),
        });

        try {
            const convId = activeConvId;
            if (!convId) {
                throw new Error("Conversation not loaded yet");
            }

            const res = await addMessage(token, projectId, convId, {
                role: "user",
                content,
            });
            const userMessageId = res.message.id;
            trackedConversationId = convId;
            trackedUserMessageId = userMessageId;
            setActiveConv((prev) =>
                prev ? { ...prev, messages: [...prev.messages, res.message] } : prev
            );

            if (!convId) {
                throw new Error("Conversation ID not available");
            }

            // Build a compact conversation history for the backend.
            // Long conversations and full artifact payloads can push the request over the
            // provider/validation budget, so we always keep only a small, recent memory window.
            const historyMaxMessages = Math.max(2, Math.min(chatDefaults.historyMaxMessages ?? 8, inspectMode ? 6 : 8));
            const historyMessageMaxChars = Math.max(300, Math.min(chatDefaults.historyMessageMaxChars ?? 1200, inspectMode ? 900 : 1200));
            const history = (activeConv?.messages ?? [])
                .filter((m): m is MessageDto & { role: "user" | "assistant" } =>
                    m.role === "user" || m.role === "assistant"
                )
                .slice(-historyMaxMessages)
                .map((m) => {
                    if (m.role === "assistant") {
                        const s = m.metadata?.chatStructured;
                        const compact = s
                            ? [s.summary, ...(s.bullets ?? [])].filter(Boolean).join(" | ")
                            : m.content;
                        return { role: "assistant" as const, content: compact.trim().slice(0, historyMessageMaxChars) };
                    }
                    return { role: "user" as const, content: m.content.trim().slice(0, historyMessageMaxChars) };
                })
                .filter((m) => m.content.length > 0);

            // WP1 step 2 (SESSION_TRACING_EXECUTION_PLAN.md (retired)) — activeBaselineSnapshot
            // is the sole source of the artifact sent as the base of the next generation. See
            // the comment on `artifacts` above: step 1 already guarantees a snapshot exists (or
            // that none does, and there is nothing to send) before a message can enter state, so
            // metadata.generatedArtifacts is never needed here either.
            const currentArtifactsSource =
                editorHtml || editorCss || editorJs
                    ? { html: editorHtml, css: editorCss, js: editorJs }
                    : activeBaselineSnapshot?.artifacts;
            // A follow-up on a saved version is evolved from that version as stored, read whole by
            // the server from `artifactBase`. A focused edit is too (LOCATE_AND_EDIT_ASSISTANT_SPEC.md
            // §6, P0): the request carries only the files the editor changed and has not saved,
            // whole — the server puts them in place of the stored ones. Nothing is cut here: a
            // version too large for the model is refused with ARTIFACT_CONTEXT_TOO_LARGE.
            const isFocusedRequest = inspectMode && !!selectedElement;
            const focusRequested = isFocusedRequest || Boolean(codeEditorSelection && previewTab !== "preview");
            const baseSnapshotId = selectedBackendSnapshotIdRef.current;
            const storedBase = baseSnapshotId
                ? previewSnapshotsRef.current.find((snapshot) => snapshot.id === baseSnapshotId)?.artifacts
                : undefined;
            const currentArtifacts = (() => {
                if (!currentArtifactsSource) return undefined;
                if (!focusRequested) {
                    if (baseSnapshotId) return undefined;
                    return {
                        html: (currentArtifactsSource.html ?? "").slice(0, 20000),
                        css: (currentArtifactsSource.css ?? "").slice(0, 10000),
                        js: (currentArtifactsSource.js ?? "").slice(0, 10000),
                    };
                }
                const files = {
                    html: currentArtifactsSource.html ?? "",
                    css: currentArtifactsSource.css ?? "",
                    js: currentArtifactsSource.js ?? "",
                };
                if (!baseSnapshotId || !storedBase) return files;
                const unsaved: { html?: string; css?: string; js?: string } = {};
                for (const file of ["html", "css", "js"] as const) {
                    if (files[file] !== (storedBase[file] ?? "")) unsaved[file] = files[file];
                }
                return unsaved;
            })();

            // Build focusContext from active inspect selection or code editor selection
            const focusContext: LlmFocusContext | undefined = (() => {
                if (inspectMode) {
                    const safeSelectedElement = sanitizeSelectedElementForFocus(selectedElement);
                    if (safeSelectedElement) {
                        return {
                            mode: "preview-element" as const,
                            targetType: getElementTargetType(safeSelectedElement.tag, safeSelectedElement.mediaMode),
                            userIntent: content,
                            selectedElement: safeSelectedElement,
                        };
                    }
                }
                if (codeEditorSelection && previewTab !== "preview") {
                    return {
                        mode: "code-selection" as const,
                        targetType: codeEditorSelection.language,
                        codeSelection: codeEditorSelection,
                    };
                }
                return undefined;
            })();

            if (dispatchProvider?.requiresKey && !dispatchProvider.hasApiKeyConfigured) {
                throw new ApiError(503, {
                    error: t("workspace.llmErrors.providerKeyMissing", { provider: dispatchProvider.provider }),
                    code: "LLM_PROVIDER_API_KEY_MISSING",
                    status: 503,
                    userMessage: t("workspace.llmErrors.providerKeyMissing", { provider: dispatchProvider.provider }),
                    details: {
                        provider: dispatchProvider.provider,
                        model: dispatchModel || undefined,
                        keyEnvironmentVariable: dispatchProvider.keyEnvironmentVariable,
                    },
                });
            }

            const attachedAssetIds = chatAttachedFiles.map((file) => file.id).slice(0, maxChatAttachments);
            // AL-040/042 — the version this turn is based on, declared on the generation request
            // itself: the server persists the turn (BACKGROUND_RUNS.md §3.1) and verifies this
            // base when it commits the version. Read at send time, i.e. the version whose
            // artifacts were sent as currentArtifacts above.
            const generationBaseId = selectedBackendSnapshotIdRef.current ?? undefined;
            const artifactBase = generationBaseId
                ? { parentSnapshotId: generationBaseId, baseContentHash: certifiedHashOf(generationBaseId) }
                : undefined;
            // The turn is carried by the server's worker (BACKGROUND_RUNS.md §8): leaving the page
            // does not stop it. The workspace follows the run, shows the latest generated text, and
            // applies the result — the same object the stream used to end with — exactly as before.
            let llm: Awaited<ReturnType<typeof llmChatPreview>>;
            const turnApi: BackgroundTurnApi = {
                start: (input) => startWorkspaceTurnRun(token, projectId, input),
                get: (id) => getBackgroundRun(token, id),
                result: (id) => getBackgroundRunResult(token, id),
                cancel: (id) => cancelBackgroundRun(token, id),
            };
            const turnRequest = {
                message: content,
                assetIds: attachedAssetIds.length > 0 ? attachedAssetIds : undefined,
                provider: dispatchProviderId || undefined,
                model: dispatchModel || undefined,
                capability: chatDefaults.capability,
                pipelineRole: chatDefaults.pipelineRole,
                temperature: chatDefaults.temperature,
                // Fallback source for Layer L when the project has no persisted output
                // language; the backend still prioritises project.outputLanguage over this.
                uiLanguage: i18n.language?.split("-")[0] || undefined,
                history,
                currentArtifacts,
                focusContext,
                pipelineRunId: pipelineRunIdRef.current || undefined,
                conversationId: convId,
                artifactBase,
            };
            const onTurnUpdate = (run: BackgroundRunDto) => {
                if (run.progress?.previewText) setDraftAnswer(run.progress.previewText);
                if (run.progress) setTurnGeneratedChars(run.progress.generatedChars);
            };
            try {
                llm = await runWorkspaceTurn(turnApi, { request: turnRequest, userMessageId }, abortController.signal, onTurnUpdate);
            } catch (turnErr) {
                if (turnErr instanceof Error && turnErr.name === "AbortError") {
                    updateNotification(notifId, {
                        label: t("workspace.notifications.llm.abortedLabel"),
                        status: "error",
                        message: t("workspace.notifications.llm.aborted"),
                    });
                    setThinkingText("");
                    setDraftAnswer("");
                    return;
                }
                if (turnErr instanceof BackgroundTurnResultGone) {
                    // Done, but its result is no longer kept: the turn is in the store; read it back.
                    await reloadAfterBackgroundTurn();
                    updateNotification(notifId, { status: "done", message: t("workspace.notifications.llm.doneLabel") });
                    setThinkingText("");
                    setDraftAnswer("");
                    return;
                }
                const retryWithoutFocusContext = Boolean(focusContext && isFocusContextValidationError(turnErr));
                if (!retryWithoutFocusContext) throw turnErr;
                clearSelectedElement();
                addNotification({
                    label: t("workspace.notifications.focusPatch.limitedLabel"),
                    status: "error",
                    message: t("workspace.notifications.focusPatch.limited"),
                });
                llm = await runWorkspaceTurn(
                    turnApi,
                    { request: { ...turnRequest, focusContext: undefined }, userMessageId },
                    abortController.signal,
                    onTurnUpdate,
                );
            }
            if (llm.usage) setStreamUsageTokens(llm.usage);

            // The engine persisted the turn itself (BACKGROUND_RUNS.md §3.1): the assistant message
            // (role "error" for an unparseable generation, so it never feeds back as history) and,
            // when the turn produced a usable artifact, the version, committed through the same
            // CommitArtifactVersion as every other write. The client no longer writes either, so
            // the workspace and the background worker leave exactly the same turn behind.
            const persistedTurn = llm.persisted;
            if (!persistedTurn) {
                throw new Error("The generation was not persisted (no conversation on the request)");
            }
            const assistantSaved = { message: persistedTurn.assistantMessage };

            // Keep promptOpsSummary in sync so the workspace header total cost
            // reflects chat costs immediately (backend now writes chat to PromptExecutionLog).
            setPromptOpsSummary((prev) => ({
                totalCost: prev.totalCost + (llm.costEstimate?.amount ?? 0),
                totalTokens: prev.totalTokens + (llm.usage?.totalTokens ?? 0),
                runs: prev.runs + 1,
            }));

            // WP1 step 1 (SESSION_TRACING_EXECUTION_PLAN.md (retired)) — the assistant message
            // must not reach `activeConv` state until the PreviewSnapshot it produced (if any)
            // already exists. Before this reorder, the message was pushed into state right here,
            // and the snapshot commit + list refresh ran afterwards; any render in that gap —
            // most visibly a conversation's very first generation, when previewSnapshots is still
            // empty and selectedBackendSnapshot/activeBaselineSnapshot both resolve to nothing —
            // showed a "latest assistant message" with no snapshot backing it yet. That gap is
            // exactly what the metadata.generatedArtifacts live fallback existed to paper over.
            // Committing the snapshot (or establishing that this turn produces none) before the
            // message enters state closes the gap instead of masking it.
            const addAssistantMessageToConv = (message: MessageDto) => {
                setActiveConv((prev) =>
                    prev
                        ? {
                            ...prev,
                            totalTokens: prev.totalTokens + (llm.usage?.totalTokens ?? 0),
                            totalCost: (prev.totalCost ?? 0) + (llm.costEstimate?.amount ?? 0),
                            messages: [...prev.messages, message],
                        }
                        : prev
                );
            };

            let previewVersionSaved = false;

            // The server now diagnoses invalid JavaScript at the moment the artifact is produced,
            // not only when a write is attempted. Saying so here is the difference between "the
            // reply arrived and the preview never changed" and "the model broke the script, ask it
            // to fix line N" — the second is something the user can act on, and it arrives before
            // they go looking for a preview that will never come.
            if (llm.generatedJavaScriptError) {
                const js = llm.generatedJavaScriptError;
                // The evidence, not just the verdict. A bare "Unexpected token ')'" leaves the user
                // scrolling thirty thousand characters of generated code; the line number and the
                // line itself are something they can paste straight back into the chat.
                const where = js.line
                    ? ` — riga ${js.line}${js.column ? `:${js.column}` : ""}${js.sourceLine ? `: ${js.sourceLine}` : ""}`
                    : "";
                addNotification({
                    label: t("workspace.notifications.snapshot.invalidJsLabel", "Artefatto danneggiato"),
                    status: "error",
                    message: t("workspace.notifications.snapshot.invalidJs",
                        "Il modello ha prodotto JavaScript non valido, quindi la versione non è stata salvata e l'anteprima resta quella precedente. Chiedi in chat di correggere lo script.")
                        + ` (${js.message})${where}`,
                });
            }

            // The version (if any) was committed by the server with the turn. It decides exactly
            // as this client used to: only non-empty html from a successful parse is a version —
            // never a parse failure (empty artifacts) nor an unapplied focus patch (the base,
            // unchanged) — so the active baseline is never corrupted (FOCUSED_EDIT_SPEC isActive
            // invariant). A refused write comes back as snapshotError and is handled below exactly
            // as a refused client commit was.
            if (persistedTurn.snapshot) {
                {
                    const snap = { snapshot: persistedTurn.snapshot };
                    // Keep the certification current without waiting for the list to reload, so
                    // the next write in this interaction declares the version just produced.
                    previewSnapshotsRef.current = [
                        snap.snapshot,
                        ...previewSnapshotsRef.current.filter((snapshot) => snapshot.id !== snap.snapshot.id),
                    ];
                    // Cache thumbnail and prompt excerpt locally for ProjectCard display
                    saveThumbnail(projectId, {
                        html: llm.structured?.artifacts?.html ?? "",
                        css: llm.structured?.artifacts?.css ?? "",
                        js: llm.structured?.artifacts?.js ?? "",
                    });
                    savePromptExcerpt(projectId, llm.promptingTrace?.prePromptTemplate);
                    incrementSnapCount(projectId);

                    // Fetch updated snapshot list inline so we can batch ALL state updates
                    // into ONE React render. If we called loadSnapshots() (which does its own
                    // setSelectedBackendSnapshotId internally), React would fire an intermediate
                    // render where artifactsKey already points to the new snapshot but
                    // editorHtml/Css/Js still hold the old values — causing the iframe to remount
                    // with blank/stale content. By collecting all setStates here in a single
                    // synchronous block React 18 batches them into one render, so the iframe
                    // remounts with the correct srcDoc on the very first attempt.
                    let freshSnapshots: PreviewSnapshot[] = [];
                    try {
                        const res = await listPreviewSnapshots(token, projectId);
                        freshSnapshots = res.snapshots;
                    } catch { /* silent — snapshot list is supplementary */ }

                    // --- single batched render from here ---
                    // Use snapshot artifacts (which have data-pf-id injected by the server)
                    // instead of the raw LLM response so the iframe DOM and the next
                    // request's currentArtifacts include stable IDs for focused editing.
                    const snapArt = snap.snapshot.artifacts;
                    setPreviewSnapshots(freshSnapshots);
                    setSelectedBackendSnapshotId(snap.snapshot.id);
                    setEditorHtml(snapArt?.html ?? llm.structured?.artifacts?.html ?? "");
                    setEditorCss(snapArt?.css ?? llm.structured?.artifacts?.css ?? "");
                    setEditorJs(snapArt?.js ?? llm.structured?.artifacts?.js ?? "");
                    // The message enters state already carrying the snapshotId it produced —
                    // there is no intermediate render where one exists without the other.
                    addAssistantMessageToConv(buildAssistantMessageForConv(assistantSaved.message, snap.snapshot));
                    // Spinner cleared by iframe onLoad; fallback timeout in case user is on another tab
                    setPreviewRefreshing(true);
                    setPreviewPending(true);
                    setTimeout(() => {
                        setPreviewRefreshing(false);
                    }, 3000);
                    previewVersionSaved = true;
                }
            } else if (persistedTurn.snapshotError) {
                {
                    const refusal = persistedTurn.snapshotError;
                    const err = new ApiError(refusal.status, {
                        error: refusal.userMessage,
                        code: refusal.code,
                        status: refusal.status,
                        userMessage: refusal.userMessage,
                        details: refusal.details,
                    });
                    // AL-042 — a refused base is not "snapshot persistence is optional": the
                    // model produced a version that could not be attached to what the user is
                    // looking at, and they need to know before they build on it.
                    const handled = await handleStaleArtifactBase(err);

                    // Everything else used to be swallowed here, and that was survivable only
                    // while metadata.generatedArtifacts still held a second copy the preview
                    // could fall back on. WP1 removed that copy — correctly, the two disagreed —
                    // so a silent failure now means the generation completes, the user is
                    // charged, and the preview simply never updates with nothing said. That is
                    // the worst of both: the work is done, paid for, and invisible.
                    //
                    // The chat still works without the snapshot, so this stays non-blocking. But
                    // it is reported, and it is logged with the payload sizes, because the first
                    // time this happened the error existed nowhere and the cause had to be
                    // guessed at from what survived in the database.
                    if (!handled) {
                        const detail = err.userMessage ?? err.message;
                        // The commonest real cause, measured: the server refuses to store an
                        // artifact whose JavaScript does not parse (422
                        // INVALID_GENERATED_JAVASCRIPT). That refusal is correct — storing it
                        // would activate a version whose scripts are broken — but it used to be
                        // invisible twice over: swallowed here, and papered over by the preview
                        // falling back to metadata.generatedArtifacts, which displayed the very
                        // artifact the server had just rejected. The fallback is gone; the
                        // silence must go with it.
                        const invalidJs = err.code === "INVALID_GENERATED_JAVASCRIPT";
                        console.error("[snapshot] version refused — the preview will not update", {
                            projectId,
                            conversationId: convId,
                            messageId: assistantSaved.message.id,
                            promptExecutionId: llm.promptExecutionId,
                            htmlChars: (llm.structured?.artifacts?.html ?? "").length,
                            cssChars: (llm.structured?.artifacts?.css ?? "").length,
                            jsChars: (llm.structured?.artifacts?.js ?? "").length,
                            error: detail,
                        });
                        addNotification({
                            label: t("workspace.notifications.snapshot.commitFailedLabel",
                                "L'anteprima non è stata salvata"),
                            status: "error",
                            message: (invalidJs
                                ? t("workspace.notifications.snapshot.invalidJs",
                                    "Il modello ha prodotto JavaScript non valido, quindi la versione non è stata salvata e l'anteprima resta quella precedente. Chiedi in chat di correggere lo script.")
                                : t("workspace.notifications.snapshot.commitFailed",
                                    "La generazione è riuscita ma la versione non è stata registrata, quindi l'anteprima resta quella precedente. La risposta è nella chat."))
                                + ` (${detail})`,
                        });
                    }

                    // The message was already persisted server-side; it still has to reach
                    // state even though no snapshot backs it this time.
                    addAssistantMessageToConv(assistantSaved.message);
                }
            } else {
                // No snapshot applies to this turn (plain chat reply, parse error, or an
                // unapplied focus patch) — nothing to wait for, add the message directly.
                addAssistantMessageToConv(assistantSaved.message);
            }

            // When focused-mode JSON parsing failed entirely, notify the user
            // and suggest switching model — the page was left untouched.
            if (llm.focusPatchParseError && focusContext?.mode === "preview-element") {
                clearSelectedElement();
                setEditorSelectionLabel("");
                addNotification({
                    label: t("workspace.notifications.focusPatch.parseErrorLabel"),
                    status: "error",
                    message: t("workspace.notifications.focusPatch.parseError"),
                });
            }

            // Inform the user when a focused-patch merge failed on the server.
            // This happens when the element's data-pf-id is stale (e.g. the active
            // snapshot was replaced without the element being re-selected) and all
            // text-matching fallbacks also failed.  The selection is cleared so the
            // next focused-edit starts fresh with a valid anchor.
            if (llm.focusPatchApplied === false && focusContext?.mode === "preview-element") {
                clearSelectedElement();
                setEditorSelectionLabel("");
                addNotification({
                    label: t("workspace.notifications.focusPatch.notAppliedLabel"),
                    status: "error",
                    message: t("workspace.notifications.focusPatch.notApplied"),
                });
            }

            // Initial/full generation whose JSON could not be parsed: nothing was saved.
            if (llm.generationParseError) {
                addNotification({
                    label: t("workspace.notifications.llm.parseErrorLabel"),
                    status: "error",
                    message: t("workspace.notifications.llm.parseError"),
                });
            }

            if (userMessageId) {
                await logBackgroundTask(token, projectId, convId, userMessageId, {
                    type: "llm_chat_preview",
                    pipelineProfile: llm.simulated ? "preview-simulated" : "preview-live",
                    input: { prompt: content, role: "dialogue", responseFormatVersion: promptConfigVersion },
                    output: {
                        provider: llm.provider,
                        model: llm.model,
                        durationMs: llm.durationMs,
                        simulated: llm.simulated,
                        hasArtifacts: Boolean(llm.structured?.artifacts),
                            estimatedCost: llm.costEstimate,
                    },
                        tokenUsage: llm.usage,
                        costEstimate: llm.costEstimate,
                    status: "completed",
                });
            }

            updateNotification(notifId, {
                label: (llm.focusPatchParseError || llm.generationParseError)
                    ? t("workspace.notifications.focusPatch.parseResponseLabel")
                    : llm.focusPatchApplied
                        ? t("workspace.notifications.focusPatch.appliedLabel")
                        : previewVersionSaved
                            ? t("workspace.notifications.snapshot.newVersionLabel")
                            : t("workspace.notifications.llm.doneLabel"),
                status: (llm.focusPatchParseError || llm.generationParseError) ? "error" : "done",
                message: (llm.focusPatchParseError || llm.generationParseError)
                    ? t("workspace.notifications.focusPatch.parseResponseMessage")
                    : llm.focusPatchApplied
                        ? t("workspace.notifications.focusPatch.appliedMessage")
                        : previewVersionSaved
                            ? t("workspace.notifications.snapshot.newVersionMessage")
                            : t("workspace.notifications.llm.doneMessage", { provider: llm.provider, model: llm.model }),
            });

            if (previewVersionSaved) {
                restoreAutoOptimizeAfterAutomatedArtifact();
            }

            setThinkingText("");
            setDraftAnswer("");
        } catch (err) {
            const msg = presentLlmError(err);
            setError(msg);
            // The whole version does not fit this model: offer the models it fits in.
            const contextTooLarge = readContextTooLarge(err);
            if (contextTooLarge) setContextRefusal({ ...contextTooLarge, content });
            updateNotification(notifId, {
                label: t("workspace.notifications.llm.abortedLabel"),
                status: "error",
                message: msg,
            });

            // The catalog is the source of truth for what may be dispatched, and this tab may be
            // holding a list from before an operator switched something off. Re-read it and let
            // the selector fall back to something that is actually available, rather than leaving
            // the user to press send again on the same dead model.
            if (err instanceof ApiError && err.code === MODEL_NOT_AVAILABLE && token) {
                try {
                    const refreshed = await getLlmProviders(token);
                    setProvidersCatalog(refreshed.providers.filter((provider) => provider.isActive));
                } catch {
                    // Leave the stale list rather than blanking the selector on a second failure.
                }
            }

            // A failed background turn is already recorded in the conversation by the server.
            if (token && trackedConversationId && !(err instanceof BackgroundTurnError)) {
                try {
                    const errorSaved = await addMessage(token, projectId, trackedConversationId, {
                        role: "error",
                        content: msg,
                    });

                    setActiveConv((prev) =>
                        prev ? { ...prev, messages: [...prev.messages, errorSaved.message] } : prev
                    );
                } catch {
                    // keep initial error
                }
            }

            if (token && trackedConversationId && trackedUserMessageId) {
                try {
                    await logBackgroundTask(token, projectId, trackedConversationId, trackedUserMessageId, {
                        type: "llm_chat_preview",
                        pipelineProfile: "preview-live",
                        input: { prompt: content, role: "dialogue", responseFormatVersion: promptConfigVersion },
                        output: { durationMs: Date.now() - streamStartedAt },
                        error: msg,
                        status: "failed",
                    });
                } catch {
                    // keep initial error
                }
            }
        } finally {
            abortControllerRef.current = null;
            setSending(false);
            setActiveOperation(null);
            setTurnGeneratedChars(0);
        }
    }

    // Core optimization runner — returns optimized prompt or null on failure/abort.
    // Does NOT set prompt state; callers decide what to do with the result.
    async function runOptimizeAsync(original: string): Promise<string | null> {
        if (!token || !original || optimizingPrompt || conversationLoading) return null;

        // An empty conversation means this is the opening brief and the optimizer should enrich
        // it with the full project context. Anything else is a revision instruction: the history
        // and the system prompt layers already carry that context on every send, so enriching it
        // again here turns "add some text, the contrast is poor" into a fresh project brief and
        // the user's actual request never reaches the model.
        const optimizeMode: "initial" | "follow-up" =
            (activeConv?.messages.length ?? 0) > 0 ? "follow-up" : "initial";

        let trackedConversationId: string | null = activeConvId;
        let trackedUserMessageId: string | null = null;
        const notifId = addNotification({
            label: t("workspace.notifications.promptOptimizer.label"),
            status: "running",
            message: t("workspace.notifications.promptOptimizer.running"),
        });
        const abortController = new AbortController();
        abortControllerRef.current = abortController;

        setOptimizingPrompt(true);
        setActiveOperation("prompt-optimizer");
        setError(null);
        setThinkingText("");
        setDraftAnswer("");
        setIsUserScrolled(false);
        setStreamPromptTokens(Math.max(1, Math.round(original.length / 4)));
        setStreamUsageTokens(null);

        try {
            const convId = activeConvId;
            if (!convId) throw new Error("Conversation not loaded yet");

            const userSaved = await addMessage(token, projectId, convId, {
                role: "user",
                content: original,
                metadata: {
                    operation: {
                        kind: "prompt_optimizer_request",
                        mode: "operational",
                        target: "input",
                        label: t("workspace.notifications.promptOptimizer.inputLabel"),
                        suppressArtifacts: true,
                    },
                },
            });
            trackedConversationId = convId;
            trackedUserMessageId = userSaved.message.id;
            setActiveConv((prev) =>
                prev ? { ...prev, messages: [...prev.messages, userSaved.message] } : prev
            );

            let finalResult: OptimizePromptResult | null = null;

            await streamOptimizePrompt(
                token,
                projectId,
                {
                    rawPrompt: original,
                    assetIds: chatAttachedFiles.map((file) => file.id).slice(0, maxChatAttachments),
                    conversationId: convId,
                    provider: selectedProvider || undefined,
                    model: selectedModel || undefined,
                    pipelineRunId: pipelineRunIdRef.current || undefined,
                    optimizeMode,
                },
                (event) => {
                    if (event.type === "thinking") { setThinkingText((prev) => prev + event.content); return; }
                    if (event.type === "answer") { setDraftAnswer((prev) => `${prev}${event.content}`); return; }
                    if (event.type === "done") {
                        finalResult = event.result;
                        if (event.result.usage) setStreamUsageTokens(event.result.usage);
                        return;
                    }
                    if (event.type === "error") {
                        throw new ApiError(event.error?.status ?? 502, event.error ?? { error: event.message });
                    }
                },
                abortController.signal
            );

            if (!finalResult) throw new Error("Optimizer stream ended without final payload");

            const result = finalResult;
            setPromptOpsSummary((prev) => ({
                totalCost: prev.totalCost + (result.costEstimate?.amount ?? 0),
                totalTokens: prev.totalTokens + (result.usage?.totalTokens ?? 0),
                runs: prev.runs + (result.skipped ? 0 : 1),
            }));

            const assistantSaved = await addMessage(token, projectId, convId, {
                role: "assistant",
                content: (result.optimizedPrompt?.trim() || "Prompt ottimizzato pronto.").slice(0, 50000),
                metadata: {
                    model: result.model,
                    provider: result.provider,
                    executionTimeMs: result.durationMs,
                    finishReason: result.finishReason,
                    rawResponse: result.rawResponse,
                    promptingTrace: result.promptingTrace as MessageDto["metadata"]["promptingTrace"],
                    tokenUsage: result.usage,
                    costEstimate: result.costEstimate,
                    operation: {
                        kind: "prompt_optimizer",
                        mode: "operational",
                        target: "input",
                        label: t("workspace.notifications.promptOptimizer.outputLabel"),
                        suppressArtifacts: true,
                    },
                },
            });

            setActiveConv((prev) =>
                prev
                    ? {
                        ...prev,
                        totalTokens: prev.totalTokens + (result.usage?.totalTokens ?? 0),
                        totalCost: (prev.totalCost ?? 0) + (result.costEstimate?.amount ?? 0),
                        messages: [...prev.messages, assistantSaved.message],
                    }
                    : prev
            );

            if (trackedUserMessageId) {
                await logBackgroundTask(token, projectId, convId, trackedUserMessageId, {
                    type: "prompt_optimizer",
                    pipelineProfile: "optimizer-stream",
                    input: { prompt: original },
                    output: {
                        provider: result.provider,
                        model: result.model,
                        durationMs: result.durationMs,
                        target: "input",
                        optimizedPrompt: result.optimizedPrompt,
                    },
                    tokenUsage: result.usage,
                    costEstimate: result.costEstimate,
                    status: "completed",
                });
            }

            updateNotification(notifId, {
                status: "done",
                message: result.skipped
                    ? t("workspace.notifications.promptOptimizer.skipped")
                    : t("workspace.notifications.promptOptimizer.done", { provider: result.provider, model: result.model }),
            });

            return result.optimizedPrompt;

        } catch (err) {
            if (err instanceof Error && err.name === "AbortError") {
                updateNotification(notifId, { label: t("workspace.notifications.promptOptimizer.label"), status: "error", message: t("workspace.notifications.promptOptimizer.aborted") });
                if (token && trackedConversationId) {
                    try {
                        const interruptedSaved = await addMessage(token, projectId, trackedConversationId, {
                            role: "assistant",
                            content: t("workspace.notifications.promptOptimizer.abortedContent"),
                            metadata: {
                                operation: {
                                    kind: "prompt_optimizer",
                                    mode: "operational",
                                    target: "input",
                                    label: t("workspace.notifications.promptOptimizer.outputLabel"),
                                    suppressArtifacts: true,
                                },
                            },
                        });
                        setActiveConv((prev) =>
                            prev ? { ...prev, messages: [...prev.messages, interruptedSaved.message] } : prev
                        );
                    } catch { /* non-blocking */ }
                }
                return null;
            }

            const msg = err instanceof ApiError ? presentLlmError(err) : err instanceof Error ? err.message : "Prompt optimization failed";
            setError(msg);

            if (token && trackedConversationId) {
                try {
                    const errorSaved = await addMessage(token, projectId, trackedConversationId, { role: "error", content: `Optimize prompt: ${msg}` });
                    setActiveConv((prev) => prev ? { ...prev, messages: [...prev.messages, errorSaved.message] } : prev);
                } catch { /* keep initial error only */ }
            }

            if (token && trackedConversationId && trackedUserMessageId) {
                try {
                    await logBackgroundTask(token, projectId, trackedConversationId, trackedUserMessageId, {
                        type: "prompt_optimizer",
                        pipelineProfile: "optimizer-stream",
                        input: { prompt: original },
                        error: msg,
                        status: "failed",
                    });
                } catch { /* non-blocking */ }
            }

            updateNotification(notifId, { label: t("workspace.notifications.promptOptimizer.label"), status: "error", message: msg });
            return null;
        } finally {
            abortControllerRef.current = null;
            setThinkingText("");
            setDraftAnswer("");
            setOptimizingPrompt(false);
            setActiveOperation(null);
        }
    }

    // Manual optimize button: run optimization and update the textarea prompt.
    async function handleOptimizePrompt() {
        const original = prompt.trim();
        if (!original) return;
        const optimized = await runOptimizeAsync(original);
        if (optimized !== null) {
            setPromptRestoreValue(original);
            setPrompt(optimized);
        }
    }

    function handleRestoreOptimizedPrompt() {
        if (!promptRestoreValue) return;
        setPrompt(promptRestoreValue);
        setPromptRestoreValue(null);
    }

    const addChatAttachedFile = useCallback((file: ChatAttachedFile) => {
        setChatAttachedFiles((prev) => {
            if (prev.some((entry) => entry.id === file.id)) return prev;
            const next = [...prev, file];
            return next.slice(-maxChatAttachments);
        });
    }, [maxChatAttachments]);

    const handleChatFileAttach = useCallback(async (files: FileList | File[]) => {
        const tok = getToken();
        if (!tok) return;
        const fileArray = Array.from(files);
        setAttachingFile(true);
        try {
            await Promise.all(fileArray.map(async (file) => {
                const notifId = addNotification({
                    label: file.name,
                    status: "running",
                    message: t("workspace.ui.uploading"),
                });
                try {
                    const existingAsset = projectAssets.find((asset) =>
                        asset.source === "user_upload" &&
                        asset.originalName === file.name &&
                        asset.fileSize === file.size &&
                        asset.mimeType === file.type
                    );
                    const uploadResult = existingAsset
                        ? (existingAsset.useInProject
                            ? { asset: existingAsset }
                            : { asset: (await updateProjectAsset(tok, projectId, existingAsset.id, { useInProject: true })).asset })
                        : await uploadProjectAsset(tok, projectId, file, {
                            useInProject: true,
                            conversationId: activeConvId ?? undefined,
                        });
                    const asset = uploadResult.asset;

                    if (uploadResult.warnings?.length) {
                        uploadResult.warnings.forEach((warning) => {
                            addNotification({
                                label: "Storage",
                                status: "error",
                                message: warning,
                            });
                        });
                    }

                    addChatAttachedFile({ id: asset.id, name: asset.label ?? asset.originalName, mimeType: asset.mimeType, fileSize: asset.fileSize });
                    setProjectAssets((prev) => [asset, ...prev.filter((entry) => entry.id !== asset.id)]);
                    if (asset.mimeType.startsWith("image/")) {
                        setPendingEnrichmentPolling((prev) => prev.includes(asset.id) ? prev : [...prev, asset.id]);
                    }
                    void loadProjectAssets(tok);
                    updateNotification(notifId, { status: "done", message: t("workspace.ui.uploadSuccess") });
                } catch (err) {
                    const msg = (err as { body?: { error?: string } })?.body?.error;
                    updateNotification(notifId, { status: "error", message: msg ?? t("workspace.ui.attachError") });
                }
            }));
        } finally {
            setAttachingFile(false);
        }
    }, [activeConvId, addChatAttachedFile, addNotification, loadProjectAssets, projectAssets, projectId, t, updateNotification]);

    const handleRemoveChatFile = useCallback((assetId: string) => {
        setChatAttachedFiles((prev) => prev.filter((f) => f.id !== assetId));
    }, []);

    // Poll enrichment status for recently uploaded images
    useEffect(() => {
        if (pendingEnrichmentPolling.length === 0) return;
        const tok = getToken();
        if (!tok) return;

        const interval = setInterval(() => {
            void Promise.all(
                pendingEnrichmentPolling.map(async (assetId) => {
                    try {
                        const { asset } = await getProjectAsset(tok, projectId, assetId);
                        const status = asset.enrichmentTrace?.provenance?.enrichmentStatus;
                        if (status === "ready" || status === "failed" || status === "skipped") {
                            setPendingEnrichmentPolling((prev) => prev.filter((id) => id !== assetId));
                            if (status === "ready" && asset.enrichmentTrace?.designSignals) {
                                const ds = asset.enrichmentTrace.designSignals;
                                let suggestion: "logo" | "background" | "icon" = "icon";
                                if (ds.imageCategory === "logo" || ds.hasLogo) {
                                    suggestion = "logo";
                                } else if (
                                    ds.imageCategory === "photograph" ||
                                    ds.imageCategory === "illustration" ||
                                    ds.suggestedWebUse.includes("background") ||
                                    ds.suggestedStyleRole === "background"
                                ) {
                                    suggestion = "background";
                                }
                                const attachedFile = chatAttachedFiles.find((f) => f.id === assetId);
                                setImageSuggestions((prev) => {
                                    if (prev.some((s) => s.assetId === assetId)) return prev;
                                    return [...prev, { assetId, name: attachedFile?.name ?? asset.originalName, suggestion, dismissed: false }];
                                });
                            }
                        }
                    } catch {
                        setPendingEnrichmentPolling((prev) => prev.filter((id) => id !== assetId));
                    }
                })
            );
        }, 3000);

        return () => clearInterval(interval);
    }, [pendingEnrichmentPolling, projectId, chatAttachedFiles]);

    // Voice dictation — browser Web Speech API, language follows i18n selection
    const {
        listening: voiceListening,
        supported: voiceSupported,
        error: voiceError,
        toggle: handleToggleVoiceInput,
    } = useSpeechDictation(prompt, setPrompt, {
        notSupported:  t("workspace.ui.voiceOnlyChrome"),
        micError:      t("workspace.ui.voiceMicError"),
        unavailable:   (code) => t("workspace.ui.voiceUnavailable", { error: code }),
    });

    function handleStop() {
        abortControllerRef.current?.abort();
    }

    const PreviewCanvas = () => (
        <div style={{ display: "flex", flex: 1, minHeight: 0, gap: 0, position: "relative" }}>
            <div style={{
                flex: 1,
                minWidth: 0,
                minHeight: 0,
                position: "relative",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                overflowY: viewportDimensions(previewViewport) ? "auto" : "hidden",
                padding: viewportDimensions(previewViewport) ? "16px 0 24px" : 0,
            }}>
                <div style={{
                    width: viewportDimensions(previewViewport)?.w ?? "100%",
                    height: viewportDimensions(previewViewport)?.h,
                    maxWidth: "100%",
                    flex: viewportDimensions(previewViewport) ? "none" : 1,
                    minHeight: viewportDimensions(previewViewport) ? undefined : 0,
                    position: "relative",
                    display: "flex",
                    flexDirection: "column",
                    transition: "width 0.2s ease, height 0.2s ease",
                    boxShadow: viewportDimensions(previewViewport) ? "0 8px 40px rgba(0,0,0,0.55), 0 0 0 1px var(--border)" : undefined,
                    borderRadius: viewportDimensions(previewViewport) ? "var(--radius)" : undefined,
                    overflow: viewportDimensions(previewViewport) ? "hidden" : undefined,
                }}>
                    {previewRefreshing && (
                        <div
                            style={{
                                position: "absolute",
                                inset: 0,
                                zIndex: 50,
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                background: "rgba(10,15,26,0.52)",
                                borderRadius: "var(--radius)",
                                backdropFilter: "blur(2px)",
                                pointerEvents: "none",
                            }}
                        >
                            <span
                                style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: "0.55rem",
                                    background: "rgba(15,21,35,0.88)",
                                    border: "1px solid var(--border)",
                                    borderRadius: "var(--radius)",
                                    padding: "0.45rem 1rem",
                                    color: "#7dd3fc",
                                    fontSize: "0.82rem",
                                    fontWeight: 600,
                                    boxShadow: "0 4px 16px rgba(0,0,0,0.4)",
                                }}
                            >
                                <span
                                    style={{
                                        width: 14,
                                        height: 14,
                                        border: "2px solid #7dd3fc",
                                        borderTopColor: "transparent",
                                        borderRadius: "50%",
                                        animation: "pf-spin 0.7s linear infinite",
                                        display: "inline-block",
                                        flexShrink: 0,
                                    }}
                                />
                                {t("workspace.ui.previewRefreshing")}
                            </span>
                        </div>
                    )}
                    <iframe
                        key={`${artifactsKey}-${previewForceKey}`}
                        ref={iframeRef}
                        title="preview"
                        srcDoc={previewDocWithInspect}
                        className="workspace-preview-iframe"
                        sandbox="allow-scripts"
                        onLoad={() => {
                            iframeLoadedRef.current = true;
                            setPreviewRefreshing(false);
                            if (inspectMode) {
                                setTimeout(() => {
                                    iframeRef.current?.contentWindow?.postMessage({ type: "pf-inspect", on: true }, "*");
                                }, 100);
                            }
                            if (editMode) {
                                setTimeout(() => {
                                    iframeRef.current?.contentWindow?.postMessage({ type: "pf-edit", on: true }, "*");
                                }, 130);
                            }
                        }}
                    />
                </div>
            </div>
            {/* The new interface lists these images from the dock ("Immagini"), same handlers. */}
            {!uiBeta && editMode && editMediaList.length > 0 && (
                <MediaGrid
                    items={editMediaList}
                    selectedId={editMediaSelectedId}
                    onSelect={selectEditMediaItem}
                    title="🖼 Assets"
                    columns={1}
                    filters={[
                        { key: "img", label: t("workspace.editMediaFilters.images"), match: (i) => i.mediaType === "image" },
                        { key: "bg", label: t("workspace.editMediaFilters.backgrounds"), match: (i) => i.mediaType === "background" },
                    ]}
                    headerActions={
                        <button
                            type="button"
                            onClick={rescanEditMedia}
                            className="bg-transparent border-none cursor-pointer text-muted-foreground text-[0.7rem] px-1 hover:text-foreground transition-colors"
                            title={t("workspace.ui.rescanImages")}
                        >↻</button>
                    }
                    className="w-[160px] min-w-[160px]"
                />
            )}
        </div>
    );

    const PromptCanvas = () => (
        <div
            style={{
                display: "flex",
                flexDirection: "column",
                flex: 1,
                minHeight: 0,
                background: "#0b1220",
            }}
        >
            <div
                style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "0.6rem",
                    padding: "0.35rem 0.75rem",
                    borderBottom: "1px solid var(--border)",
                    flexShrink: 0,
                }}
            >
                <span style={{ color: "var(--text-muted)", fontSize: "0.72rem" }}>
                    {t("workspace.ui.promptPanelDesc")}
                </span>
            </div>
            <div
                style={{
                    flex: 1,
                    overflowY: "auto",
                    padding: "1rem",
                }}
            >
                {/* Session Inspector (docs/specs/SESSION_INSPECTOR_SPEC.md): the project's Vibe /
                    Zero Effort / Generation history, read from the work-sessions endpoints. */}
                {/* Session Inspector (docs/specs/SESSION_INSPECTOR_SPEC.md): the project's Vibe /
                    Zero Effort / Generation history, read from the work-sessions endpoints, plus
                    the sent conversation as a fourth block.

                    The conversation used to render below this panel as a flat section, which meant
                    the Prompt view showed two stacks of prompt layers — the generation's inside the
                    Generation block, and the current turn's loose at the bottom. They read as a
                    duplicate and are not one: after a few chat turns the current turn's system
                    prompt is no longer the generation's. Both now live in the block they belong to
                    (§1: this view "becomes" that history, rather than sitting beside it). */}
                <SessionInspectorPanel
                    projectId={projectId}
                    refreshToken={completedTurnCount}
                    conversation={lastSentTrace?.effectiveSystemPrompt || lastSentMessages.length
                        ? {
                            messages: lastSentMessages,
                            currentTurnSystemPrompt: lastSentTrace?.effectiveSystemPrompt,
                        }
                        : undefined}
                />
            </div>
        </div>
    );

    const versionActions = useVersionActions({
        token,
        projectId,
        snapshots: previewSnapshots,
        loadSnapshots,
        setEditor: useCallback(({ html, css, js }: { html: string; css: string; js: string }) => {
            setEditorHtml(html);
            setEditorCss(css);
            setEditorJs(js);
        }, []),
        setSelectedId: setSelectedBackendSnapshotId,
        markPreviewRefreshing: useCallback(() => setPreviewRefreshing(true), []),
        notifyActivated: useCallback((label: string, message: string) => addNotification({ label, status: "done", message }), [addNotification]),
    });

    // Closing the tab or reloading with unsaved editor changes: the browser's own prompt (its text
    // cannot be customised). New interface only, like the in-app leave guard.
    const unloadBaseId = selectedBackendSnapshotIdRef.current;
    const unsavedForUnload = uiBeta && hasUnsavedEditorChanges({
        editor: { html: editorHtml, css: editorCss, js: editorJs },
        base: unloadBaseId ? previewSnapshots.find((snapshot) => snapshot.id === unloadBaseId)?.artifacts : null,
        focused: false,
    });
    useEffect(() => {
        if (!unsavedForUnload) return;
        const onBeforeUnload = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            event.returnValue = "";
        };
        window.addEventListener("beforeunload", onBeforeUnload);
        return () => window.removeEventListener("beforeunload", onBeforeUnload);
    }, [unsavedForUnload]);
    if (checkingAuth) {
        return <div style={{ padding: "2rem", color: "var(--text-muted)" }}>{t("workspace.ui.checkingSession")}</div>;
    }

    const editorHasUnsavedChanges = () => {
        const baseId = selectedBackendSnapshotIdRef.current;
        return hasUnsavedEditorChanges({
            editor: { html: editorHtml, css: editorCss, js: editorJs },
            base: baseId ? previewSnapshotsRef.current.find((snapshot) => snapshot.id === baseId)?.artifacts : null,
            focused: false,
        });
    };
    /** Leaves the project through the guard (new interface only; the classic workspace never asked). */
    const leaveProject = (go: () => void) => {
        if (uiBeta && editorHasUnsavedChanges()) setLeaveTo(() => go);
        else go();
    };
    const presetLabelOf = (preset: ProjectPreset) => preset.labelIt || preset.label;
    const barSearch: SearchEntry[] = uiBeta
        ? [
            ...barProjects.filter((p) => p.id !== projectId).map((p) => ({ kind: "project" as const, id: p.id, label: p.name })),
            ...presetCatalog.filter((p) => p.id !== "neutral" && p.isActive !== false).map((p) => ({ kind: "template" as const, id: p.id, label: presetLabelOf(p) })),
        ]
        : [];

    /** Tab change of the preview area (shared by the classic tab row and the new toolbar). */
    const selectPreviewTab = (tab: PreviewTabKey) => {
        setPreviewTab(tab);
        if (tab === "preview") {
            setPreviewPending(false);
            if (splitMode) setSplitMode(false);
        }
    };
    // New interface: where the code opens (below / side / full), remembered. Below and side are the
    // same split mode as the classic split button, with a vertical or horizontal orientation.
    const codeLayout = currentCodeLayout(splitMode, preferredCodeLayout);
    const chooseCodeLayout = (layout: CodeLayout) => {
        setPreferredCodeLayout(layout);
        try { window.localStorage.setItem(CODE_LAYOUT_STORAGE_KEY, layout); } catch { /* not remembered */ }
        setSplitMode(layout !== "full");
    };
    /** Opens the code (dock) in the remembered position. */
    const openCodeView = () => {
        selectPreviewTab("html");
        setSplitMode(preferredCodeLayout !== "full");
    };
    /** Inspect on/off: clears the selection and turns EDIT off (shared by both interfaces). */
    const toggleInspectMode = () => {
        if (!hasPreviewArtifacts) return;
        const next = !inspectMode;
        setInspectMode(next);
        clearSelectedElement();
        if (next && editMode) setEditMode(false);
    };

    /** The session model picker: one instance of the logic for the classic header and the composer chip. */
    const renderModelPicker = () => (
        <ProviderModelPicker
            providers={providersCatalog}
            valueProvider={selectedProvider}
            valueModel={selectedModel}
            onChange={({ provider, model }) => {
                setPipelineModelOverride(null);
                setSelectedProvider(provider);
                setSelectedModel(model);
            }}
            preferredCapability="chat"
            disabled={providersCatalog.length === 0 || sending || optimizingPrompt}
            placeholder={t("workspace.ui.providerPlaceholder")}
            className="min-w-[18rem] flex-1"
        />
    );
    /** Naviga / Seleziona / Modifica of the new dock, on the same inspect / edit toggles. */
    const canvasMode: CanvasMode = inspectMode ? "select" : editMode ? "edit" : "nav";
    const setCanvasMode = (mode: CanvasMode) => {
        if (mode === canvasMode) return;
        if (mode === "select") {
            if (editMode) void handleToggleEditMode();
            if (!inspectMode) toggleInspectMode();
        } else if (mode === "edit") {
            if (inspectMode) toggleInspectMode();
            if (!editMode) void handleToggleEditMode();
        } else {
            if (inspectMode) toggleInspectMode();
            if (editMode) void handleToggleEditMode();
        }
    };

    /** The version menu: the same panel and handlers in the classic header and the new bar. */
    const renderVersionMenu = () => (previewSnapshots.length > 0 || loadingSnapshots) ? (
        <SnapshotHistoryPanel
            snapshots={previewSnapshots}
            selectedId={selectedBackendSnapshotId}
            loading={loadingSnapshots}
            publishDeployment={publishDeployment}
            onSelect={versionActions.select}
            onActivate={versionActions.activate}
            onDelete={versionActions.remove}
            onRecover={versionActions.recover}
        />
    ) : null;

    return (
        <div className={uiBeta ? "workspace-outer ws-v2 pt-14" : "workspace-outer"} data-pane={uiBeta ? mobilePane : undefined}>
        {uiBeta ? (
            <AppBar
                canAccessSuperadmin={getRoles().includes("superadmin")}
                searchEntries={barSearch}
                templates={topTemplates(presetCatalog.map((p) => ({ ...p, label: presetLabelOf(p) })), barProjects)}
                insideProject
                guardNavigation={leaveProject}
                onSearchPick={(entry) => leaveProject(() => router.push(entry.kind === "project" ? `/workspace/${entry.id}` : `/dashboard?create=${entry.id}`))}
                onNewBlankProject={() => leaveProject(() => router.push("/dashboard?create=blank"))}
                onCreateFromTemplate={(template) => leaveProject(() => router.push(`/dashboard?create=${template.id}`))}
                onShowAllTemplates={() => leaveProject(() => router.push("/dashboard?tab=templates"))}
                onOpenUsage={() => leaveProject(() => router.push("/dashboard?tab=usage"))}
                onLogout={() => leaveProject(() => { clearSession(); router.replace("/login"); })}
            />
        ) : null}
        <LeaveGuardDialog
            open={leaveTo !== null}
            saving={savingBeforeLeave}
            running={allNotifications.filter((n) => n.status === "running").length}
            onStay={() => setLeaveTo(null)}
            onLeave={() => { const go = leaveTo; setLeaveTo(null); go?.(); }}
            onSaveAndLeave={() => void (async () => {
                setSavingBeforeLeave(true);
                const savedId = await handleSaveEditorSnapshot();
                setSavingBeforeLeave(false);
                if (!savedId) {
                    setLeaveTo(null);
                    addNotification({ label: t("workspace.unsavedEditor.saveFailedLabel"), status: "error", message: t("workspace.unsavedEditor.saveFailed") });
                    return;
                }
                const go = leaveTo;
                setLeaveTo(null);
                go?.();
            })()}
        />
        {uiBeta ? (
            <WorkspaceBar
                projectName={projectName || "…"}
                onBack={() => leaveProject(() => router.push("/dashboard"))}
                onOpenHub={openProjectHub}
                live={{ online: publishDeployment?.status === "live", version: publishedVersionNumber, stale: isPublishStale }}
                onStatusClick={() => setPublishMenuOpen(true)}
                openSite={publishDeployment?.status === "live" ? (
                    <OpenSiteButton
                        href={ownerSiteLink(publishUrl || publishDeployment.betaUrl || `/p/${publishDeployment.publishId}/`)}
                        stale={isPublishStale ? { published: publishedVersionNumber ?? null, current: activeVersionNumber ?? null } : null}
                        onUpdate={() => void handlePublish()}
                        updating={publishState === "loading"}
                    />
                ) : undefined}
                costEur={Math.max(projectDbCostEur, promptOpsSummary.totalCost + (projectAiAnalytics?.totals.imageCost ?? 0))}
                exporting={artifacts ? {
                    zipBusy: exportState === "loading",
                    captureBusy: captureState === "loading",
                    onZip: () => setExportDialogOpen(true),
                    onCapture: (format) => void handleCaptureSnapshot(format),
                } : undefined}
                publishSlot={
                    <PublishMenu
                        hasArtifacts={Boolean(artifacts)}
                        state={publishState}
                        deployment={publishDeployment}
                        url={publishUrl}
                        copied={publishCopied}
                        publishedVersion={publishedVersionNumber}
                        activeVersion={activeVersionNumber}
                        stale={isPublishStale}
                        siteLink={ownerSiteLink}
                        open={publishMenuOpen}
                        onOpenChange={setPublishMenuOpen}
                        onPublish={() => void handlePublish()}
                        onUnpublish={() => void handleUnpublish()}
                        onCopyLink={() => void handleCopyPublishLink()}
                        slug={{
                            editMode: slugEditMode,
                            input: slugInput,
                            checkState: slugCheckState,
                            saving: slugSaving,
                            toggleEditor: toggleSlugEditor,
                            updateInput: updateSlugInput,
                            save: () => void handleSlugSave(),
                            remove: () => void handleSlugRemove(),
                            cancel: cancelSlugEdit,
                        }}
                    />
                }
            />
        ) : null}
        {uiBeta ? (
            <MobilePaneSwitch
                value={mobilePane === "preview" ? "preview" : workMode === "didactic" ? "learn" : sidePanel === "versions" ? "versions" : "chat"}
                onChange={(pane: MobilePane) => {
                    if (pane === "preview") { setMobilePane("preview"); return; }
                    setMobilePane("chat");
                    setSideCollapsed(false);
                    if (pane === "learn") { setWorkMode("didactic"); return; }
                    setWorkMode("build");
                    setSidePanel(pane);
                }}
            />
        ) : (
    <WorkspaceHeader
                projectName={projectName}
                totalCostEur={Math.max(projectDbCostEur, promptOpsSummary.totalCost + (projectAiAnalytics?.totals.imageCost ?? 0))}
                projectId={projectId}
                onConfigOpen={() => openProjectHub({ tab: "info" })}
                onDashboard={() => leaveProject(() => router.push("/dashboard"))}
                workMode={workMode}
                onWorkModeChange={setWorkMode}
                onCostOpen={uiBeta ? () => openProjectHub({ tab: "costi" }) : undefined}
                hideNotifications={uiBeta}
            />
        )}
        <div className={uiBeta ? "flex min-h-0 flex-1" : "contents"}>
        {uiBeta ? (
            <WorkspaceRail
                value={workMode === "didactic" ? "learn" : sidePanel}
                onChange={(panel: SidePanel) => {
                    setSideCollapsed(false);
                    if (panel === "learn") { setWorkMode("didactic"); return; }
                    setWorkMode("build");
                    setSidePanel(panel);
                }}
                versionCount={previewSnapshots.length}
                collapsed={sideCollapsed}
                onToggleCollapsed={() => setSideCollapsed((v) => !v)}
                onOpenProject={() => openProjectHub(hubLocation)}
            />
        ) : null}
        <div
            className={uiBeta ? "workspace-shell workspace-shell-resizable min-w-0 flex-1" : "workspace-shell workspace-shell-resizable"}
            style={{ gridTemplateColumns: uiBeta && sideCollapsed ? "0px 0px minmax(0, 1fr)" : `${leftWidth}% 8px minmax(0, 1fr)` }}
            data-collapsed={uiBeta && sideCollapsed ? "true" : undefined}
        >
            <aside className="workspace-chat-panel" data-side={uiBeta && workMode === "build" ? sidePanel : undefined}>
                {uiBeta && workMode === "build" && sidePanel === "versions" ? (
                    <VersionsPanel
                        snapshots={previewSnapshots}
                        numbers={versionIndex}
                        selectedId={selectedBackendSnapshotId}
                        liveSnapshotId={publishDeployment?.status === "live" ? publishDeployment.snapshotId : null}
                        loading={loadingSnapshots}
                        onSelect={versionActions.select}
                        onActivate={versionActions.activate}
                        onDelete={versionActions.remove}
                        onRecover={versionActions.recover}
                    />
                ) : null}
                {/* The model selector belongs to the SESSION, not to Build mode. It used to live
                    inside the build branch below, so switching to Didactic mode hid it and the
                    didactic calls silently re-derived a model from stored preferences — spending
                    the user's money on compute they had not chosen. Rendered here it stays visible
                    and stays the one answer both modes use. */}
                <div className={uiBeta && workMode === "build" ? "hidden" : "workspace-chat-header"} style={{ paddingBottom: "0.5rem" }}>
                    <div className="row" style={{ gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
                        {uiBeta ? null : (
                        <span style={{ fontSize: "0.78rem", fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.06em" }}>
                            {t("workspace.ui.chatTitle")}
                        </span>
                        )}
                        {renderModelPicker()}
                    </div>
                </div>
                {workMode === "build" ? (<>
                <div className="workspace-chat-header">
                    {/* Project name + cog — in the new interface both live in the workspace bar */}
                    <div className={uiBeta ? "hidden" : "row"} style={{ gap: "0.5rem", alignItems: "center", marginBottom: "0.5rem" }}>
                        <span style={{ flex: 1, fontSize: "0.92rem", fontWeight: 700, color: "var(--text-foreground, #fff)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {projectName || "…"}
                        </span>
                        <button
                            onClick={() => openProjectHub({ tab: "info" })}
                            title={t("workspace.ui.configureProject")}
                            style={{ background: "none", border: "none", cursor: "pointer", color: "var(--text-muted)", padding: "0.15rem", display: "flex", alignItems: "center", opacity: 0.7 }}
                        >
                            <Settings size={15} />
                        </button>
                    </div>
                    {currentProviderMissingKey && currentProvider && (
                        <div
                            style={{
                                marginTop: "0.6rem",
                                border: "1px solid rgba(239, 68, 68, 0.35)",
                                background: "rgba(239, 68, 68, 0.08)",
                                color: "#fca5a5",
                                borderRadius: "0.5rem",
                                padding: "0.65rem 0.75rem",
                                fontSize: "0.78rem",
                                lineHeight: 1.45,
                            }}
                        >
                            {t("workspace.ui.providerKeyWarning", { provider: currentProvider.provider })}
                            {currentProvider.keyEnvironmentVariable ? t("workspace.ui.providerKeyWarningConfigure", { var: currentProvider.keyEnvironmentVariable }) : t("workspace.ui.providerKeyWarningConfigureGeneric")}
                        </div>
                    )}
                    {!currentProviderMissingKey && currentProvider && selectedModel && (
                        <p className="mt-2 text-xs text-muted-foreground">
                            {t("workspace.ui.optimizePromptLabel", { provider: selectedProvider, model: selectedModel.split("/").pop() })}
                        </p>
                    )}
                    {pipelineModelOverride?.applied && (
                        <div className="mt-2 inline-flex max-w-full items-center gap-1.5 rounded-md border border-primary/30 bg-primary/10 px-2 py-1 text-[11px] font-medium text-primary">
                            <span className="shrink-0">{t("workspace.ui.pipelineOverrideActive")}</span>
                            <span className="truncate">{pipelineModelOverride.provider} · {pipelineModelOverride.model}</span>
                            <span className="shrink-0 text-primary/70">{t("workspace.ui.pipelineOverrideSticky")}</span>
                        </div>
                    )}
                </div>

                <div ref={chatBodyRef} className="workspace-chat-body">
                <div className="workspace-chat-messages" ref={chatContainerRef} style={{ height: `${Math.round(chatVSplit)}%` }}>
                    {conversationLoading && (
                        <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", padding: "0.5rem" }}>
                            {t("workspace.ui.loadingConversation")}
                        </p>
                    )}
                    {activeConv?.messages.map((msg) => (
                        <MessageBubble key={msg.id} message={msg} />
                    ))}

                    {(sending || optimizingPrompt) && (
                        <div className="workspace-stream-box">
                            <div className="workspace-stream-title">
                                {activeOperation === "prompt-optimizer"
                                    ? (draftAnswer ? t("workspace.ui.stream.optimizing") : thinkingText ? t("workspace.ui.stream.analysingOptimizer") : t("workspace.ui.stream.connectingOptimizer"))
                                    : (draftAnswer ? t("workspace.ui.stream.responding") : thinkingText ? t("workspace.ui.stream.reasoning") : t("workspace.ui.stream.connectingProvider"))}
                            </div>
                            {/* Attached-file chips — show which documents are in context */}
                            {chatAttachedFiles.length > 0 && (
                                <div style={{ display: "flex", flexWrap: "wrap", gap: "0.3rem", marginTop: "0.25rem" }}>
                                    {chatAttachedFiles.map((f) => (
                                        <span
                                            key={f.id}
                                            style={{
                                                display: "inline-flex", alignItems: "center", gap: "0.25rem",
                                                borderRadius: "9999px", border: "1px solid rgba(99,102,241,0.35)",
                                                background: "rgba(99,102,241,0.1)", padding: "0.1rem 0.5rem",
                                                fontSize: "0.65rem", color: "var(--accent-text, #818cf8)",
                                            }}
                                        >
                                            {f.mimeType.startsWith("image/")
                                                ? <ImageIcon style={{ width: "0.65rem", height: "0.65rem" }} />
                                                : <FileText style={{ width: "0.65rem", height: "0.65rem" }} />
                                            }
                                            {f.name}
                                        </span>
                                    ))}
                                </div>
                            )}
                            <div ref={thinkingFlowRef} className="workspace-thinking-flow">
                                {thinkingText || (activeOperation === "prompt-optimizer" ? t("workspace.ui.stream.thinkingDefault") : t("workspace.ui.stream.thinkingOptimizer"))}
                            </div>
                            {draftAnswer && (
                                <div ref={draftBoxRef} className="workspace-draft-box">
                                    <pre className="workspace-draft-inner">{draftAnswer}</pre>
                                </div>
                            )}
                            <div className="workspace-stream-footer">
                                <div className="workspace-thinking-spinner">
                                    <span className="workspace-spinner-dot" />
                                    {activeOperation === "prompt-optimizer" ? t("workspace.ui.stream.spinnerOptimizer") : t("workspace.ui.stream.spinnerDefault")}
                                </div>
                                <div className="workspace-token-counter">
                                    {streamUsageTokens
                                        ? `${streamUsageTokens.completionTokens.toLocaleString()} tok gen · ${streamUsageTokens.totalTokens.toLocaleString()} tok`
                                        : `~${liveGeneratedTokens.toLocaleString()} tok gen · ~${liveTotalTokens.toLocaleString()} tok`}
                                </div>
                            </div>
                        </div>
                    )}

                    {!activeConv && (
                        <p style={{ color: "var(--text-muted)", fontSize: "0.85rem", padding: "0.4rem 0.2rem" }}>
                            {t("workspace.ui.emptyConversation")}
                        </p>
                    )}
                    {error && <div className="status error">{error}</div>}
                    <div ref={messagesEndRef} />
                    {isUserScrolled && (
                        <button
                            className="chat-scroll-to-bottom"
                            onClick={() => {
                                setIsUserScrolled(false);
                                messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
                            }}
                            aria-label={t("workspace.ui.scrollToBottom")}
                            title={t("workspace.ui.scrollToBottomTitle")}
                        >
                            <ChevronDown size={16} />
                        </button>
                    )}
                </div>
                <div
                    className="workspace-chat-vresizer"
                    onMouseDown={() => setIsDraggingVChat(true)}
                    role="separator"
                    aria-orientation="horizontal"
                    aria-label={t("workspace.ui.resizeChat")}
                />
                {/* AL-014 — the seed of the next version is already the active one (enforced
                    server-side); this only makes that fact visible. Without it, going back to
                    an old version and editing silently starts a branch the user cannot see
                    forming, and the newer versions it leaves behind look lost even though they
                    stay reachable in the history panel. */}
                {willBranchOnNextEdit && (
                    <div
                        style={{
                            padding: "0.3rem 0.7rem",
                            fontSize: "0.72rem",
                            color: "#f59e0b",
                            background: "rgba(245,158,11,0.07)",
                            borderTop: "1px solid rgba(245,158,11,0.20)",
                        }}
                    >
                        {t("workspace.ui.branchNotice", {
                            active: activeVersionNumber ?? "?",
                            latest: newestVersionNumberForBranchNotice ?? "?",
                        })}
                    </div>
                )}
                <UnsavedEditorDialog
                    open={unsavedEditorHeld}
                    saving={savingEditorForSend}
                    onChoose={(choice: UnsavedEditorChoice) => void (async () => {
                        const plan = planForUnsavedChoice(choice);
                        if (!plan.send) { setUnsavedEditorHeld(false); return; }
                        if (plan.save) {
                            setSavingEditorForSend(true);
                            const savedId = await handleSaveEditorSnapshot();
                            setSavingEditorForSend(false);
                            if (!savedId) {
                                setUnsavedEditorHeld(false);
                                addNotification({
                                    label: t("workspace.unsavedEditor.saveFailedLabel"),
                                    status: "error",
                                    message: t("workspace.unsavedEditor.saveFailed"),
                                });
                                return;
                            }
                        }
                        setUnsavedEditorHeld(false);
                        void handleSend(undefined, undefined, true);
                    })()}
                />
                <ContextTooLargeDialog
                    refusal={contextRefusal}
                    providers={providersCatalog}
                    onClose={() => setContextRefusal(null)}
                    onPick={(provider, model) => {
                        const content = contextRefusal?.content;
                        setContextRefusal(null);
                        setSelectedProvider(provider);
                        setSelectedModel(model);
                        if (content) void handleSend(undefined, { content, provider, model });
                    }}
                />
                <form
                    onSubmit={(e) => void handleSend(e)}
                    className="workspace-input-form relative"
                    onDragOver={(e) => { e.preventDefault(); setIsDragOverChat(true); }}
                    onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setIsDragOverChat(false); }}
                    onDrop={(e) => {
                        e.preventDefault();
                        setIsDragOverChat(false);
                        const files = e.dataTransfer.files;
                        if (files.length > 0) void handleChatFileAttach(files);
                    }}
                >
                    {/* Drag-and-drop overlay */}
                    {isDragOverChat && (
                        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-md border-2 border-dashed border-primary bg-primary/10">
                            <span className="inline-flex items-center gap-2 rounded-md border border-primary/40 bg-background/90 px-3 py-2 text-sm font-medium text-primary shadow-sm">
                                <Paperclip className="h-4 w-4" />
                                {t("workspace.ui.dropToAttach")}
                            </span>
                        </div>
                    )}

                    {/* Hidden file input — driven by label htmlFor (reliable across all browsers) */}
                    <input
                        id="chat-file-input"
                        ref={chatFileInputRef}
                        type="file"
                        style={{ position: "absolute", width: 0, height: 0, opacity: 0, pointerEvents: "none" }}
                        accept=".pdf,.docx,.doc,.rtf,.odt,.txt,.md,.html,.csv,.xlsx,.xls,.pptx,.ppt,image/*"
                        multiple
                        disabled={sending || attachingFile || optimizingPrompt}
                        onChange={(e) => {
                            const files = e.target.files;
                            e.target.value = "";
                            if (files && files.length > 0) void handleChatFileAttach(files);
                        }}
                    />

                    {/* A prefilled composer with no explanation is the same silence this programme
                        removed elsewhere: the user would see text they did not type. Prefilled and
                        not auto-sent on purpose — the resumption is theirs to fire, and a paid
                        generation should not start itself on a navigation. */}
                    {recoveryResumePending && (
                        <div
                            role="status"
                            style={{
                                margin: "0 0 0.5rem",
                                padding: "0.45rem 0.7rem",
                                fontSize: "0.75rem",
                                borderRadius: "0.5rem",
                                color: "#a78bfa",
                                background: "rgba(167,139,250,0.08)",
                                border: "1px solid rgba(167,139,250,0.25)",
                            }}
                        >
                            {t("workspace.recovery.resumeLoaded",
                                "Contesto recuperato dalla generazione interrotta: il brief, la risposta parziale e il ragionamento del modello. Invia per continuare da lì.")}
                        </div>
                    )}

                    {/* Main input row: textarea + vertical action buttons */}
                    <div className="workspace-input-row">
                        <textarea
                            style={textareaStyle}
                            className={`workspace-input-textarea${inspectMode && selectedElement ? " placeholder:italic" : ""}`}
                            value={prompt}
                            autoFocus
                            onChange={(e) => setPrompt(e.target.value)}
                            onInput={(e) => setPrompt((e.target as HTMLTextAreaElement).value)}
                            onKeyDown={(e) => {
                                if (e.key === "Enter" && !e.shiftKey) {
                                    e.preventDefault();
                                    void handleSend(e as unknown as React.FormEvent);
                                }
                            }}
                            placeholder={inspectMode && selectedElement
                                ? (mediaMode === "background"
                                    ? t("workspace.ui.placeholderFocusPatchBackground")
                                    : t("workspace.ui.placeholderFocusPatch"))
                                : t("workspace.ui.placeholderDefault")}
                            rows={3}
                            disabled={sending || optimizingPrompt}
                        />
                        {/* Action buttons stacked vertically */}
                        <div className="workspace-input-actions">
                            {/* Label-based file trigger — most reliable cross-browser approach */}
                            <Button
                                asChild
                                type="button"
                                variant="outline"
                                size="icon"
                                disabled={sending || attachingFile || optimizingPrompt}
                                className="h-9 w-9 shrink-0 text-muted-foreground"
                            >
                                <label
                                    htmlFor="chat-file-input"
                                    title={t("workspace.ui.attachTitle")}
                                    aria-label={t("workspace.ui.attachLabel")}
                                    className={(sending || attachingFile || optimizingPrompt) ? "cursor-not-allowed opacity-50" : "cursor-pointer"}
                                >
                                    {attachingFile
                                        ? <Loader2 className="h-4 w-4 animate-spin" />
                                        : <Paperclip className="h-4 w-4" />
                                    }
                                </label>
                            </Button>
                            <Button
                                type="button"
                                variant={voiceListening ? "destructive" : "outline"}
                                size="icon"
                                onClick={handleToggleVoiceInput}
                                disabled={sending || optimizingPrompt}
                                title={voiceListening ? t("workspace.ui.voiceListeningTitle") : t("workspace.ui.voiceStartTitle")}
                                aria-label={voiceListening ? t("workspace.ui.voiceListeningLabel") : t("workspace.ui.voiceStartLabel")}
                                className="h-9 w-9 shrink-0"
                            >
                                {voiceListening ? <Square className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                            </Button>
                        </div>
                    </div>

                    <div className={uiBeta ? "hidden" : "flex items-center gap-2 rounded-md border border-dashed border-border bg-muted/30 px-2 py-1 text-[11px] text-muted-foreground"}>
                        <Paperclip className="h-3.5 w-3.5 shrink-0" />
                        <span>{t("workspace.ui.attachDropHint")}</span>
                    </div>

                    {/* Attached files scrollable bar */}
                    {chatAttachedFiles.length > 0 && (
                        <div className="space-y-1">
                            <div className="text-[11px] text-muted-foreground">
                                Allegati chat: {chatAttachedFiles.length}/{maxChatAttachments}
                            </div>
                            <div className="flex gap-2 overflow-x-auto pb-1 pt-1" style={{ scrollbarWidth: "thin" }}>
                                {chatAttachedFiles.map((f) => (
                                    <div
                                        key={f.id}
                                        className="flex shrink-0 items-center gap-1.5 rounded-md border border-border bg-muted/60 px-2 py-1 text-xs"
                                        title={f.name}
                                    >
                                        {pendingEnrichmentPolling.includes(f.id)
                                            ? <Loader2 className="h-3 w-3 shrink-0 text-muted-foreground animate-spin" />
                                            : f.mimeType.startsWith("image/")
                                                ? <ImageIcon className="h-3 w-3 shrink-0 text-muted-foreground" />
                                                : <FileText className="h-3 w-3 shrink-0 text-muted-foreground" />
                                        }
                                        <span className="max-w-[120px] truncate text-muted-foreground">{f.name}</span>
                                        <button
                                            type="button"
                                            className="ml-0.5 shrink-0 text-muted-foreground hover:text-destructive"
                                            title={t("workspace.ui.removeAttachment")}
                                            aria-label={t("workspace.ui.removeAttachment")}
                                            onClick={() => void handleRemoveChatFile(f.id)}
                                        >
                                            <X className="h-3 w-3" />
                                        </button>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Image enrichment suggestion chips */}
                    {imageSuggestions.some((s) => !s.dismissed) && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                            {imageSuggestions.filter((s) => !s.dismissed).map((s) => (
                                <div
                                    key={s.assetId}
                                    className="flex shrink-0 items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-xs text-amber-700 dark:text-amber-300"
                                >
                                    <span className="truncate max-w-[110px]" title={s.name}>{s.name}</span>
                                    <span className="text-amber-500/70">·</span>
                                    <span>
                                        {s.suggestion === "logo"
                                            ? t("workspace.ui.imageSuggestionLogo")
                                            : s.suggestion === "background"
                                                ? t("workspace.ui.imageSuggestionBackground")
                                                : t("workspace.ui.imageSuggestionIcon")}
                                    </span>
                                    <button
                                        type="button"
                                        className="ml-0.5 shrink-0 text-amber-500/60 hover:text-amber-700 dark:hover:text-amber-200"
                                        title={t("workspace.ui.imageSuggestionDismiss")}
                                        aria-label={t("workspace.ui.imageSuggestionDismiss")}
                                        onClick={() => setImageSuggestions((prev) => prev.map((x) => x.assetId === s.assetId ? { ...x, dismissed: true } : x))}
                                    >
                                        <X className="h-3 w-3" />
                                    </button>
                                </div>
                            ))}
                        </div>
                    )}

                    {/* Voice status bar */}
                    {(voiceListening || voiceError) && (
                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                            {voiceListening && <span>{t("workspace.ui.voiceListening")}</span>}
                            {voiceError && <span className="text-destructive">{voiceError}</span>}
                        </div>
                    )}
                    {/* Focus context indicator */}
                    {(inspectMode && selectedElement) && (
                        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.76rem", color: "var(--accent-text, #818cf8)", padding: "0.2rem 0" }}>
                            <span style={{ opacity: 0.7 }}>◎</span>
                            <span>{t("workspace.ui.inspectElementLabel")}<strong>{selectedElement.selector}</strong>
                                {selectedElement.tag !== selectedElement.selector.replace(/^#.+|^\..+/, "") && (
                                    <span style={{ color: "var(--text-muted)", marginLeft: "0.3rem" }}>&lt;{selectedElement.tag}&gt;</span>
                                )}
                            </span>
                            <button
                                type="button"
                                style={{ background: "none", border: "1px solid var(--border)", borderRadius: "var(--radius)", cursor: "pointer", color: "var(--text-muted)", fontSize: "0.7rem", padding: "0.1rem 0.4rem" }}
                                onClick={async () => {
                                    await copyTextToClipboard(JSON.stringify(selectedElement, null, 2));
                                }}
                                title={t("workspace.ui.copyJsonTitle")}
                            >{t("workspace.ui.copyJson")}</button>
                            <button
                                type="button"
                                style={{ marginLeft: "auto", background: "none", border: "none", cursor: "pointer", color: "var(--text-muted)", fontSize: "0.9rem", lineHeight: 1 }}
                                onClick={clearSelectedElement}
                                title={t("workspace.ui.removeElementSelection")}
                            >×</button>
                        </div>
                    )}
                    {(!inspectMode || !selectedElement) && codeEditorSelection && previewTab !== "preview" && (
                        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.76rem", color: "var(--accent-text, #818cf8)", padding: "0.2rem 0" }}>
                            <span style={{ opacity: 0.7 }}>📝</span>
                            <span>{t("workspace.ui.codeSelectionLines", { lang: codeEditorSelection.language.toUpperCase(), start: codeEditorSelection.startLine, end: codeEditorSelection.endLine })}</span>
                            <button
                                type="button"
                                style={{ marginLeft: "auto", background: "none", border: "none", cursor: "pointer", color: "var(--text-muted)", fontSize: "0.9rem", lineHeight: 1 }}
                                onClick={() => setCodeEditorSelection(null)}
                                title={t("workspace.ui.removeCodeSelection")}
                            >×</button>
                        </div>
                    )}
                    {token && inspectMode && !selectedElement && previewTab === "preview" && hasPreviewArtifacts && (
                        <div style={{
                            border: "1px dashed var(--border)",
                            borderRadius: "var(--radius)",
                            padding: "0.65rem 0.8rem",
                            fontSize: "0.78rem",
                            color: "var(--text-muted)",
                            background: "rgba(99,102,241,0.06)",
                        }}>
                            {t("workspace.ui.inspectHint")}
                        </div>
                    )}
                    {token && editMode && selectedElementSource === "edit-media" && selectedElement && previewTab === "preview" && (
                        <div className="mt-2 space-y-3 rounded-lg border border-border bg-card/60 p-3">
                            <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                    <p className="text-xs font-semibold uppercase tracking-wide text-foreground">{t("workspace.ui.imageToolsInEditTitle")}</p>
                                    <p className="truncate text-[11px] text-muted-foreground">{selectedElement.selector}</p>
                                    <p className="mt-1 text-[11px] text-muted-foreground">
                                        {t("workspace.ui.imageToolsInEditHint")}
                                    </p>
                                </div>
                                <Button type="button" variant="ghost" size="sm" onClick={clearSelectedElement}>
                                    {t("workspace.ui.closeButton")}
                                </Button>
                            </div>
                            <div className="flex flex-wrap gap-2">
                                <Button
                                    type="button"
                                    size="sm"
                                    onClick={() => {
                                        setMediaInspectorSection("gen-image");
                                        setMediaToolsOpen(true);
                                        void handleSuggestMedia();
                                    }}
                                    disabled={generatingMedia || suggestingMedia}
                                >
                                    {(generatingMedia || suggestingMedia) ? t("workspace.ui.generatingMedia") : t("workspace.ui.genImageAI")}
                                </Button>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={handleRegenerateStockImage}
                                    disabled={regeneratingStockImage}
                                    className="gap-1.5"
                                >
                                    <RefreshCw className={regeneratingStockImage ? "size-3 animate-spin" : "size-3"} />
                                    {regeneratingStockImage ? "Fetching stock" : "Regenerate stock"}
                                </Button>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                        setMediaInspectorSection("gallery");
                                        setMediaToolsOpen(true);
                                    }}
                                >
                                    Image Gallery
                                </Button>
                            </div>
                        </div>
                    )}
                    <Dialog
                        open={Boolean(mediaToolsOpen && token && editMode && selectedElementSource === "edit-media" && selectedElement && previewTab === "preview")}
                        onOpenChange={setMediaToolsOpen}
                    >
                        <DialogContent className="max-w-4xl max-h-[85vh] overflow-y-auto">
                            <DialogHeader>
                                <DialogTitle>{t("workspace.ui.imageAiToolsTitle")}</DialogTitle>
                                <DialogDescription>
                                    {t("workspace.ui.imageAiToolsDesc")}
                                </DialogDescription>
                            </DialogHeader>
                            {token && editMode && selectedElementSource === "edit-media" && selectedElement && previewTab === "preview" && (
                                <MediaInspectorPanel
                                    token={token}
                                    projectId={projectId}
                                    selectedElement={selectedElement}
                                    assets={projectAssets}
                                    loadingAssets={loadingProjectAssets}
                                    chatPromptPlaceholder={mediaMode === "background"
                                        ? t("workspace.ui.mediaPlaceholderBackground")
                                        : t("workspace.ui.mediaPlaceholderImage")}
                                    assetScope={assetScope}
                                    onAssetScopeChange={setAssetScope}
                                    mediaMode={mediaMode}
                                    onMediaModeChange={setMediaMode}
                                    backgroundFit={backgroundFit}
                                    onBackgroundFitChange={setBackgroundFit}
                                    backgroundRepeat={backgroundRepeat}
                                    onBackgroundRepeatChange={setBackgroundRepeat}
                                    mediaOpacity={mediaOpacity}
                                    onMediaOpacityChange={setMediaOpacity}
                                    mediaFilter={mediaFilter}
                                    onMediaFilterChange={setMediaFilter}
                                    generating={generatingMedia}
                                    suggesting={suggestingMedia}
                                    suggestion={mediaSuggestion}
                                    imageModelOptions={imageModelOptions}
                                    selectedImageModel={selectedImageModel}
                                    onImageModelChange={setSelectedImageModel}
                                    imageSize={selectedImageSize}
                                    onImageSizeChange={setSelectedImageSize}
                                    imageSteps={selectedImageSteps}
                                    onImageStepsChange={setSelectedImageSteps}
                                    aiAnalytics={projectAiAnalytics}
                                    loadingAiAnalytics={loadingAiAnalytics}
                                    stockProviderStatus={stockProviderStatus}
                                    regeneratingStockImage={regeneratingStockImage}
                                    initialSection={mediaInspectorSection}
                                    onGenerateWithPrompt={(p) => {
                                        setPrompt(p);
                                        void runMediaGeneration(p.slice(0, 2000), { label: t("workspace.notifications.imageGeneration.label") });
                                        setMediaToolsOpen(false);
                                    }}
                                    onRegenerateStockImage={handleRegenerateStockImage}
                                    onOpenGallery={() => setMediaPickerOpen(true)}
                                    onApplyAsset={(asset) => void handleApplyAsset(asset)}
                                    onApplyCurrentStyles={handleApplyCurrentStyles}
                                />
                            )}
                        </DialogContent>
                    </Dialog>
                    <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
                        <div className="row" style={{ gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
                            {uiBeta ? (
                                <ComposerModelChip
                                    label={selectedModel ? (providersCatalog.find((p) => p.provider === selectedProvider)?.models?.find((m) => m.id === selectedModel)?.displayName ?? selectedModel.split("/").pop() ?? selectedModel) : t("workspace.ui.providerPlaceholder")}
                                    disabled={providersCatalog.length === 0 || sending || optimizingPrompt}
                                    picker={renderModelPicker()}
                                />
                            ) : null}
                            <RequestMetaInfo message={latestAssistant} variant="global" />
                            {promptOpsSummary.runs > 0 && (
                                <span style={{ fontSize: "0.68rem", color: "var(--text-muted)" }}>
                                    optimizer: {promptOpsSummary.runs} run{promptOpsSummary.runs === 1 ? "" : "s"} · {formatCostEur(promptOpsSummary.totalCost) || "€0"}
                                </span>
                            )}
                            {prompt.trim() && !sending && !optimizingPrompt && (
                                <button
                                    type="button"
                                    className="secondary"
                                    onClick={() => { setPrompt(""); setPromptRestoreValue(null); }}
                                    title={t("workspace.ui.clearPrompt")}
                                    style={{ fontSize: "0.78rem" }}
                                >
                                    {t("workspace.ui.clearPrompt")}
                                </button>
                            )}
                        </div>
                        <div className="row" style={{ gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
                            {/* Auto-optimize: a chip in the new interface (mockup «Auto»), the switch in the classic one. */}
                            {uiBeta ? (
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="xs"
                                    aria-pressed={autoOptimize}
                                    title={autoOptimize ? t("workspace.ui.autoOptimizeOnTitle") : t("workspace.ui.autoOptimizeOffTitle")}
                                    onClick={() => setUserAutoOptimize((v) => !v)}
                                    className={autoOptimize ? "h-8 gap-1 bg-primary/15 px-2 text-primary hover:bg-primary/20" : "h-8 gap-1 bg-transparent px-2 text-muted-strong"}
                                >
                                    <Sparkles className="h-3.5 w-3.5" />
                                    {t("workspaceV2.composer.auto")}
                                </Button>
                            ) : (<>
                            <button
                                type="button"
                                role="switch"
                                aria-checked={autoOptimize}
                                title={autoOptimize ? t("workspace.ui.autoOptimizeOnTitle") : t("workspace.ui.autoOptimizeOffTitle")}
                                onClick={() => setUserAutoOptimize((v) => !v)}
                                style={{
                                    position: "relative", display: "inline-flex", height: "1.1rem", width: "2rem",
                                    flexShrink: 0, cursor: "pointer", borderRadius: "9999px", border: "none",
                                    background: autoOptimize ? "var(--accent, #6366f1)" : "var(--border)",
                                    transition: "background 0.2s",
                                    padding: 0, outline: "none",
                                }}
                            >
                                <span style={{
                                    display: "inline-block", height: "0.85rem", width: "0.85rem", borderRadius: "9999px",
                                    background: "#fff", boxShadow: "0 1px 3px rgba(0,0,0,0.3)",
                                    transform: autoOptimize ? "translateX(1.05rem)" : "translateX(0.12rem)",
                                    transition: "transform 0.2s", margin: "auto 0",
                                    position: "absolute", top: "50%", translate: "0 -50%",
                                }} />
                            </button>
                            <span style={{ fontSize: "0.7rem", color: "var(--text-muted)", whiteSpace: "nowrap" }}>
                                {autoOptimize ? t("workspace.ui.autoOptimizeOn") : t("workspace.ui.autoOptimizeOff")}
                            </span>
                            </>)}
                            {/* Manual optimize only when auto is OFF */}
                            {!autoOptimize && (
                                <Button
                                    type="button"
                                    variant="secondary"
                                    onClick={() => void handleOptimizePrompt()}
                                    disabled={!prompt.trim() || sending || conversationLoading || optimizingPrompt || currentProviderMissingKey}
                                    title={selectedModel ? t("workspace.ui.useProviderModel", { provider: selectedProvider, model: selectedModel }) : t("workspace.ui.useActiveProviderModel")}
                                >
                                    {optimizingPrompt ? t("workspace.ui.optimizingPrompt") : t("workspace.ui.optimizePrompt")}
                                </Button>
                            )}
                            {promptRestoreValue && !autoOptimize && (
                                <Button type="button" variant="outline" onClick={handleRestoreOptimizedPrompt} disabled={sending || optimizingPrompt}>
                                    {t("workspace.ui.restoreOriginal")}
                                </Button>
                            )}
                            {(sending || optimizingPrompt) && (
                                <button
                                    type="button"
                                    className="secondary"
                                    onClick={handleStop}
                                    style={{ color: "var(--error, #f87171)", borderColor: "var(--error, #f87171)" }}
                                    title={t("workspace.ui.stopGeneration")}
                                >
                                    ⏹ Stop
                                </button>
                            )}
                            <button type="submit" disabled={!prompt.trim() || sending || conversationLoading || optimizingPrompt}>{sending ? t("workspace.ui.sending") : t("workspace.ui.send")}</button>
                        </div>
                    </div>
                </form>
                </div>{/* /workspace-chat-body */}
            </>) : (
                <DidacticPanel
                    projectId={projectId}
                    snapshotId={selectedBackendSnapshotId}
                    token={token ?? ""}
                    onAnchorFocus={(kind) => setPreviewTab(kind)}
                    onCostUpdated={refreshProjectDbCost}
                    provider={selectedProvider || undefined}
                    model={selectedModel || undefined}
                    pipelineRunId={pipelineRunIdRef.current || undefined}
                />
            )}</aside>

            <div
                className="workspace-resizer"
                onMouseDown={() => setIsDragging(true)}
                role="separator"
                aria-orientation="vertical"
                aria-label={t("workspace.ui.resizePanels")}
            />

            <section className="workspace-preview-panel">
                {/* Dialogs of the export / data-approval flow: shared by both interfaces. */}
                <SiteDataApprovalDialog
                    required={dataApproval.required}
                    busy={dataApproval.state === "loading" || publishState === "loading"}
                    error={dataApproval.error}
                    onClose={dataApproval.dismiss}
                    onApprove={(collections) => { void dataApproval.approve(collections); }}
                />
                <ExportZipDialog
                    open={exportDialogOpen}
                    busy={exportState === "loading"}
                    onClose={() => setExportDialogOpen(false)}
                    onExport={(options) => {
                        setExportDialogOpen(false);
                        void handleExportLayer1(options);
                    }}
                />
                {uiBeta ? (
                    <PreviewFrameBar
                        mode={previewTab === "preview" && !splitMode ? "preview" : previewTab === "prompt" ? "prompt" : "code"}
                        version={selectedBackendSnapshotId ? versionIndex.get(selectedBackendSnapshotId) ?? null : null}
                        address={publishDeployment?.status === "live" && publishUrl ? (publishDeployment.customSlug ?? publishUrl).replace(/^https?:\/\//, "") : null}
                        source={{
                            format: String(promptConfigVersion),
                            provider: selectedBackendSnapshot?.metadata?.provider ?? latestAssistant?.metadata?.provider ?? null,
                            model: selectedBackendSnapshot?.metadata?.model ?? latestAssistant?.metadata?.model ?? null,
                            quality: previewQuality,
                            exampleCollections: siteDataPreview.exampleCollections,
                            previewError: siteDataPreview.error ?? null,
                        }}
                        onReload={() => setPreviewForceKey((k) => k + 1)}
                        codeTab={previewTab === "css" || previewTab === "js" ? previewTab : "html"}
                        onCodeTab={(tab: CodeTab) => selectPreviewTab(tab)}
                        codeLayout={codeLayout}
                        onCodeLayout={chooseCodeLayout}
                        selectionLabel={editorSelectionLabel || undefined}
                    />
                ) : (
                <>
                <div className="workspace-preview-header">
                    {/* LEFT: version/quality badges */}
                    <div className="row" style={{ gap: "0.4rem", flexWrap: "wrap", alignItems: "center", flex: 1, minWidth: 0 }}>
                        <span className="badge purple">format {promptConfigVersion}</span>
                        {(selectedBackendSnapshot?.metadata?.provider ?? latestAssistant?.metadata?.provider) && (
                            <span className="badge purple">
                                {selectedBackendSnapshot?.metadata?.provider ?? latestAssistant?.metadata?.provider}
                            </span>
                        )}
                        {(selectedBackendSnapshot?.metadata?.model ?? latestAssistant?.metadata?.model) && (
                            <span className="badge purple">
                                {selectedBackendSnapshot?.metadata?.model ?? latestAssistant?.metadata?.model}
                            </span>
                        )}
                        {previewQuality !== "none" && (
                            <span className={`badge ${previewQuality === "clean" ? "green" : previewQuality === "injected" ? "yellow" : "orange"}`}>
                                {previewQuality}
                            </span>
                        )}
                        {siteDataPreview.exampleCollections.length > 0 && (
                            <span className="badge yellow" title={siteDataPreview.exampleCollections.join(", ")}>
                                {t("workspace.siteData.exampleData")}
                            </span>
                        )}
                        {siteDataPreview.error && (
                            <span className="badge orange" title={siteDataPreview.error}>
                                {t("workspace.siteData.previewUnavailable")}
                            </span>
                        )}
                    </div>
                    {/* RIGHT: export/capture/publish action buttons */}
                    <div className="row" style={{ gap: "0.3rem", alignItems: "center", flexShrink: 0, flexWrap: "wrap" }}>
                        {artifacts && (
                            <button
                                type="button"
                                className="secondary"
                                disabled={exportState === "loading"}
                                onClick={() => setExportDialogOpen(true)}
                                style={{ fontSize: "0.72rem", padding: "0.18rem 0.5rem" }}
                                title={exportState === "error" ? (exportError ?? t("workspace.ui.exportError")) : t("workspace.ui.exportTitle")}
                            >
                                {exportState === "loading" ? "⏳" : "⬇ ZIP"}
                            </button>
                        )}
                        {artifacts && (
                            <div ref={captureDropdownRef} style={{ position: "relative" }}>
                                <button
                                    type="button"
                                    className="secondary"
                                    disabled={captureState === "loading"}
                                    onClick={toggleCaptureDropdown}
                                    style={{ fontSize: "0.72rem", padding: "0.18rem 0.5rem" }}
                                    title={t("workspace.ui.captureTitle")}
                                >
                                    {captureState === "loading" ? "⏳" : captureState === "error" ? "⚠" : "📷"}
                                </button>
                                {captureDropdownOpen && (
                                    <div style={{ position: "absolute", top: "calc(100% + 4px)", right: 0, zIndex: 300, background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "0 8px 24px rgba(0,0,0,0.28)", minWidth: 130, overflow: "hidden" }}>
                                        {(["jpg", "pdf"] as const).map((fmt) => (
                                            <button
                                                key={fmt}
                                                type="button"
                                                onClick={() => void handleCaptureSnapshot(fmt)}
                                                style={{ display: "block", width: "100%", background: "transparent", border: "none", borderBottom: fmt === "jpg" ? "1px solid var(--border)" : "none", color: "var(--text)", padding: "0.5rem 0.8rem", textAlign: "left", cursor: "pointer", fontSize: "0.8rem" }}
                                                onMouseEnter={(e) => (e.currentTarget.style.background = "var(--surface-2)")}
                                                onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                                            >
                                                {fmt === "jpg" ? "🖼 JPG" : "📄 PDF"}
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}
                        {artifacts && (
                            <button
                                type="button"
                                className="secondary"
                                disabled={publishState === "loading"}
                                onClick={() => void handlePublish()}
                                style={{ fontSize: "0.72rem", padding: "0.18rem 0.5rem" }}
                                title={publishDeployment ? t("workspace.ui.publishUpdateTitle") : t("workspace.ui.publishTitle")}
                            >
                                {publishState === "loading" ? "⏳" : publishState === "error" ? t("workspace.ui.publishStateError") : publishDeployment ? t("workspace.ui.publishStateUpdate") : t("workspace.ui.publishStatePublish")}
                            </button>
                        )}
                        {/* Version history — inline in header, right of action buttons */}
                        {(previewSnapshots.length > 0 || loadingSnapshots) && (
                            <>
                                <div style={{ width: "1px", height: "18px", background: "var(--border)", margin: "0 0.1rem", flexShrink: 0 }} />
                                {renderVersionMenu()}
                            </>
                        )}
                    </div>
                </div>

                <div className="workspace-preview-tabs">
                    {(["preview", "html", "css", "js"] as const)
                        .filter((tab) => !splitMode || tab !== "preview")
                        .map((tab) => (
                            <button
                                key={tab}
                                className="secondary"
                                data-active={previewTab === tab ? "true" : "false"}
                                onClick={() => selectPreviewTab(tab)}
                                type="button"
                                style={{ position: "relative" }}
                            >
                                {tab.toUpperCase()}
                                {tab === "preview" && previewPending && previewTab !== "preview" && (
                                    <span
                                        style={{
                                            position: "absolute",
                                            top: 3,
                                            right: 3,
                                            width: 7,
                                            height: 7,
                                            borderRadius: "50%",
                                            background: "#7dd3fc",
                                            boxShadow: "0 0 5px #7dd3fc",
                                            animation: "pf-pulse 1.2s ease-in-out infinite",
                                            display: "block",
                                        }}
                                    />
                                )}
                            </button>
                        ))}

                    {/* Prompt preview tab */}
                    <button
                        type="button"
                        className="secondary"
                        data-active={previewTab === "prompt" ? "true" : "false"}
                        onClick={() => setPreviewTab("prompt")}
                        title={t("workspace.ui.promptTabTitle")}
                    >
                        🔍 PROMPT
                    </button>

                    {/* Split view toggle */}
                    <button
                        type="button"
                        className="secondary"
                        data-active={splitMode ? "true" : "false"}
                        onClick={() => setSplitMode((v) => !v)}
                        title="Split view"
                        style={{ marginLeft: "0.25rem" }}
                    >
                        <Columns2 size={14} />
                    </button>

                    {(previewTab === "preview" || splitMode) && (
                        <>
                            <button
                                type="button"
                                className="secondary"
                                data-active={inspectMode ? "true" : "false"}
                                disabled={!hasPreviewArtifacts}
                                onClick={toggleInspectMode}
                                style={{ marginLeft: "auto", fontSize: "0.74rem", padding: "0.2rem 0.6rem", opacity: hasPreviewArtifacts ? 1 : 0.5, cursor: hasPreviewArtifacts ? "pointer" : "not-allowed" }}
                                title={hasPreviewArtifacts
                                    ? (inspectMode ? t("workspace.ui.inspectOffTitle") : t("workspace.ui.inspectOnTitle"))
                                    : t("workspace.ui.inspectNoArtifacts")}
                            >
                                {inspectMode ? t("workspace.ui.inspectOn") : t("workspace.ui.inspectOff")}
                            </button>
                            {/* EDIT Light toggle — only when there are artifacts */}
                            {artifacts && !inspectMode && (
                                <button
                                    type="button"
                                    className="secondary"
                                    data-active={editMode ? "true" : "false"}
                                    onClick={() => void handleToggleEditMode()}
                                    style={{ fontSize: "0.74rem", padding: "0.2rem 0.6rem" }}
                                    title={editMode ? t("workspace.ui.editOffTitle") : t("workspace.ui.editOnTitle")}
                                >
                                    {editMode ? t("workspace.ui.editOn") : t("workspace.ui.editOff")}
                                </button>
                            )}
                            {/* Save as version button — only when EDIT Light is active */}
                            {editMode && (
                                <button
                                    type="button"
                                    className="primary"
                                    disabled={isSavingEditVersion}
                                    onClick={handleTriggerEditSave}
                                    style={{ fontSize: "0.74rem", padding: "0.2rem 0.7rem" }}
                                    title={t("workspace.ui.saveEditTitle")}
                                >
                                    {isSavingEditVersion ? t("workspace.ui.saveEditSaving") : t("workspace.ui.saveEdit")}
                                </button>
                            )}
                        </>
                    )}

                    {!splitMode && previewTab !== "preview" && (
                        <span style={{ marginLeft: "auto", color: "var(--text-muted)", fontSize: "0.75rem" }}>
                            {editorSelectionLabel || t("workspace.selectionNone")}
                        </span>
                    )}

                    {/* Project Hub tab — always last, at the right end (PROJECT_HUB_SPEC.md §1.1) */}
                    <button
                        type="button"
                        className="secondary"
                        data-active={hubOpen ? "true" : "false"}
                        onClick={() => openProjectHub(hubLocation)}
                        title={t("hub.workspaceTabTitle")}
                    >
                        <Settings size={13} style={{ marginRight: 4, verticalAlign: "-2px" }} aria-hidden="true" />
                        {t("hub.workspaceTab")}
                    </button>

                </div>

                {/* Published banner — shown when a live deployment exists */}
                {publishDeployment && publishDeployment.status === "live" && (
                    <div
                        style={{
                            display: "flex",
                            flexDirection: "column",
                            gap: "0.25rem",
                            padding: "0.3rem 0.7rem",
                            background: isPublishStale ? "rgba(245,158,11,0.07)" : "rgba(125,211,252,0.08)",
                            borderBottom: isPublishStale ? "1px solid rgba(245,158,11,0.25)" : "1px solid rgba(125,211,252,0.20)",
                            fontSize: "0.78rem",
                            color: "#7dd3fc",
                        }}
                    >
                        {/* Row 1: live badge + links + actions */}
                        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                            <span style={{ fontWeight: 600 }}>🌐 Live</span>
                            {publishedVersionNumber != null && (
                                <span style={{ fontSize: "0.72rem", opacity: 0.75, fontVariantNumeric: "tabular-nums" }}>
                                    (v{publishedVersionNumber})
                                </span>
                            )}
                            {/* Public address (primary): what the installation's publish URL mode advertises */}
                            {publishUrl ? (
                                <a
                                    href={ownerSiteLink(publishUrl)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    style={{ color: "#7dd3fc", textDecoration: "underline" }}
                                >
                                    {publishDeployment.customSlug ?? publishUrl}
                                </a>
                            ) : null}
                            {/* Secondary: the beta path address (subdomain mode with a sites origin), otherwise the
                                permanent /p/{publishId}, which answers in every mode, also after a slug change */}
                            {publishDeployment.betaUrl || publishDeployment.customSlug ? (
                                <a
                                    href={ownerSiteLink(publishDeployment.betaUrl ?? `/p/${publishDeployment.publishId}/`)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    style={{ color: "#7dd3fc", textDecoration: "underline", opacity: 0.6 }}
                                >
                                    {publishDeployment.betaUrl ? `beta: ${publishDeployment.betaUrl}` : `/p/${publishDeployment.publishId}`}
                                </a>
                            ) : null}
                            <button
                                type="button"
                                onClick={handleCopyPublishLink}
                                style={{
                                    background: "transparent",
                                    border: "1px solid rgba(125,211,252,0.30)",
                                    color: "#7dd3fc",
                                    borderRadius: "var(--radius)",
                                    padding: "0.15rem 0.5rem",
                                    cursor: "pointer",
                                    fontSize: "0.72rem",
                                }}
                            >
                                {publishCopied ? t("workspace.ui.copied") : t("workspace.ui.copyLink")}
                            </button>
                            {/* Slug edit toggle */}
                            <button
                                type="button"
                                onClick={toggleSlugEditor}
                                style={{
                                    background: "transparent",
                                    border: "1px solid rgba(125,211,252,0.25)",
                                    color: "#7dd3fc",
                                    borderRadius: "var(--radius)",
                                    padding: "0.15rem 0.5rem",
                                    cursor: "pointer",
                                    fontSize: "0.72rem",
                                    opacity: 0.75,
                                }}
                            >
                                {publishDeployment.customSlug ? t("workspace.ui.editSlug") : t("workspace.ui.setSlug")}
                            </button>
                            <button
                                type="button"
                                onClick={handleUnpublish}
                                disabled={publishState === "loading"}
                                style={{
                                    background: "transparent",
                                    border: "1px solid rgba(239,68,68,0.30)",
                                    color: "#ef4444",
                                    borderRadius: "var(--radius)",
                                    padding: "0.15rem 0.5rem",
                                    cursor: "pointer",
                                    fontSize: "0.72rem",
                                }}
                            >
                                {t("workspace.ui.unpublish")}
                            </button>
                            {isPublishStale && (
                                <>
                                    <span style={{ color: "#f59e0b", fontSize: "0.72rem", display: "flex", alignItems: "center", gap: "0.2rem" }}>
                                        {t("workspace.ui.staleVersion", { published: publishedVersionNumber ?? "?", current: activeVersionNumber ?? "?" })}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => void handlePublish()}
                                        disabled={publishState === "loading"}
                                        style={{
                                            background: "transparent",
                                            border: "1px solid rgba(245,158,11,0.40)",
                                            color: "#f59e0b",
                                            borderRadius: "var(--radius)",
                                            padding: "0.15rem 0.5rem",
                                            cursor: "pointer",
                                            fontSize: "0.72rem",
                                        }}
                                    >
                                        {t("workspace.ui.updatePublish")}
                                    </button>
                                </>
                            )}
                        </div>

                        {/* Row 2: inline slug editor (shown when slugEditMode) */}
                        {slugEditMode && (
                            <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", paddingTop: "0.15rem" }}>
                                <input
                                    type="text"
                                    value={slugInput}
                                    onChange={(e) => updateSlugInput(e.target.value)}
                                    placeholder={t("workspace.ui.slugPlaceholder")}
                                    maxLength={30}
                                    style={{
                                        background: "var(--surface)",
                                        border: "1px solid rgba(125,211,252,0.35)",
                                        borderRadius: "var(--radius)",
                                        color: "var(--text)",
                                        fontSize: "0.78rem",
                                        padding: "0.15rem 0.45rem",
                                        width: "14rem",
                                        outline: "none",
                                    }}
                                />
                                <span style={{
                                    fontSize: "0.72rem",
                                    color: slugCheckState === "available" ? "#4ade80"
                                        : slugCheckState === "taken" ? "#ef4444"
                                        : slugCheckState === "error" ? "#ef4444"
                                        : slugCheckState === "invalid" ? "#f59e0b"
                                        : slugCheckState === "reserved" ? "#f59e0b"
                                        : slugCheckState === "checking" ? "#6b7280"
                                        : "#6b7280",
                                    minWidth: "4.5rem",
                                }}>
                                    {slugCheckState === "checking" ? t("workspace.ui.slugChecking")
                                        : slugCheckState === "available" ? t("workspace.ui.slugAvailable")
                                        : slugCheckState === "taken" ? t("workspace.ui.slugTaken")
                                        : slugCheckState === "invalid" ? t("workspace.ui.slugInvalid")
                                        : slugCheckState === "reserved" ? t("workspace.ui.slugReserved")
                                        : slugCheckState === "error" ? t("workspace.ui.slugError")
                                        : ""}
                                </span>
                                <button
                                    type="button"
                                    onClick={handleSlugSave}
                                    disabled={slugSaving || (!!slugInput.trim() && slugCheckState !== "available")}
                                    style={{
                                        background: "transparent",
                                        border: "1px solid rgba(74,222,128,0.40)",
                                        color: "#4ade80",
                                        borderRadius: "var(--radius)",
                                        padding: "0.15rem 0.5rem",
                                        cursor: slugSaving || (!!slugInput.trim() && slugCheckState !== "available") ? "not-allowed" : "pointer",
                                        fontSize: "0.72rem",
                                        opacity: slugSaving || (!!slugInput.trim() && slugCheckState !== "available") ? 0.45 : 1,
                                    }}
                                >
                                    {slugSaving ? t("workspace.ui.slugSaving") : t("workspace.ui.slugSave")}
                                </button>
                                {publishDeployment.customSlug && (
                                    <button
                                        type="button"
                                        onClick={() => void handleSlugRemove()}
                                        disabled={slugSaving}
                                        style={{
                                            background: "transparent",
                                            border: "1px solid rgba(239,68,68,0.30)",
                                            color: "#ef4444",
                                            borderRadius: "var(--radius)",
                                            padding: "0.15rem 0.5rem",
                                            cursor: "pointer",
                                            fontSize: "0.72rem",
                                        }}
                                    >
                                        {t("workspace.ui.slugRemove")}
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={cancelSlugEdit}
                                    style={{
                                        background: "transparent",
                                        border: "none",
                                        color: "#6b7280",
                                        cursor: "pointer",
                                        fontSize: "0.72rem",
                                        padding: "0.15rem 0.3rem",
                                    }}
                                >
                                    {t("workspace.ui.slugCancel")}
                                </button>
                            </div>
                        )}
                    </div>
                )}

                {(previewTab === "preview" || splitMode) && hasPreviewArtifacts && (
                    <PreviewViewportSelector value={previewViewport} onChange={setPreviewViewport} />
                )}

                </>
                )}
                <div className="workspace-preview-canvas">
                    {/* The Prompt tab is the one view that must work WITHOUT an artifact: a turn
                        that produced no code is exactly the turn whose prompt needs reading. It
                        used to sit behind `artifacts &&` like the code tabs, so a chat-only reply
                        hid the only record of what had been sent — the inspector never mounted
                        and never asked the journal for anything. */}
                    {!artifacts && previewTab === "prompt" && PromptCanvas()}

                    {!artifacts && previewTab !== "prompt" && (
                        <div style={emptyStateStyle}>
                            <div style={{ fontSize: "2.2rem", marginBottom: "0.75rem" }}>⬡</div>
                            <h2 style={{ fontSize: "1.1rem", fontWeight: 700, marginBottom: "0.4rem" }}>{t("workspace.ui.noCodeTitle")}</h2>
                            <p style={{ color: "var(--text-muted)", fontSize: "0.9rem", maxWidth: 480, textAlign: "center" }}>
                                {t("workspace.ui.noCodeHint")}
                            </p>
                        </div>
                    )}

                    {artifacts && splitMode && (
                        <DualView
                            orientation={uiBeta ? splitOrientation(codeLayout) : "horizontal"}
                            leftPane={
                                <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
                                    {PreviewCanvas()}
                                </div>
                            }
                            rightPane={
                                previewTab === "prompt" ? PromptCanvas() :
                                previewTab === "html" ? (
                                    <CodeEditorPanel
                                        key={`html-${artifactsKey}`}
                                        language="html"
                                        value={editorHtml}
                                        onChange={(value) => setEditorHtml(value)}
                                        onSelectionChange={setEditorSelectionLabel}
                                        onCodeSelectionChange={(data) =>
                                            setCodeEditorSelection(data ? { language: "html", ...data } : null)
                                        }
                                        onSave={activeConvId ? () => void handleSaveEditorSnapshot() : undefined}
                                        isSaving={isSavingEditorSnapshot}
                                    />
                                ) :
                                previewTab === "css" ? (
                                    <CodeEditorPanel
                                        key={`css-${artifactsKey}`}
                                        language="css"
                                        value={editorCss}
                                        onChange={(value) => setEditorCss(value)}
                                        onSelectionChange={setEditorSelectionLabel}
                                        onCodeSelectionChange={(data) =>
                                            setCodeEditorSelection(data ? { language: "css", ...data } : null)
                                        }
                                        onSave={activeConvId ? () => void handleSaveEditorSnapshot() : undefined}
                                        isSaving={isSavingEditorSnapshot}
                                    />
                                ) :
                                previewTab === "js" ? (
                                    <CodeEditorPanel
                                        key={`js-${artifactsKey}`}
                                        language="javascript"
                                        value={editorJs}
                                        onChange={(value) => setEditorJs(value)}
                                        onSelectionChange={setEditorSelectionLabel}
                                        onCodeSelectionChange={(data) =>
                                            setCodeEditorSelection(data ? { language: "js", ...data } : null)
                                        }
                                        onSave={activeConvId ? () => void handleSaveEditorSnapshot() : undefined}
                                        isSaving={isSavingEditorSnapshot}
                                    />
                                ) :
                                (
                                    <CodeEditorPanel
                                        key={`html-${artifactsKey}`}
                                        language="html"
                                        value={editorHtml}
                                        onChange={(value) => setEditorHtml(value)}
                                        onSelectionChange={setEditorSelectionLabel}
                                        onCodeSelectionChange={(data) =>
                                            setCodeEditorSelection(data ? { language: "html", ...data } : null)
                                        }
                                        onSave={activeConvId ? () => void handleSaveEditorSnapshot() : undefined}
                                        isSaving={isSavingEditorSnapshot}
                                    />
                                )
                            }
                        />
                    )}

                    {artifacts && !splitMode && previewTab === "preview" && PreviewCanvas()}

                    {artifacts && !splitMode && previewTab === "html" && (
                        <CodeEditorPanel
                            key={`html-${artifactsKey}`}
                            language="html"
                            value={editorHtml}
                            onChange={(value) => setEditorHtml(value)}
                            onSelectionChange={setEditorSelectionLabel}
                            onCodeSelectionChange={(data) =>
                                setCodeEditorSelection(data ? { language: "html", ...data } : null)
                            }
                            onSave={activeConvId ? () => void handleSaveEditorSnapshot() : undefined}
                            isSaving={isSavingEditorSnapshot}
                        />
                    )}
                    {artifacts && !splitMode && previewTab === "css" && (
                        <CodeEditorPanel
                            key={`css-${artifactsKey}`}
                            language="css"
                            value={editorCss}
                            onChange={(value) => setEditorCss(value)}
                            onSelectionChange={setEditorSelectionLabel}
                            onCodeSelectionChange={(data) =>
                                setCodeEditorSelection(data ? { language: "css", ...data } : null)
                            }
                            onSave={activeConvId ? () => void handleSaveEditorSnapshot() : undefined}
                            isSaving={isSavingEditorSnapshot}
                        />
                    )}
                    {artifacts && !splitMode && previewTab === "js" && (
                        <CodeEditorPanel
                            key={`js-${artifactsKey}`}
                            language="javascript"
                            value={editorJs}
                            onChange={(value) => setEditorJs(value)}
                            onSelectionChange={setEditorSelectionLabel}
                            onCodeSelectionChange={(data) =>
                                setCodeEditorSelection(data ? { language: "js", ...data } : null)
                            }
                            onSave={activeConvId ? () => void handleSaveEditorSnapshot() : undefined}
                            isSaving={isSavingEditorSnapshot}
                        />
                    )}



                    {artifacts && !splitMode && previewTab === "prompt" && PromptCanvas()}
                </div>
                {uiBeta ? (
                    <PreviewDock
                        view={previewTab === "preview" && !splitMode ? "preview" : previewTab === "prompt" ? "prompt" : "code"}
                        split={splitMode}
                        mode={canvasMode}
                        onMode={setCanvasMode}
                        hasArtifacts={hasPreviewArtifacts}
                        canEdit={Boolean(artifacts)}
                        savingEdit={isSavingEditVersion}
                        canSaveEdit={editDirty}
                        notice={dockNotice ? {
                            ...dockNotice,
                            action: dockNotice.tone === "ok" && isPublishStale ? { label: t("workspaceV2.dock.updateSite"), onClick: () => { setDockNotice(null); void handlePublish(); } } : undefined,
                            onClose: () => setDockNotice(null),
                        } : null}
                        onSaveEdit={handleTriggerEditSave}
                        viewportSlot={<ViewportSwitch value={previewViewport} onChange={setPreviewViewport} />}
                        onCode={() => (previewTab === "html" || previewTab === "css" || previewTab === "js" ? selectPreviewTab("preview") : openCodeView())}
                        aboveCodeDrawer={splitMode && codeLayout === "below"}
                        onPrompt={() => {
                            // The prompt opens where the code opens — beside the preview by default — so the
                            // preview stays in sight (owner, 2026-12-04).
                            if (previewTab === "prompt") { selectPreviewTab("preview"); return; }
                            selectPreviewTab("prompt");
                            setSplitMode(preferredCodeLayout !== "full");
                        }}
                        onBackToPreview={() => selectPreviewTab("preview")}
                        previewPending={previewPending}
                        images={{ items: editMode ? editMediaList : [], selectedId: editMediaSelectedId, onPick: selectEditMediaItem, onRescan: rescanEditMedia }}
                    />
                ) : null}
            </section>
        </div>
        </div>

        <ProjectHubDialog
            open={hubOpen}
            projectId={projectId}
            projectName={projectName || "…"}
            location={hubLocation}
            onNavigate={navigateHub}
            onClose={closeProjectHub}
            layout={uiBeta ? "sidebar" : "tabs"}
            onRename={(name: string) => setProjectName(name)}
            facts={{
                presetLabel: presetCatalog.find(p => p.id === projectPresetId)?.labelIt,
                presetRecommendedModelLabel: pipelineModelOverride?.applied
                    ? `Pipeline: ${pipelineModelOverride.provider} · ${pipelineModelOverride.model}`
                    : presetCatalog.find(p => p.id === projectPresetId)?.recommendedModel?.label ?? presetCatalog.find(p => p.id === projectPresetId)?.recommendedModel?.modelId,
                publishedUrl: publishDeployment?.status === "live" ? publishDeployment.publicUrl : null,
                totalCostEur: Math.max(projectDbCostEur, promptOpsSummary.totalCost + (projectAiAnalytics?.totals.imageCost ?? 0)),
                thumbnailSnapshotId: previewSnapshots.find((snap) => snap.isActive && snap.thumbnailPath)?.id,
            }}
            briefGuideQuestions={presetCatalog.find(p => p.id === projectPresetId)?.briefGuideQuestions}
            onExportZip={artifacts ? () => { closeProjectHub(); setExportDialogOpen(true); } : undefined}
            onAssetsChanged={() => void loadProjectAssets()}
        />
        <MediaPickerDialog
            projectId={projectId}
            open={mediaPickerOpen}
            onClose={() => {
                setMediaPickerOpen(false);
                void loadProjectAssets();
            }}
            onPick={(asset) => void handleApplyAsset(asset)}
        />
        <LlmProviderErrorDialog
            open={Boolean(llmErrorDialog)}
            error={llmErrorDialog}
            onOpenChange={(open) => {
                if (!open) setLlmErrorDialog(null);
            }}
        />
        </div>
    );
}

// ─── SnapshotHistoryPanel → see apps/web/components/workspace/SnapshotHistoryPanel.tsx ───

// ─── Inspect infrastructure: PF_INSPECT_SCRIPT, PF_EDIT_SCRIPT → see ./iframe-scripts.ts ───



async function copyTextToClipboard(text: string) {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return;
    }

    if (typeof document === "undefined") return;
    const helper = document.createElement("textarea");
    helper.value = text;
    helper.setAttribute("readonly", "true");
    helper.style.position = "absolute";
    helper.style.left = "-9999px";
    document.body.appendChild(helper);
    helper.select();
    document.execCommand("copy");
    document.body.removeChild(helper);
}

function CodeEditorPanel({
    language,
    value,
    onChange,
    onSelectionChange,
    onCodeSelectionChange,
    onSave,
    isSaving,
}: {
    language: "html" | "css" | "javascript";
    value: string;
    onChange: (value: string) => void;
    onSelectionChange: (label: string) => void;
    onCodeSelectionChange?: (data: { startLine: number; endLine: number; selectedText: string } | null) => void;
    onSave?: () => void;
    isSaving?: boolean;
}) {
    const [fontSize, setFontSize] = useState(13);
    const { t } = useTranslation();
    const editorRef = useRef<any>(null);

    const handleFormat = useCallback(() => {
        editorRef.current?.getAction("editor.action.formatDocument")?.run();
    }, []);

    const toolbarBtnStyle: React.CSSProperties = {
        background: "none",
        border: "1px solid var(--border)",
        borderRadius: "var(--radius)",
        cursor: "pointer",
        color: "var(--text-muted)",
        fontSize: "0.7rem",
        padding: "0.15rem 0.45rem",
        lineHeight: 1.4,
    };

    return (
        <div className="workspace-code-editor-shell">
            {/* Editor toolbar */}
            <div
                style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "0.4rem",
                    padding: "0.25rem 0.55rem",
                    background: "#0b1220",
                    borderBottom: "1px solid var(--border)",
                    flexShrink: 0,
                }}
            >
                <button
                    type="button"
                    style={toolbarBtnStyle}
                    onClick={handleFormat}
                    title={t("workspace.ui.codeEditor.beautifyTitle")}
                >
                    ✦ Beautify
                </button>
                <span style={{ color: "var(--border)", fontSize: "0.72rem", userSelect: "none" }}>│</span>
                <span style={{ color: "var(--text-muted)", fontSize: "0.68rem", userSelect: "none" }}>
                    {t("workspace.ui.codeEditor.shortcuts")}
                </span>
                {onSave && (
                    <button
                        type="button"
                        disabled={isSaving}
                        onClick={onSave}
                        title={t("workspace.ui.codeEditor.saveVersionTitle")}
                        style={{
                            ...toolbarBtnStyle,
                            background: isSaving ? undefined : "rgba(125,211,252,0.08)",
                            color: isSaving ? "var(--text-muted)" : "#7dd3fc",
                            borderColor: "#7dd3fc",
                            cursor: isSaving ? "wait" : "pointer",
                            fontWeight: 700,
                        }}
                    >
                        {isSaving ? t("workspace.ui.codeEditor.saving") : t("workspace.ui.codeEditor.saveVersion")}
                    </button>
                )}
                <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: "0.3rem" }}>
                    <span style={{ color: "var(--text-muted)", fontSize: "0.68rem", userSelect: "none" }}>{t("workspace.ui.codeEditor.font")}</span>
                    <button
                        type="button"
                        style={toolbarBtnStyle}
                        onClick={() => setFontSize((s) => Math.max(10, s - 1))}
                        title={t("workspace.ui.codeEditor.fontDecrease")}
                    >
                        A−
                    </button>
                    <span
                        style={{
                            color: "var(--text-muted)",
                            fontSize: "0.68rem",
                            minWidth: "3ch",
                            textAlign: "center",
                            userSelect: "none",
                        }}
                    >
                        {fontSize}
                    </span>
                    <button
                        type="button"
                        style={toolbarBtnStyle}
                        onClick={() => setFontSize((s) => Math.min(28, s + 1))}
                        title={t("workspace.ui.codeEditor.fontIncrease")}
                    >
                        A+
                    </button>
                </div>
            </div>
            <MonacoEditor
                height="100%"
                language={language}
                theme="vs-dark"
                value={value}
                onChange={(next) => onChange(next ?? "")}
                onMount={(editor) => {
                    editorRef.current = editor;
                    editor.focus();
                    // Auto-beautify on mount — handles minified single-line code
                    setTimeout(() => {
                        editor.getAction("editor.action.formatDocument")?.run();
                    }, 250);
                    editor.onDidChangeCursorSelection((event) => {
                        const selection = event.selection;
                        const start = Math.min(selection.startLineNumber, selection.endLineNumber);
                        const end = Math.max(selection.startLineNumber, selection.endLineNumber);
                        const hasSelection = !selection.isEmpty();

                        onSelectionChange(
                            hasSelection
                                ? `Selezione righe ${start}-${end}`
                                : `Cursore riga ${selection.positionLineNumber}, col ${selection.positionColumn}`
                        );

                        if (onCodeSelectionChange) {
                            if (hasSelection) {
                                const selectedText = editor.getModel()?.getValueInRange(selection) ?? "";
                                onCodeSelectionChange({ startLine: start, endLine: end, selectedText });
                            } else {
                                onCodeSelectionChange(null);
                            }
                        }
                    });
                }}
                options={{
                    // Layout
                    minimap: { enabled: true, renderCharacters: false, scale: 1 },
                    scrollBeyondLastLine: false,
                    automaticLayout: true,
                    wordWrap: "off",
                    // Typography
                    fontSize,
                    fontFamily: "JetBrains Mono, Fira Code, monospace",
                    fontLigatures: true,
                    lineNumbers: "on",
                    renderLineHighlight: "all",
                    tabSize: 2,
                    contextmenu: true,
                    // Brackets & indentation
                    bracketPairColorization: { enabled: true },
                    guides: { bracketPairs: true, bracketPairsHorizontal: true, indentation: true },
                    matchBrackets: "always",
                    // Hover card with docs & type info
                    hover: { enabled: true, delay: 300, sticky: true },
                    // Signature / parameter hints
                    parameterHints: { enabled: true, cycle: true },
                    // Inline completions while typing
                    quickSuggestions: { other: true, comments: false, strings: true },
                    suggestOnTriggerCharacters: true,
                    wordBasedSuggestions: "currentDocument",
                    suggest: {
                        showKeywords: true,
                        showSnippets: true,
                        showClasses: true,
                        showFunctions: true,
                        showVariables: true,
                        showConstants: true,
                        showMethods: true,
                        showProperties: true,
                        preview: true,
                        insertMode: "replace",
                    },
                    // Occurrence highlighting (all uses of the selected symbol)
                    occurrencesHighlight: "singleFile",
                    selectionHighlight: true,
                    // Sticky class/function header at the top of the viewport
                    stickyScroll: { enabled: true, maxLineCount: 5 },
                    // Color swatches for CSS values
                    colorDecorators: true,
                    // Code folding
                    folding: true,
                    foldingHighlight: true,
                    showFoldingControls: "always",
                    // Smooth UX
                    cursorSmoothCaretAnimation: "on",
                    smoothScrolling: true,
                    // Ctrl+scroll to zoom font size interactively
                    mouseWheelZoom: true,
                    // Auto-format pasted code
                    formatOnPaste: true,
                    // Inlay hints — type annotations and parameter names
                    inlayHints: { enabled: "on" },
                    // Code lens — reference counts etc (useful for JS)
                    codeLens: true,
                }}
            />
        </div>
    );
}

function MetaStat({
    label,
    value,
    mono = false,
}: {
    label: string;
    value: React.ReactNode;
    mono?: boolean;
}) {
    return (
        <div className="rounded-md border border-border bg-muted/20 p-3">
            <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</div>
            <div className={mono ? "mt-1 break-all font-mono text-sm text-foreground" : "mt-1 text-sm font-medium text-foreground"}>
                {value}
            </div>
        </div>
    );
}

function MessageOutcomeBadges({ message }: { message: MessageDto }) {
    const { t } = useTranslation();
    const summary = getMessageOutcomeSummary(message);
    if (!summary.hasSnapshot && !summary.hasMedia) {
        return null;
    }

    return (
        <div className="mb-3 flex flex-wrap items-center gap-1.5">
            {summary.hasSnapshot ? (
                <Badge variant="outline" className="text-[10px] uppercase">
                    {t("workspace.ui.messageOutcome.artifactLinked")}
                </Badge>
            ) : null}
            {summary.hasMedia ? (
                <Badge variant={summary.degraded ? "secondary" : "success"} className="text-[10px] uppercase">
                    {t("workspace.ui.messageOutcome.mediaCount", {
                        resolved: summary.resolvedCount,
                        total: message.metadata?.mediaResolution?.mediaKeys.length ?? 0,
                    })}
                </Badge>
            ) : null}
            {summary.failedCount > 0 ? (
                <Badge variant="destructive" className="text-[10px] uppercase">
                    {t("workspace.ui.messageOutcome.failedCount", { count: summary.failedCount })}
                </Badge>
            ) : null}
        </div>
    );
}

function RequestInsightDialog({
    message,
    open,
    onOpenChange,
}: {
    message: MessageDto;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) {
    const { t } = useTranslation();
    const metadata = message.metadata;
    if (!metadata) return null;

    const mediaResolution = metadata.mediaResolution;
    const resolvedCount = getMediaResolvedCount(mediaResolution);
    const failedCount = getMediaFailedCount(mediaResolution);
    const systemMsg = metadata.promptingTrace?.messagesSentToLlm?.find((entry) => entry.role === "system");
    const generatedArtifacts = metadata.generatedArtifacts;

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-3xl">
                <DialogHeader>
                    <DialogTitle>{t("workspace.ui.requestInsight.title")}</DialogTitle>
                    <DialogDescription>
                        {t("workspace.ui.requestInsight.description")}
                    </DialogDescription>
                </DialogHeader>

                <ScrollArea className="max-h-[75vh] pr-4">
                    <div className="space-y-4">
                        <div className="flex flex-wrap items-center gap-2">
                            <Badge variant="outline" className="text-[10px] uppercase">{message.role}</Badge>
                            {metadata.provider ? (
                                <Badge variant="outline" className="text-[10px] uppercase">{metadata.provider}</Badge>
                            ) : null}
                            {metadata.model ? (
                                <Badge variant="secondary" className="text-[10px] uppercase">
                                    {metadata.model.split("/").pop()}
                                </Badge>
                            ) : null}
                            {mediaResolution ? (
                                <Badge variant={mediaResolution.degraded ? "secondary" : "success"} className="text-[10px] uppercase">
                                    {mediaResolution.degraded
                                        ? t("workspace.ui.requestInsight.mediaDegraded")
                                        : t("workspace.ui.requestInsight.mediaResolved")}
                                </Badge>
                            ) : null}
                        </div>

                        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                            <MetaStat label={t("workspace.ui.requestInsight.snapshot")} value={clipIdentifier(metadata.snapshotId)} mono />
                            <MetaStat label={t("workspace.ui.requestInsight.duration")} value={formatDuration(metadata.executionTimeMs)} />
                            <MetaStat label={t("workspace.ui.requestInsight.tokens")} value={metadata.tokenUsage?.totalTokens?.toLocaleString() ?? "—"} />
                            <MetaStat label={t("workspace.ui.requestInsight.cost")} value={formatCostEur(metadata.costEstimate?.amount) || "€0"} />
                        </div>

                        {mediaResolution ? (
                            <div className="rounded-lg border border-border bg-background/60 p-4">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div>
                                        <div className="text-sm font-semibold text-foreground">{t("workspace.ui.requestInsight.mediaOutcomeTitle")}</div>
                                        <div className="text-xs text-muted-foreground">
                                            {t("workspace.ui.requestInsight.mediaOutcomeSubtitle", {
                                                count: mediaResolution.mediaKeys.length,
                                            })}
                                        </div>
                                    </div>
                                    <div className="flex flex-wrap gap-1.5">
                                        <Badge variant="success" className="text-[10px] uppercase">
                                            {t("workspace.ui.requestInsight.resolvedCount", { count: resolvedCount })}
                                        </Badge>
                                        {failedCount > 0 ? (
                                            <Badge variant="destructive" className="text-[10px] uppercase">
                                                {t("workspace.ui.requestInsight.failedCount", { count: failedCount })}
                                            </Badge>
                                        ) : null}
                                    </div>
                                </div>
                                {mediaResolution.directives?.length ? (
                                    <div className="mt-3 space-y-2">
                                        {mediaResolution.directives.slice(0, 6).map((directive) => (
                                            <div key={directive.key} className="rounded-md border border-border bg-card/70 p-3">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <Badge variant="outline" className="text-[10px] uppercase">{directive.key}</Badge>
                                                    <Badge
                                                        variant={
                                                            directive.status === "unresolved"
                                                                ? "destructive"
                                                                : directive.status === "fallback_resolved"
                                                                    ? "secondary"
                                                                    : "success"
                                                        }
                                                        className="text-[10px] uppercase"
                                                    >
                                                        {t(`workspace.ui.requestInsight.directiveStatus.${directive.status}`)}
                                                    </Badge>
                                                    {directive.provider ? (
                                                        <span className="text-xs text-muted-foreground">{directive.provider}</span>
                                                    ) : null}
                                                </div>
                                                {directive.semanticQuery ? (
                                                    <p className="mt-2 text-sm text-foreground">{directive.semanticQuery}</p>
                                                ) : null}
                                            </div>
                                        ))}
                                    </div>
                                ) : null}
                            </div>
                        ) : null}

                        <DisclosurePanel
                            title={t("workspace.ui.requestInsight.artifactSummaryTitle")}
                            subtitle={t("workspace.ui.requestInsight.artifactSummarySubtitle")}
                        >
                            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                                <MetaStat
                                    label={t("workspace.ui.requestInsight.structuredParse")}
                                    value={metadata.structuredParseValid
                                        ? t("workspace.ui.requestInsight.parseValid")
                                        : t("workspace.ui.requestInsight.parseFailed")}
                                />
                                <MetaStat label={t("workspace.ui.requestInsight.htmlBytes")} value={generatedArtifacts?.html?.length?.toLocaleString() ?? "—"} />
                                <MetaStat label={t("workspace.ui.requestInsight.cssBytes")} value={generatedArtifacts?.css?.length?.toLocaleString() ?? "—"} />
                                <MetaStat label={t("workspace.ui.requestInsight.jsBytes")} value={generatedArtifacts?.js?.length?.toLocaleString() ?? "—"} />
                            </div>
                        </DisclosurePanel>

                        <DisclosurePanel
                            title={t("workspace.ui.requestInsight.technicalTraceTitle")}
                            subtitle={t("workspace.ui.requestInsight.technicalTraceSubtitle")}
                        >
                            <div className="space-y-3">
                                <div className="grid gap-3 sm:grid-cols-2">
                                    <MetaStat label={t("workspace.ui.requestInsight.snapshotId")} value={metadata.snapshotId ?? "—"} mono />
                                    <MetaStat label={t("workspace.ui.requestInsight.promptConfig")} value={metadata.promptingTrace?.promptConfigId ?? "—"} mono />
                                </div>
                                <div className="grid gap-3 sm:grid-cols-2">
                                    <MetaStat label={t("workspace.ui.requestInsight.llmMessagesSent")} value={metadata.promptingTrace?.messagesSentToLlm?.length ?? 0} />
                                    <MetaStat
                                        label={t("workspace.ui.requestInsight.systemPromptEstimate")}
                                        value={t("workspace.ui.requestInsight.systemPromptEstimateValue", {
                                            count: estimateTokens(systemMsg?.content).toLocaleString(),
                                        })}
                                    />
                                </div>
                                {mediaResolution ? (
                                    <>
                                        <Separator />
                                        <div className="grid gap-3 sm:grid-cols-2">
                                            <MetaStat label={t("workspace.ui.requestInsight.traceIds")} value={mediaResolution.traceIds.join(", ") || "—"} mono />
                                            <MetaStat label={t("workspace.ui.requestInsight.assetIds")} value={mediaResolution.assetIds.join(", ") || "—"} mono />
                                        </div>
                                    </>
                                ) : null}
                            </div>
                        </DisclosurePanel>
                    </div>
                </ScrollArea>
            </DialogContent>
        </Dialog>
    );
}

function RequestMetaInfo({ message, variant = "message" }: { message: MessageDto | undefined; variant?: "message" | "global" }) {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    const [dialogOpen, setDialogOpen] = useState(false);
    const [tooltipStyle, setTooltipStyle] = useState<React.CSSProperties>({});
    const containerRef = useRef<HTMLDivElement>(null);

    function openTooltip() {
        if (containerRef.current) {
            const r = containerRef.current.getBoundingClientRect();
            setTooltipStyle({
                position: "fixed",
                bottom: `calc(100vh - ${Math.round(r.top)}px + 8px)`,
                left: `${Math.round(r.left)}px`,
            });
        }
        setOpen(true);
    }

    if (!message || !message.metadata) return null;

    const m = message.metadata;
    const usage = m.tokenUsage;
    const cost = m.costEstimate;
    const trace = m.promptingTrace;
    const operation = m.operation;
    const mediaResolution = m.mediaResolution;
    const mediaResolvedCount = getMediaResolvedCount(mediaResolution);
    const mediaFailedCount = getMediaFailedCount(mediaResolution);

    // Preprompt weight
    const systemMsg = trace?.messagesSentToLlm?.find((x) => x.role === "system");
    const prePromptTokensEst = estimateTokens(systemMsg?.content);
    const prePromptChars = systemMsg?.content?.length ?? 0;
    const msgsSentCount = trace?.messagesSentToLlm?.length ?? 0;

    const tooltipTitle = variant === "global" ? t("workspace.ui.reqMeta.detailsGlobal") : t("workspace.ui.reqMeta.details");

    // Compact label shown in the badge
    const badgeLabel = (() => {
        const parts: string[] = [];
        if (usage) parts.push(`${usage.totalTokens.toLocaleString()} tok`);
        if (m.executionTimeMs) parts.push(formatDuration(m.executionTimeMs));
        if (cost?.amount) parts.push(formatCostEur(cost.amount));
        if (mediaResolution?.mediaKeys?.length) {
            parts.push(t("workspace.ui.reqMeta.badgeMedia", {
                resolved: mediaResolvedCount,
                total: mediaResolution.mediaKeys.length,
            }));
        }
        return parts.length ? parts.join(" · ") : t("workspace.ui.reqMeta.badgeInfo");
    })();

    return (
        <>
            <div ref={containerRef} className="req-meta-info flex items-center gap-2"
                onMouseEnter={openTooltip}
                onMouseLeave={() => setOpen(false)}
            >
                <button
                    type="button"
                    className="req-meta-badge"
                    onClick={() => setOpen((v) => !v)}
                    aria-label={tooltipTitle}
                >
                    ℹ {badgeLabel}
                </button>
                {(m.snapshotId || mediaResolution) ? (
                    <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 px-2 text-[11px]"
                        onClick={() => setDialogOpen(true)}
                    >
                        {t("workspace.ui.requestInsight.openDetails")}
                    </Button>
                ) : null}

                {open && (
                    <div className="req-meta-tooltip" style={tooltipStyle}>
                    <div className="req-meta-tooltip-title">{tooltipTitle}</div>

                    {operation && (
                        <>
                            <div className="req-meta-section">
                                <span className="req-meta-label">{t("workspace.ui.reqMeta.flow")}</span>
                                <span className="req-meta-value">{operation.label ?? operation.kind}</span>
                            </div>
                            {operation.target && (
                                <div className="req-meta-section">
                                    <span className="req-meta-label">{t("workspace.ui.reqMeta.target")}</span>
                                    <span className="req-meta-value">{operation.target}</span>
                                </div>
                            )}
                            <div className="req-meta-divider" />
                        </>
                    )}

                    {/* Provider / Model */}
                    <div className="req-meta-section">
                        <span className="req-meta-label">{t("workspace.ui.reqMeta.provider")}</span>
                        <span className="req-meta-value">{m.provider ?? "—"}</span>
                    </div>
                    <div className="req-meta-section">
                        <span className="req-meta-label">{t("workspace.ui.reqMeta.model")}</span>
                        <span className="req-meta-value">{m.model ?? "—"}</span>
                    </div>
                    {m.finishReason && (
                        <div className="req-meta-section">
                            <span className="req-meta-label">{t("workspace.ui.reqMeta.finishReason")}</span>
                            <span className="req-meta-value">{m.finishReason}</span>
                        </div>
                    )}
                    {m.snapshotId && (
                        <div className="req-meta-section">
                            <span className="req-meta-label">{t("workspace.ui.reqMeta.snapshot")}</span>
                            <span className="req-meta-value" style={{ fontSize: "0.6rem", wordBreak: "break-all" }}>{m.snapshotId}</span>
                        </div>
                    )}
                    {mediaResolution && (
                        <>
                            <div className="req-meta-divider" />
                            <div className="req-meta-section">
                                <span className="req-meta-label">{t("workspace.ui.reqMeta.mediaStatus")}</span>
                                <span className="req-meta-value">
                                    {mediaResolution.degraded
                                        ? t("workspace.ui.reqMeta.mediaDegraded")
                                        : t("workspace.ui.reqMeta.mediaResolved")}
                                </span>
                            </div>
                            <div className="req-meta-section">
                                <span className="req-meta-label">{t("workspace.ui.reqMeta.mediaResolvedCount")}</span>
                                <span className="req-meta-value">{mediaResolvedCount}</span>
                            </div>
                            <div className="req-meta-section">
                                <span className="req-meta-label">{t("workspace.ui.reqMeta.mediaFailedCount")}</span>
                                <span className="req-meta-value">{mediaFailedCount}</span>
                            </div>
                            <div className="req-meta-section">
                                <span className="req-meta-label">{t("workspace.ui.reqMeta.mediaKeys")}</span>
                                <span className="req-meta-value" style={{ wordBreak: "break-word" }}>
                                    {mediaResolution.mediaKeys.length > 0 ? mediaResolution.mediaKeys.join(", ") : "—"}
                                </span>
                            </div>
                        </>
                    )}

                    {/* Token usage */}
                    {usage && (
                        <>
                            <div className="req-meta-divider" />
                            <div className="req-meta-section">
                                <span className="req-meta-label">{t("workspace.ui.reqMeta.promptTokens")}</span>
                                <span className="req-meta-value">{usage.promptTokens.toLocaleString()}</span>
                            </div>
                            <div className="req-meta-section">
                                <span className="req-meta-label">{t("workspace.ui.reqMeta.completionTokens")}</span>
                                <span className="req-meta-value">{usage.completionTokens.toLocaleString()}</span>
                            </div>
                            <div className="req-meta-section">
                                <span className="req-meta-label">{t("workspace.ui.reqMeta.totalTokens")}</span>
                                <span className="req-meta-value" style={{ fontWeight: 600 }}>{usage.totalTokens.toLocaleString()}</span>
                            </div>
                        </>
                    )}

                    {/* Preprompt weight */}
                    {trace && (
                        <>
                            <div className="req-meta-divider" />
                            <div className="req-meta-section">
                                <span className="req-meta-label">{t("workspace.ui.reqMeta.prepromptSystem")}</span>
                                <span className="req-meta-value">~{prePromptTokensEst.toLocaleString()} tok ({prePromptChars.toLocaleString()} chars)</span>
                            </div>
                            <div className="req-meta-section">
                                <span className="req-meta-label">{t("workspace.ui.reqMeta.msgsSent")}</span>
                                <span className="req-meta-value">{msgsSentCount}</span>
                            </div>
                            {trace.promptConfigId && (
                                <div className="req-meta-section">
                                    <span className="req-meta-label">{t("workspace.ui.reqMeta.promptConfigId")}</span>
                                    <span className="req-meta-value" style={{ fontSize: "0.6rem", wordBreak: "break-all" }}>{trace.promptConfigId}</span>
                                </div>
                            )}
                        </>
                    )}

                    {/* Timing */}
                    {m.executionTimeMs != null && (
                        <>
                            <div className="req-meta-divider" />
                            <div className="req-meta-section">
                                <span className="req-meta-label">{t("workspace.ui.reqMeta.execTime")}</span>
                                <span className="req-meta-value">{formatDuration(m.executionTimeMs)} ({m.executionTimeMs.toLocaleString()}ms)</span>
                            </div>
                        </>
                    )}

                    {/* Cost */}
                    {cost && (
                        <>
                            <div className="req-meta-divider" />
                            <div className="req-meta-section">
                                <span className="req-meta-label">{t("workspace.ui.reqMeta.totalCost")}</span>
                                <span className="req-meta-value" style={{ fontWeight: 600 }}>{formatCostEur(cost.amount) || "€0"}</span>
                            </div>
                            <div className="req-meta-section">
                                <span className="req-meta-label">{t("workspace.ui.reqMeta.tokenCost")}</span>
                                <span className="req-meta-value">{formatCostEur(cost.breakdown.tokenCost) || "€0"}</span>
                            </div>
                            <div className="req-meta-section">
                                <span className="req-meta-label">{t("workspace.ui.reqMeta.imageCost")}</span>
                                <span className="req-meta-value">{formatCostEur(cost.breakdown.imageCost) || "€0"}</span>
                            </div>
                            <div className="req-meta-section">
                                <span className="req-meta-label">{t("workspace.ui.reqMeta.videoCost")}</span>
                                <span className="req-meta-value">{formatCostEur(cost.breakdown.videoCost) || "€0"}</span>
                            </div>
                            <div className="req-meta-section">
                                <span className="req-meta-label">{t("workspace.ui.reqMeta.eurPerKTok")}</span>
                                <span className="req-meta-value">€{cost.unitRates.textEurPer1kTokens.toFixed(4)}</span>
                            </div>
                            {cost.providerCostUsd != null && (
                                <div className="req-meta-section">
                                    <span className="req-meta-label">{t("workspace.ui.reqMeta.providerUsd")}</span>
                                    <span className="req-meta-value">${cost.providerCostUsd.toFixed(6)}</span>
                                </div>
                            )}
                        </>
                    )}

                    {/* Parse status */}
                    {m.structuredParseValid != null && (
                        <>
                            <div className="req-meta-divider" />
                            <div className="req-meta-section">
                                <span className="req-meta-label">{t("workspace.ui.reqMeta.structuredParse")}</span>
                                <span className="req-meta-value">{m.structuredParseValid ? t("workspace.ui.reqMeta.parseValid") : t("workspace.ui.reqMeta.parseFailed")}</span>
                            </div>
                        </>
                    )}
                    </div>
                )}
            </div>
            <RequestInsightDialog
                message={message}
                open={dialogOpen}
                onOpenChange={setDialogOpen}
            />
        </>
    );
}

function MessageBubble({ message }: { message: MessageDto }) {
    const { t } = useTranslation();
    const [copyLabel, setCopyLabel] = useState(() => t("workspace.ui.messageBubble.copy"));
    const isUser = message.role === "user";
    // A failed generation is an error even when the HTTP call succeeded: the model answered,
    // the answer could not be parsed, and nothing was saved. Rendering that as an ordinary reply
    // is what made "nessuna versione salvata" read like a normal chat turn. `structuredParseValid`
    // is stored truth, so conversations written before this fix render correctly too.
    const isError = message.role === "error" || message.metadata?.structuredParseValid === false;
    const operation = message.metadata?.operation;

    const chatStructured = message.metadata?.chatStructured ?? (!isUser && !isError ? parseChatFromContent(message.content) : null);

    return (
        <div className="message-bubble-shell" style={{ display: "flex", flexDirection: "column", alignItems: isUser ? "flex-end" : "flex-start", padding: "0.35rem 0.45rem" }}>
            <div
                className="message-bubble-content"
                style={{
                    maxWidth: "92%",
                    background: isUser ? "var(--accent)" : isError ? "rgba(239,68,68,0.10)" : "var(--surface)",
                    border: isUser ? "none" : `1px solid ${isError ? "var(--danger)" : "var(--border)"}`,
                    // The left rule is what makes a failure scannable in a long transcript: the
                    // tint alone reads as decoration, an unbroken red edge does not.
                    borderLeft: isError ? "3px solid var(--danger)" : undefined,
                    boxShadow: isError ? "0 0 0 1px rgba(239,68,68,0.18)" : undefined,
                    borderRadius: "var(--radius)",
                    padding: "0.55rem 0.75rem",
                    fontSize: "0.86rem",
                    lineHeight: 1.48,
                    // Body stays readable; the badge and the border carry the red. All-red prose
                    // at 0.86rem is harder to read precisely when it matters most.
                    color: "var(--text)",
                    wordBreak: "break-word",
                }}
            >
                <button
                    type="button"
                    className="message-copy-button"
                    onClick={async () => {
                        try {
                            await copyTextToClipboard(message.content);
                            setCopyLabel(t("workspace.ui.messageBubble.copied"));
                            window.setTimeout(() => setCopyLabel(t("workspace.ui.messageBubble.copy")), 1200);
                        } catch {
                            setCopyLabel(t("workspace.ui.messageBubble.copyError"));
                            window.setTimeout(() => setCopyLabel(t("workspace.ui.messageBubble.copy")), 1200);
                        }
                    }}
                    title={t("workspace.ui.messageBubble.copyTitle")}
                    aria-label={t("workspace.ui.messageBubble.copyTitle")}
                >
                    {copyLabel}
                </button>
                {isError && (
                    <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", marginBottom: "0.4rem", flexWrap: "wrap" }}>
                        <span
                            style={{
                                fontSize: "0.66rem",
                                fontWeight: 700,
                                letterSpacing: "0.04em",
                                textTransform: "uppercase",
                                padding: "0.12rem 0.4rem",
                                borderRadius: "999px",
                                background: "rgba(239,68,68,0.16)",
                                color: "var(--danger)",
                                border: "1px solid rgba(239,68,68,0.45)",
                            }}
                        >
                            ⚠ {t("workspace.ui.messageBubble.errorBadge")}
                        </span>
                        <span style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}>
                            {t("workspace.ui.messageBubble.errorHint")}
                        </span>
                    </div>
                )}
                {operation && (
                    <div style={{ display: "flex", alignItems: "center", gap: "0.35rem", marginBottom: "0.45rem", flexWrap: "wrap" }}>
                        <span
                            style={{
                                fontSize: "0.66rem",
                                fontWeight: 700,
                                letterSpacing: "0.04em",
                                textTransform: "uppercase",
                                padding: "0.12rem 0.4rem",
                                borderRadius: "999px",
                                background: "rgba(125,211,252,0.12)",
                                color: "#7dd3fc",
                                border: "1px solid rgba(125,211,252,0.25)",
                            }}
                        >
                            ⚙ {operation.label ?? operation.kind}
                        </span>
                        {operation.mode && (
                            <span style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}>
                                {operation.mode}
                            </span>
                        )}
                    </div>
                )}
                {!isUser && !isError ? <MessageOutcomeBadges message={message} /> : null}
                {chatStructured ? (
                    <div>
                        <p style={{ margin: 0 }}>{chatStructured.summary}</p>
                        {chatStructured.bullets.length > 0 && (
                            <ul style={{ margin: "0.5rem 0 0", paddingLeft: "1.2rem" }}>
                                {chatStructured.bullets.map((b, i) => <li key={i} style={{ marginBottom: "0.18rem" }}>{b}</li>)}
                            </ul>
                        )}
                        {chatStructured.nextActions.length > 0 && (
                            <div style={{ marginTop: "0.5rem" }}>
                                <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginBottom: "0.2rem", textTransform: "uppercase", letterSpacing: "0.04em" }}>{t("workspace.ui.messageBubble.nextSteps")}</div>
                                <ol style={{ margin: 0, paddingLeft: "1.2rem" }}>
                                    {chatStructured.nextActions.map((a, i) => <li key={i} style={{ marginBottom: "0.18rem" }}>{a}</li>)}
                                </ol>
                            </div>
                        )}
                    </div>
                ) : (
                    <span style={{ whiteSpace: "pre-wrap" }}>{message.content}</span>
                )}
            </div>
            <span style={{ fontSize: "0.65rem", color: "var(--text-muted)", marginTop: "0.18rem" }}>
                {operation?.label ? `${message.role} · ${operation.label}` : message.role}
            </span>
            {/* Failures keep their meta strip: a run that burned tokens and produced nothing is
                exactly when "which model, how long, what did it cost" matters most. Messages with
                no metadata (a transport error) render nothing — RequestMetaInfo bails out. */}
            {!isUser && <RequestMetaInfo message={message} />}
        </div>
    );
}

const controlSelectStyle: React.CSSProperties = {
    background: "var(--surface-2)",
    border: "1px solid var(--border)",
    color: "var(--text)",
    borderRadius: "var(--radius)",
    fontSize: "0.8rem",
    padding: "0.22rem 0.5rem",
    outline: "none",
    cursor: "pointer",
};

const emptyStateStyle: React.CSSProperties = {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    height: "100%",
    color: "var(--text)",
};

const textareaStyle: React.CSSProperties = {
    flex: 1,
    background: "var(--surface-2)",
    border: "1px solid var(--border)",
    borderRadius: "var(--radius)",
    color: "var(--text)",
    fontSize: "0.92rem",
    padding: "0.6rem 0.85rem",
    resize: "none",
    lineHeight: 1.5,
    outline: "none",
    fontFamily: "var(--font)",
};

export default function WorkspacePage() {
    return (
        <WorkspaceLayoutProvider>
            <WorkspacePageContent />
        </WorkspaceLayoutProvider>
    );
}
