"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Paperclip, ArrowRight, X, ChevronDown, Loader2, Upload, Mic, Square, Settings, Copy, Zap, Eye, Dices } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { GeneratorConfig, VibeGenerationMode } from "@andy-code-cat/contracts";
import { GeneratorComposerDialog, type ComposerRun } from "@/components/generator/GeneratorComposer";
import { useSpeechDictation } from "@/hooks/useSpeechDictation";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ProviderModelPicker } from "@/components/llm/ProviderModelPicker";
import { ModeSelector, type EntryMode } from "./ModeSelector";
import { VibeCoreBackground } from "./VibeCoreBackground";
import { ScrollBlurOverlay } from "./ScrollBlurOverlay";
import { classifyVibeIntent, getVibeConfig, prefillGuidedDraft, readVibeLinks } from "@/lib/api/vibecore";
import { extractPromptUrls, type WebReferenceOutcomeDto } from "@andy-code-cat/contracts";
import { WebReferenceStatusList } from "./WebReferenceStatusList";
import { getGuidedPipelineConfig } from "@/lib/api/pipelines";
import { createProject, deleteProject, getProjectAsset, startBackgroundRun, uploadProjectAsset, updateProject } from "@/lib/api";
import { BACKGROUND_RUN_PROMPT_MAX_CHARS, isGenericProjectName } from "@andy-code-cat/contracts";
import { ApiError } from "@/lib/api/call";
import { getLlmProviders, type LlmProviderCatalogDto } from "@/lib/api/llm";
import { useNotifications } from "@/lib/notifications";
import { getRecoveryStatus, discardPendingProject } from "@/lib/api/recovery";
import { ZeroEffortRecoveryModal } from "@/components/recovery/ZeroEffortRecoveryModal";
import { shouldOfferRecovery, buildResumeHandoff, RESUME_STORAGE_KEY } from "@/lib/recovery/resumeHandoff";
import { BACKGROUND_RUN_PROMPT_MIN_CHARS, type ZeroEffortRecoveryStatus } from "@andy-code-cat/contracts";
import { projectNameFrom } from "@/lib/projectName";
import { platformDefaultModel } from "@/components/dashboard-v2/modelChoice";

const DEFAULT_ATTACHMENT_POLICY = {
    maxAttachmentsPerPrompt: 10,
    maxFileSizeBytes: 10 * 1024 * 1024,
    maxTotalBytes: 100 * 1024 * 1024,
    warningThresholdBytes: 80 * 1024 * 1024,
};
const PIPELINE_MODEL_OVERRIDE_KEY = "vibecore_pipeline_model_override";
const ACCEPTED_MIME_TYPES = [
    // Documents
    "application/pdf",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/msword",
    "application/json",
    "text/plain",
    "text/markdown",
    "text/x-markdown",
    "text/html",
    "application/xhtml+xml",
    "text/csv",
    "application/csv",
    // RTF
    "application/rtf",
    "text/rtf",
    "text/richtext",
    // OpenDocument Text
    "application/vnd.oasis.opendocument.text",
    // Spreadsheets
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.ms-excel",
    // Presentations
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "application/vnd.ms-powerpoint",
    // Images
    "image/png",
    "image/jpeg",
    "image/gif",
    "image/webp",
    "image/svg+xml",
    "image/bmp",
    "image/tiff",
    // Modern image formats — transcoded server-side before vision LLM
    "image/heic",
    "image/heif",
    "image/avif",
];
/** Browser/OS combinations that report an empty file.type for these extensions. */
const FALLBACK_EXTENSIONS = [".rtf", ".odt"];

type EntryPhase = "idle" | "classifying" | "creating" | "uploading" | "analyzing" | "reading" | "prefilling" | "redirecting" | "queuing";
type EntryGenerationMode = Extract<VibeGenerationMode, "auto">;

/** i18n keys for phase labels — translated at render time. */
const PHASE_LABEL_KEYS: Record<EntryPhase, string> = {
    idle:        "",
    classifying: "vibecore.phase.classifying",
    creating:    "vibecore.phase.creating",
    uploading:   "vibecore.phase.uploading",
    analyzing:   "vibecore.phase.analyzing",
    reading:     "vibecore.phase.reading",
    prefilling:  "vibecore.phase.prefilling",
    redirecting: "vibecore.phase.redirecting",
    queuing:     "vibecore.phase.queuing",
};

/** Same floor as the background-run contract (createBackgroundRunSchema). */
/** The server rule for auto-mode runs (createBackgroundRunSchema), not a second number. */
const MIN_BACKGROUND_PROMPT_CHARS = BACKGROUND_RUN_PROMPT_MIN_CHARS;
const AUTO_MODE_STORAGE_KEY = "andy.vibe.autoMode";

/** Auto-mode is the default; "Review" (the guided flow with the brief to confirm) is the opt-out. */
function readAutoModePreference(): boolean {
    try {
        return window.localStorage.getItem(AUTO_MODE_STORAGE_KEY) !== "0";
    } catch {
        return true;
    }
}

function writeAutoModePreference(on: boolean): void {
    try {
        window.localStorage.setItem(AUTO_MODE_STORAGE_KEY, on ? "1" : "0");
    } catch {
        // A preference that cannot be remembered is still applied for this page.
    }
}

const MIN_PROMPT_CHARS = 3;
/**
 * Mirrors backend VIBE_PROMPT_MAX_CHARS in apps/api/.../vibecoreRoutes.ts.
 * Generous defensive ceiling — verbosity in the prompt is welcome; this only
 * guards against runaway input. The counter surfaces it before the backend 400s,
 * so a too-long prompt never fails silently.
 */
const MAX_PROMPT_CHARS = 12000;
/** Only reveal the character counter once the prompt approaches the ceiling. */
const PROMPT_COUNTER_THRESHOLD = Math.floor(MAX_PROMPT_CHARS * 0.9);
const STRUCTURED_ENRICHMENT_POLL_INTERVAL_MS = 800;
const STRUCTURED_ENRICHMENT_MAX_WAIT_MS = 12_000;

interface FilePill {
    file: File;
    id: string;
}

export interface PipelineModelOverride {
    provider: string;
    model: string;
}

interface VibeErrorDetails {
    title: string;
    message: string;
    status?: number;
    code?: string;
    phase: EntryPhase;
    files?: string[];
    details?: unknown;
}

function toVibeErrorDetails(error: unknown, phase: EntryPhase, fallbackTitle: string): VibeErrorDetails {
    const files = typeof error === "object" && error !== null && Array.isArray((error as { failedUploadNames?: unknown }).failedUploadNames)
        ? (error as { failedUploadNames: string[] }).failedUploadNames
        : undefined;
    if (error instanceof ApiError) {
        return {
            title: fallbackTitle,
            message: error.userMessage ?? error.message,
            status: error.status,
            code: error.code,
            phase,
            files,
            details: error.details ?? error.body,
        };
    }
    if (error instanceof Error) {
        return {
            title: fallbackTitle,
            message: error.message,
            phase,
            files,
        };
    }
    return {
        title: fallbackTitle,
        message: String(error || fallbackTitle),
        phase,
    };
}

function formatErrorDetails(details: VibeErrorDetails): string {
    return JSON.stringify({
        phase: details.phase,
        status: details.status,
        code: details.code,
        message: details.message,
        files: details.files,
        details: details.details,
    }, null, 2);
}

function loadPipelineModelOverride(): PipelineModelOverride | null {
    try {
        const raw = localStorage.getItem(PIPELINE_MODEL_OVERRIDE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Partial<PipelineModelOverride>;
        if (typeof parsed.provider === "string" && parsed.provider && typeof parsed.model === "string" && parsed.model) {
            return { provider: parsed.provider, model: parsed.model };
        }
    } catch {
        // ignore
    }
    return null;
}

function savePipelineModelOverride(value: PipelineModelOverride | null) {
    try {
        if (value) {
            localStorage.setItem(PIPELINE_MODEL_OVERRIDE_KEY, JSON.stringify(value));
        } else {
            localStorage.removeItem(PIPELINE_MODEL_OVERRIDE_KEY);
        }
    } catch {
        // ignore
    }
}

const MODE_GLOW: Record<EntryMode, string> = {
    vibe:    "#8b5cf6",
    guided:  "#3b82f6",
    project: "#10b981",
};

const STRUCTURED_DATA_MIME_TYPES = new Set([
    "application/json",
    "text/csv",
    "application/csv",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/xml",
    "text/xml",
    "application/sql",
    "text/sql",
    "text/x-sql",
]);

function isStructuredDataMime(mimeType: string): boolean {
    const mime = mimeType.toLowerCase().split(";")[0]!.trim();
    return STRUCTURED_DATA_MIME_TYPES.has(mime);
}

async function waitForStructuredAssetReadiness(
    token: string,
    projectId: string,
    assetIds: string[],
): Promise<void> {
    if (assetIds.length === 0) return;
    const deadline = Date.now() + STRUCTURED_ENRICHMENT_MAX_WAIT_MS;
    const pending = new Set(assetIds);

    while (pending.size > 0 && Date.now() < deadline) {
        await Promise.allSettled(Array.from(pending).map(async (assetId) => {
            const { asset } = await getProjectAsset(token, projectId, assetId);
            const status = asset.enrichmentTrace?.provenance?.enrichmentStatus;
            if (status === "ready" || status === "failed" || status === "skipped") {
                pending.delete(assetId);
            }
        }));
        if (pending.size === 0) return;
        await new Promise((resolve) => window.setTimeout(resolve, STRUCTURED_ENRICHMENT_POLL_INTERVAL_MS));
    }
}

/**
 * New interface: what the composer's model chip needs. It drives the same override as the ⚙ panel
 * (`updatePipelineOverride`, the one path every submit reads) — `null` is the system default.
 */
export interface VibeModelControl {
    override: PipelineModelOverride | null;
    setOverride: (next: PipelineModelOverride | null) => void;
    /** Opens the full picker (the existing ProviderModelPicker panel). */
    openPicker: () => void;
    providers: LlmProviderCatalogDto[];
    /** The catalog's active provider: with `providers`, what "Automatico" resolves to. */
    activeProvider?: string;
    disabled: boolean;
}

interface VibeCoreEntryProps {
    token: string;
    /** Controlled mode — owned by the parent (dashboard page). */
    mode: EntryMode;
    /** Called for Vibe ↔ Guided changes. Project Mode is handled internally by this component. */
    onModeChange: (mode: EntryMode) => void;
    /**
     * New interface (UI beta): content above the heading (Andy, the mode bar), told whether a
     * request is in flight; the animated background is replaced by the static one.
     */
    heroSlot?: (busy: boolean) => ReactNode;
    staticBackground?: boolean;
    /** New interface: content between the composer and the auto-mode note (the mode selector). */
    belowComposerSlot?: ReactNode;
    /** Cmd/Ctrl+K focuses the prompt (classic). The new interface gives the shortcut to its search. */
    cmdKFocus?: boolean;
    /** New interface: a model chip in the composer row, in place of the ⚙ button. */
    modelSlot?: (control: VibeModelControl) => ReactNode;
    /**
     * New interface: the generator of the GeneratorComposer popup (KIOSK_MODE.md §12.7). A dice
     * button beside the mic opens it; its run starts like a Vibe run in auto mode.
     */
    composerGenerator?: GeneratorConfig;
}

export function VibeCoreEntry({ token, mode, onModeChange, heroSlot, belowComposerSlot, staticBackground, cmdKFocus = true, modelSlot, composerGenerator }: VibeCoreEntryProps) {
    const router = useRouter();
    const { t, i18n } = useTranslation();
    const { add: addNotification, trackBackgroundRun, setPanelOpen, backgroundRunLimits } = useNotifications();
    const textareaRef = useRef<HTMLTextAreaElement>(null);

    const [prompt, setPrompt] = useState("");
    const [files, setFiles] = useState<FilePill[]>([]);
    const [phase, setPhase] = useState<EntryPhase>("idle");
    const phaseRef = useRef<EntryPhase>("idle");
    // Cycling hint index — advances every 2.3s with a short fade-out/-in transition
    const [hintIndex, setHintIndex] = useState(0);
    const [hintVisible, setHintVisible] = useState(true);

    useEffect(() => {
        if (phase === "idle") {
            setHintIndex(0);
            setHintVisible(true);
            return;
        }
        const timer = setInterval(() => {
            setHintVisible(false);
            setTimeout(() => {
                setHintIndex((prev) => prev + 1);
                setHintVisible(true);
            }, 280);
        }, 2300);
        return () => clearInterval(timer);
    }, [phase]);

    const [error, setError] = useState<string | null>(null);
    const [errorDetails, setErrorDetails] = useState<VibeErrorDetails | null>(null);
    const [serverWarnings, setServerWarnings] = useState<string[]>([]);
    /** The prompt's links as the reading step left them (STYLE_FROM_URL.md §8), shown while the brief is written. */
    const [linkStatuses, setLinkStatuses] = useState<WebReferenceOutcomeDto[]>([]);
    const [linkProjectId, setLinkProjectId] = useState<string | null>(null);
    const [isDragOver, setIsDragOver] = useState(false);
    const [providersCatalog, setProvidersCatalog] = useState<LlmProviderCatalogDto[]>([]);
    // New interface: the composer row stays on one line (see the bottom row below).
    const compactRow = Boolean(modelSlot);
    const [catalogActiveProvider, setCatalogActiveProvider] = useState<string | undefined>(undefined);
    // Interrupted-run recovery (docs/specs/INTERRUPTED_RUN_RECOVERY.md §3). Held here rather than
    // handed to the launch page because the offer must be answered before leaving Vibe: continuing
    // to the empty form is the outcome the modal exists to prevent.
    const [recoveryStatus, setRecoveryStatus] = useState<ZeroEffortRecoveryStatus | null>(null);
    const [recoveryProjectId, setRecoveryProjectId] = useState<string | null>(null);
    const [recoveryBusy, setRecoveryBusy] = useState(false);
    const [pipelineOverride, setPipelineOverride] = useState<PipelineModelOverride | null>(null);
    // The model the whole pipeline runs on: the user's choice, or with "Automatico" nothing — the
    // server pins the platform default (`pinAutomaticModel`) for classification, brief and run
    // alike, so it is the one decision (owner, 2026-12-04: one selected model for the whole
    // pipeline; B5 audit P6). The default is computed here only for the label.
    const pipelineModel = () => pipelineOverride ?? undefined;
    const [modelOverrideOpen, setModelOverrideOpen] = useState(false);
    const [attachmentPolicy, setAttachmentPolicy] = useState(DEFAULT_ATTACHMENT_POLICY);
    const generationMode: EntryGenerationMode = "auto";
    // Auto-mode (docs/specs/BACKGROUND_RUNS.md): the whole flow runs on the server — brief
    // auto-approved, generation, publish — and the notification manager follows it.
    const [autoMode, setAutoMode] = useState(true);
    const [backgroundStarted, setBackgroundStarted] = useState<string | null>(null);
    // The "started in background" notice is a confirmation, not a state: it closes itself after 10 s.
    useEffect(() => {
        if (!backgroundStarted) return;
        const timer = setTimeout(() => setBackgroundStarted(null), 10_000);
        return () => clearTimeout(timer);
    }, [backgroundStarted]);

    useEffect(() => {
        setAutoMode(readAutoModePreference());
    }, []);

    function toggleAutoMode() {
        setAutoMode((current) => {
            writeAutoModePreference(!current);
            return !current;
        });
        setError(null);
        setBackgroundStarted(null);
    }

    /** Auto-mode submit: queue the run and give the home back at once. */
    async function handleBackgroundSubmit() {
        const trimmed = prompt.trim();
        setError(null);
        setErrorDetails(null);
        setServerWarnings([]);
        setBackgroundStarted(null);
        // Same rule as the server (createBackgroundRunSchema): say it here, plainly, before sending.
        if (trimmed.length < BACKGROUND_RUN_PROMPT_MIN_CHARS) {
            setError(t("vibecore.autoMode.tooShort", { min: BACKGROUND_RUN_PROMPT_MIN_CHARS, count: trimmed.length }));
            return;
        }
        if (await startRun(trimmed, { label: trimmed })) setPrompt("");
    }

    /**
     * Starts a background run (auto mode): the prompt field's, or the GeneratorComposer's with the
     * preset its format row pins and the draft its proposal already made. The attached files go
     * with it either way.
     */
    async function startRun(runPrompt: string, options: { label: string; presetId?: string; projectId?: string }): Promise<boolean> {
        setError(null);
        setErrorDetails(null);
        setServerWarnings([]);
        setBackgroundStarted(null);
        setEntryPhase("queuing");
        // With files: the project is created here (or the composer's draft is used) and the files
        // uploaded to it (their analysis starts at once, on the server); the run waits for it
        // before writing the brief.
        let attachmentProjectId: string | null = null;
        try {
            let attachmentAssetIds: string[] | undefined;
            let runProjectId = options.projectId;
            if (files.length > 0) {
                if (!runProjectId) {
                    const projectResult = await createProject(token, projectNameFrom(options.label, t("vibecore.newProject", "New project")));
                    attachmentProjectId = projectResult.project.id;
                    runProjectId = attachmentProjectId;
                }
                const uploadProjectId = runProjectId;
                setEntryPhase("uploading");
                const uploads = await Promise.allSettled(files.map((pill) =>
                    uploadProjectAsset(token, uploadProjectId, pill.file, { scope: "project", useInProject: true })));
                attachmentAssetIds = uploads.flatMap((result) => (result.status === "fulfilled" ? [result.value.asset.id] : []));
                const failed = files.filter((_, index) => uploads[index]?.status !== "fulfilled").map((pill) => pill.file.name);
                if (failed.length === files.length) {
                    throw new Error(t("vibecore.uploadAllFailed", {
                        files: failed.join(", "),
                        defaultValue: "Unable to upload attached files: {{files}}. Check the session and try again.",
                    }));
                }
                if (failed.length > 0) {
                    setServerWarnings([t("vibecore.uploadPartialFailed", { files: failed.join(", "), defaultValue: "Some files were not uploaded: {{files}}" })]);
                }
            }
            const { run } = await startBackgroundRun(token, {
                prompt: runPrompt,
                uiLanguage: i18n.language?.split("-")[0] ?? "en",
                provider: pipelineModel()?.provider,
                model: pipelineModel()?.model,
                generationMode,
                ...(options.presetId ? { presetId: options.presetId } : {}),
                ...(runProjectId ? { projectId: runProjectId } : {}),
                ...(attachmentAssetIds ? { attachmentAssetIds } : {}),
            });
            attachmentProjectId = null;
            trackBackgroundRun(run);
            setPanelOpen(true);
            setFiles([]);
            setBackgroundStarted(options.label.slice(0, 80));
            return true;
        } catch (err) {
            // A project made only to hold the files of a run that did not start is removed.
            await cleanupPrematureProject(attachmentProjectId);
            setError(err instanceof ApiError && err.userMessage
                ? err.userMessage
                : err instanceof Error ? err.message : t("vibecore.autoMode.startFailed"));
            return false;
        } finally {
            setEntryPhase("idle");
        }
    }

    // ── GeneratorComposer (KIOSK_MODE.md §12.7) ───────────────────────────────────────────────
    const [composerOpen, setComposerOpen] = useState(false);
    /** The draft project the proposal made: the run uses it, a closed composer removes it. */
    const composerDraftRef = useRef<string | null>(null);
    /** Changes at every open and close: a proposal that answers for a closed composer is dropped. */
    const composerSessionRef = useRef(0);
    /** A run is starting from the composer: closing now would delete the project the run uses. */
    const composerStartingRef = useRef(false);

    const openComposer = () => {
        composerSessionRef.current += 1;
        setComposerOpen(true);
    };

    const proposeForComposer = async (request: string): Promise<{ title: string; summary: string } | null> => {
        const uiLanguage = i18n.language?.split("-")[0] ?? "en";
        const session = composerSessionRef.current;
        const sentDraft = composerDraftRef.current;
        const result = await prefillGuidedDraft(token, {
            prompt: request,
            projectId: sentDraft ?? undefined,
            generationMode: "auto",
            uiLanguage,
            provider: pipelineModel()?.provider,
            model: pipelineModel()?.model,
            variant: "proposal",
        });
        if (session !== composerSessionRef.current) {
            // The composer closed meanwhile: a draft made for this answer is nobody's (the one sent
            // was already removed on close).
            if (result.projectId && result.projectId !== sentDraft) void cleanupPrematureProject(result.projectId);
            return null;
        }
        if (result.projectId) composerDraftRef.current = result.projectId;
        if (result.skipped) return null;
        const title = isGenericProjectName(result.draft.businessName) ? "" : result.draft.businessName.trim();
        return { title, summary: (result.draft.projectSummary || result.draft.primaryGoal || "").trim() };
    };

    const startComposerRun = async (run: ComposerRun): Promise<boolean> => {
        const lang = i18n.language?.startsWith("it") ? "it" : "en";
        const label = run.brief.trim() || composerGenerator?.copy?.title[lang] || run.prompt;
        composerStartingRef.current = true;
        try {
            const started = await startRun(run.prompt, { label, presetId: run.presetId, projectId: composerDraftRef.current ?? undefined });
            if (started) {
                composerDraftRef.current = null;
                composerSessionRef.current += 1;
                setComposerOpen(false);
            }
            return started;
        } finally {
            composerStartingRef.current = false;
        }
    };

    const closeComposer = (open: boolean) => {
        if (open) {
            openComposer();
            return;
        }
        // Escape or the close button while the run starts: the run's project must stay.
        if (composerStartingRef.current) return;
        composerSessionRef.current += 1;
        setComposerOpen(false);
        // A draft made only for proposals the person did not use is removed.
        const draft = composerDraftRef.current;
        composerDraftRef.current = null;
        void cleanupPrematureProject(draft);
    };

    function setEntryPhase(next: EntryPhase) {
        phaseRef.current = next;
        setPhase(next);
    }

    async function cleanupPrematureProject(projectId: string | null): Promise<void> {
        if (!projectId) return;
        try {
            await deleteProject(token, projectId);
        } catch (cleanupError) {
            console.warn("Unable to clean up premature Vibe project", cleanupError);
        }
    }

    useEffect(() => {
        setPipelineOverride(loadPipelineModelOverride());
    }, []);

    useEffect(() => {
        let cancelled = false;
        void getLlmProviders(token)
            .then((response) => {
                if (!cancelled) {
                    setProvidersCatalog(response.providers ?? []);
                    setCatalogActiveProvider(response.activeProvider);
                }
            })
            .catch(() => {
                if (!cancelled) setProvidersCatalog([]);
            });

        void getVibeConfig(token)
            .then((response) => {
                if (!cancelled) {
                    setAttachmentPolicy(response.attachmentPolicy ?? DEFAULT_ATTACHMENT_POLICY);
                }
            })
            .catch(() => {
                if (!cancelled) setAttachmentPolicy(DEFAULT_ATTACHMENT_POLICY);
            });
        return () => { cancelled = true; };
    }, [token]);

    function updatePipelineOverride(next: PipelineModelOverride | null) {
        setPipelineOverride(next);
        savePipelineModelOverride(next);
    }

    function applyPipelineModelParams(query: URLSearchParams) {
        if (!pipelineOverride) return;
        query.set("preferredProvider", pipelineOverride.provider);
        query.set("preferredModel", pipelineOverride.model);
    }

    // Cmd/Ctrl + K focuses input from anywhere on the page
    useEffect(() => {
        if (!cmdKFocus) return;
        function onKeyDown(e: KeyboardEvent) {
            if ((e.metaKey || e.ctrlKey) && e.key === "k") {
                e.preventDefault();
                textareaRef.current?.focus();
            }
        }
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [cmdKFocus]);

    function handleEntryModeChange(next: EntryMode) {
        if (next === "project") {
            // Project Mode: create a blank project + go straight to the Workspace.
            // The parent resets the mode to "vibe" so returning to dashboard shows Vibe.
            void handleProjectMode();
            return;
        }
        // Vibe / Guided: delegate to parent.
        onModeChange(next);
    }

    /**
     * Project Mode: creates a blank project (carrying current prompt + files if any),
     * then navigates straight to the Workspace so its auto-templating engine can classify
     * the intent on first generation.
    * The UI model override wins; otherwise the Project Mode generation task determines which
    * provider/model is used.
     */
    async function handleProjectMode() {
        setEntryPhase("creating");
        setErrorDetails(null);
        let createdProjectId: string | null = null;
        let handoffCompleted = false;
        try {
            const projectName = projectNameFrom(prompt, t("vibecore.newProject", "Nuovo progetto"));
            const projectResult = await createProject(token, projectName);
            const projectId = projectResult.project.id;
            createdProjectId = projectId;

            if (files.length > 0) {
                setEntryPhase("uploading");
                const uploadResults = await Promise.allSettled(
                    files.map((pill) =>
                        uploadProjectAsset(token, projectId, pill.file, {
                            scope: "project",
                            useInProject: true,
                        }),
                    ),
                );
                const failedUploadNames = uploadResults
                    .map((result, index) => result.status === "fulfilled" ? null : (files[index]?.file.name ?? "file"))
                    .filter((name): name is string => Boolean(name));
                if (failedUploadNames.length === files.length) {
                    throw Object.assign(new Error(
                        t("vibecore.uploadAllFailed", {
                            files: failedUploadNames.join(", "),
                            defaultValue: "Unable to upload attached files: {{files}}. Check the session and try again.",
                        }),
                    ), { failedUploadNames });
                }
                if (failedUploadNames.length > 0) {
                    setServerWarnings((prev) => [
                        ...new Set([
                            ...prev,
                            t("vibecore.uploadPartialFailed", {
                                files: failedUploadNames.join(", "),
                                defaultValue: "Some files were not uploaded: {{files}}",
                            }),
                        ]),
                    ]);
                }
            }

            setEntryPhase("redirecting");
            const query = new URLSearchParams();
            if (prompt.trim()) query.set("autoPrompt", prompt.trim().slice(0, 2000));
            applyPipelineModelParams(query);

            // Apply the Project Mode generation task's provider/model only when no UI override is active.
            try {
                const pipelineConfig = await getGuidedPipelineConfig(token, projectId);
                if (!pipelineOverride && pipelineConfig?.projectModeGenerate?.provider) {
                    query.set("preferredProvider", pipelineConfig.projectModeGenerate.provider);
                }
                if (!pipelineOverride && pipelineConfig?.projectModeGenerate?.model) {
                    query.set("preferredModel", pipelineConfig.projectModeGenerate.model);
                }
            } catch {
                // Non-blocking: proceed without preferred model if config fetch fails
            }

            handoffCompleted = true;
            router.push(`/workspace/${projectId}?${query.toString()}`);
        } catch (err) {
            if (!handoffCompleted) {
                await cleanupPrematureProject(createdProjectId);
            }
            const details = toVibeErrorDetails(err, phaseRef.current, t("vibecore.error", "An error occurred. Please try again."));
            setError(details.message || t("vibecore.error", "An error occurred. Please try again."));
            setErrorDetails(details);
            setEntryPhase("idle");
        }
    }

    const addFiles = useCallback((incoming: File[]) => {
        const maxFiles = attachmentPolicy.maxAttachmentsPerPrompt;
        const maxFileSizeBytes = attachmentPolicy.maxFileSizeBytes;
        // Some OS/browser combinations report an empty file.type for .rtf/.odt — fall back to extension.
        const isAccepted = (f: File) =>
            ACCEPTED_MIME_TYPES.includes(f.type)
            || (f.type === "" && FALLBACK_EXTENSIONS.some((ext) => f.name.toLowerCase().endsWith(ext)));
        const valid = incoming.filter(
            (f) => f.size <= maxFileSizeBytes && isAccepted(f),
        );
        if (valid.length < incoming.length) {
            setError(t("vibecore.attachLimitError", "Some files are unsupported or exceed the allowed limits."));
        } else {
            setError(null);
        }
        setFiles((prev) =>
            [
                ...prev,
                ...valid.map((file) => ({ file, id: `${file.name}-${Date.now()}-${Math.random()}` })),
            ].slice(0, maxFiles),
        );
    }, [attachmentPolicy.maxAttachmentsPerPrompt, attachmentPolicy.maxFileSizeBytes, t]);

    const structuredDatasetCount = files.reduce((count, pill) => {
        const mime = pill.file.type.toLowerCase().split(";")[0]!.trim();
        return count + (STRUCTURED_DATA_MIME_TYPES.has(mime) ? 1 : 0);
    }, 0);

    function removeFile(id: string) {
        setFiles((prev) => prev.filter((p) => p.id !== id));
    }

    function handleFileInput(e: React.ChangeEvent<HTMLInputElement>) {
        if (e.target.files) {
            addFiles(Array.from(e.target.files));
            e.target.value = "";
        }
    }

    function handleDragOver(e: React.DragEvent) {
        e.preventDefault();
        setIsDragOver(true);
    }

    function handleDragLeave(e: React.DragEvent) {
        // Only clear drag state when leaving the section entirely (not when moving to a child)
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
            setIsDragOver(false);
        }
    }

    function handleDrop(e: React.DragEvent) {
        e.preventDefault();
        setIsDragOver(false);
        if (e.dataTransfer.files) {
            addFiles(Array.from(e.dataTransfer.files));
        }
    }

    // Auto-grow textarea
    function handlePromptChange(e: React.ChangeEvent<HTMLTextAreaElement>) {
        setPrompt(e.target.value);
        const el = e.target;
        el.style.height = "auto";
        el.style.height = `${el.scrollHeight}px`;
    }

    async function handleSubmit(e?: React.FormEvent) {
        e?.preventDefault();
        if (
            prompt.trim().length < MIN_PROMPT_CHARS ||
            prompt.length > MAX_PROMPT_CHARS ||
            phase !== "idle"
        )
            return;
        if (autoMode) {
            if (autoModeAtLimit) return;
            await handleBackgroundSubmit();
            return;
        }
        setError(null);
        setErrorDetails(null);
        setServerWarnings([]);
        setLinkStatuses([]);
        setLinkProjectId(null);
        let createdProjectId: string | null = null;
        let handoffCompleted = false;
        const linkWarnings: string[] = [];

        try {
            // Layer Φ: classify intent
            setEntryPhase("classifying");
            const attachmentMeta = files.map((p) => ({
                filename: p.file.name,
                mimeType: p.file.type,
                sizeBytes: p.file.size,
            }));
            const uiLanguage = i18n.language?.split("-")[0] ?? "en";
            const classification = await classifyVibeIntent(token, {
                prompt: prompt.trim(),
                attachmentMeta,
                generationMode,
                provider: pipelineModel()?.provider,
                model: pipelineModel()?.model,
                uiLanguage,
            }).catch(() => null);
            if (classification?.warnings?.length) {
                setServerWarnings(classification.warnings);
            }
            const experimentalDataModeDetected = classification?.resolvedMode === "data_dashboard";
            if (experimentalDataModeDetected) {
                setServerWarnings((prev) => [
                    ...new Set([
                        ...prev,
                        t(
                            "vibecore.dataDashboardWarning",
                            "Data dashboard mode is alpha-only and disabled in the main Vibe flow. Continuing with the standard website pipeline.",
                        ),
                    ]),
                ]);
            }

            // Create project early so files (and their Layer D enrichment) can be uploaded
            // before the LLM prefill pass runs
            setEntryPhase("creating");
            const projectName = projectNameFrom(prompt, t("vibecore.newProject", "New project"));
            const presetId = classification?.templateId ?? undefined;
            let projectId = classification?.projectId;
            if (projectId) {
                const updatedProject = await updateProject(token, projectId, {
                    name: projectName,
                    ...(presetId ? { presetId } : {}),
                });
                projectId = updatedProject.project.id;
            } else {
                const projectResult = await createProject(token, projectName, presetId);
                projectId = projectResult.project.id;
                createdProjectId = projectId;
            }

            // Upload files to the new project (triggers async enrichment pipeline)
            const uploadedStructuredAssetIds: string[] = [];
            const uploadedFileNames = files.map((pill) => pill.file.name);
            if (files.length > 0) {
                setEntryPhase("uploading");
                const uploadResults = await Promise.allSettled(
                    files.map((pill) =>
                        uploadProjectAsset(token, projectId, pill.file, {
                            scope: "project",
                            useInProject: true,
                        }),
                    ),
                );
                const failedUploadNames: string[] = [];
                uploadResults.forEach((result, index) => {
                    if (result.status !== "fulfilled") {
                        failedUploadNames.push(files[index]?.file.name ?? "file");
                        return;
                    }
                    const sourceFile = files[index]?.file;
                    if (sourceFile && isStructuredDataMime(sourceFile.type)) {
                        uploadedStructuredAssetIds.push(result.value.asset.id);
                    }
                });
                if (failedUploadNames.length > 0) {
                    if (failedUploadNames.length === files.length) {
                        throw Object.assign(new Error(
                            t("vibecore.uploadAllFailed", {
                                files: failedUploadNames.join(", "),
                                defaultValue: "Unable to upload attached files: {{files}}. Check the session and try again.",
                            }),
                        ), { failedUploadNames });
                    }
                    setServerWarnings((prev) => [
                        ...new Set([
                            ...prev,
                            t("vibecore.uploadPartialFailed", {
                                files: failedUploadNames.join(", "),
                                defaultValue: "Some files were not uploaded: {{files}}",
                            }),
                        ]),
                    ]);
                }
            }

            if (uploadedStructuredAssetIds.length > 0) {
                setEntryPhase("analyzing");
                await waitForStructuredAssetReadiness(token, projectId, uploadedStructuredAssetIds);
            }

            // The prompt's links are read as style references before the brief (STYLE_FROM_URL.md
            // §8). The server finds them and reads them; here the check only decides whether to show
            // the phase. A link that cannot be read never stops the flow: the person is told to
            // attach a screenshot, and the brief proceeds.
            if (extractPromptUrls(prompt).length > 0) {
                setEntryPhase("reading");
                const read = await readVibeLinks(token, { projectId, prompt: prompt.trim() }).catch(() => null);
                if (read) {
                    setLinkStatuses(read.references);
                    setLinkProjectId(projectId);
                    for (const reference of read.references.filter((r) => r.status !== "ready")) {
                        linkWarnings.push(t("vibecore.links.unreadableWarning", { host: reference.host ?? reference.url }));
                    }
                    if (read.ignoredUrls.length > 0) {
                        linkWarnings.push(t("vibecore.links.ignored", { count: read.ignoredUrls.length }));
                    }
                    if (linkWarnings.length > 0) setServerWarnings((prev) => [...new Set([...prev, ...linkWarnings])]);
                }
            }

            // LLM prefill pass — now includes Layer D document context from uploaded assets
            setEntryPhase("prefilling");
            const prefillResult = await prefillGuidedDraft(token, {
                prompt: prompt.trim(),
                projectId,
                generationMode,
                attachmentMeta,
                templateId: experimentalDataModeDetected ? null : (classification?.templateId ?? null),
                formatHint: experimentalDataModeDetected ? null : (classification?.formatHint ?? null),
                provider: pipelineModel()?.provider,
                model: pipelineModel()?.model,
                uiLanguage,
            }).catch((err: unknown) => {
                addNotification({
                    label: t("vibecore.prefillFailedNotification.label"),
                    status: "error",
                    message: err instanceof Error ? err.message : undefined,
                });
                if (attachmentMeta.length > 0) {
                    throw err;
                }
                return null;
            });
            const serverWarningsForHandoff = [
                ...(classification?.warnings ?? []),
                ...linkWarnings,
                ...(prefillResult?.warnings ?? []),
            ].filter((w, i, a) => a.indexOf(w) === i);
            if (prefillResult?.warnings?.length) {
                setServerWarnings((prev) => [...new Set([...prev, ...prefillResult.warnings!])]);
            }

            // Store prefill draft in sessionStorage for launch page
            const hasPrefill = prefillResult && !prefillResult.skipped;
            if (hasPrefill) {
                // Rename the project with the AI-extracted business name so the launch
                // page and brief prompt start with a clean, meaningful title.
                const aiName = prefillResult.draft.businessName?.trim();
                if (aiName && aiName.length >= 2 && !isGenericProjectName(aiName)) {
                    updateProject(token, projectId, { name: aiName.slice(0, 120) }).catch(() => { });
                }
                const draftForLaunch = {
                    ...prefillResult.draft,
                    templateId: experimentalDataModeDetected ? null : (classification?.templateId ?? null),
                    formatHint: experimentalDataModeDetected ? null : (classification?.formatHint ?? null),
                    attachedDocuments: prefillResult.draft.attachedDocuments?.length
                        ? prefillResult.draft.attachedDocuments
                        : uploadedFileNames,
                };
                try {
                    sessionStorage.setItem(
                        `guided_prefill_${projectId}`,
                        JSON.stringify(draftForLaunch),
                    );
                } catch {
                    // sessionStorage unavailable — launch page falls back to manual wizard
                }
            }

            // Hand the warnings to the launch page the same way the draft is handed over.
            // Without this they die here: they are set into state and this component navigates away
            // in the same tick, so the banner that renders them never gets shown. A prefill that
            // failed then looks identical to one that was never attempted — the user lands on the
            // manual form with no idea the model refused.
            if (serverWarningsForHandoff.length > 0) {
                try {
                    sessionStorage.setItem(
                        `guided_warnings_${projectId}`,
                        JSON.stringify(serverWarningsForHandoff),
                    );
                } catch {
                    // sessionStorage unavailable — the warning is lost, which is the status quo ante
                }
            }

            // When the prefill failed, ask the server whether anything is worth resuming BEFORE
            // sending the user on to an empty form. The server owns that judgement (spec §4): a 402
            // or a bad key produced no partial work, and offering to resume from nothing costs the
            // user a second paid call for nothing. Only a row that actually carries material opens
            // the modal; everything else continues to the launch page exactly as before.
            if (!hasPrefill && token) {
                const recovery = await getRecoveryStatus(token, projectId).catch(() => null);
                if (shouldOfferRecovery(Boolean(hasPrefill), recovery)) {
                    handoffCompleted = true;   // the project is now the modal's to resume or delete
                    setRecoveryStatus(recovery!);
                    setRecoveryProjectId(projectId);
                    setEntryPhase("idle");
                    return;
                }
            }

            // Always navigate to launch page (Guided Mode flow)
            setEntryPhase("redirecting");
            const query = new URLSearchParams({
                autoPrompt: prompt.trim().slice(0, 2000),
            });
            if (classification?.formatHint) query.set("formatHint", classification.formatHint);
            if (classification?.templateId) query.set("templateId", classification.templateId);
            if (hasPrefill) query.set("prefilled", "1");
            applyPipelineModelParams(query);
            handoffCompleted = true;
            router.push(`/launch/${projectId}?${query.toString()}`);
        } catch (err) {
            if (!handoffCompleted) {
                await cleanupPrematureProject(createdProjectId);
            }
            const details = toVibeErrorDetails(err, phaseRef.current, t("vibecore.error", "An error occurred. Please try again."));
            setError(details.message || t("vibecore.error", "An error occurred. Please try again."));
            setErrorDetails(details);
            setEntryPhase("idle");
        }
    }

    function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
        if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            void handleSubmit();
        }
    }

    // Auto-mode stops queueing at the user's limit of runs in flight (superadmin setting) and opens
    // again as soon as one finishes; Review mode does not queue, so it stays available.
    const autoModeAtLimit = autoMode
        && backgroundRunLimits !== null
        && backgroundRunLimits.active >= backgroundRunLimits.maxPerUser;
    const glowColor = MODE_GLOW[mode];
    const isLoading = phase !== "idle";
    const promptOverflow = prompt.length > MAX_PROMPT_CHARS;
    const showPromptCounter = prompt.length >= PROMPT_COUNTER_THRESHOLD;
    const phaseKey = PHASE_LABEL_KEYS[phase];
    const phaseLabel = phaseKey ? t(phaseKey, phase) : "";

    // Voice dictation — browser Speech-to-Text, language follows i18n selection
    const {
        listening: voiceListening,
        supported: voiceSupported,
        error: voiceError,
        toggle: toggleVoice,
    } = useSpeechDictation(prompt, setPrompt, {
        notSupported: t("workspace.ui.voiceOnlyChrome"),
        micError:     t("workspace.ui.voiceMicError"),
        unavailable:  (code) => t("workspace.ui.voiceUnavailable", { error: code }),
    });

    return (
        <section
            className={`relative flex flex-col items-center justify-center w-full h-full${staticBackground ? " pb-[12vh]" : ""}`}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
        >
            {/* Background blobs (the new interface keeps a still background: lighter page) */}
            {staticBackground ? null : <VibeCoreBackground />}

            {/* Blur overlay — absolute inside sticky section */}
            <ScrollBlurOverlay />

            {/* Main entry card */}
            <div className="vc-entry-animate relative z-10 w-full max-w-2xl px-4">
                {heroSlot ? heroSlot(phase !== "idle") : null}
                {/* Heading */}
                <h1
                    className="text-center font-bold text-foreground mb-2 tracking-tight"
                    style={{
                        fontSize: "clamp(1.5rem, 3vw, 2.25rem)",
                        lineHeight: 1.2,
                        letterSpacing: "-0.02em",
                    }}
                >
                    {t("vibecore.heading", "Cosa vuoi realizzare oggi?")}
                </h1>
                <p
                    className="text-center mb-6"
                    style={{ fontSize: "0.9rem", color: "rgba(255,255,255,0.45)", fontWeight: 400 }}
                >
                    {t("vibecore.subtitle", "Descrivi la tua idea — l'AI fa il resto")}
                </p>

                {structuredDatasetCount > 0 ? (
                    <div className="mb-4 flex justify-center">
                        <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] text-emerald-300">
                            {t("vibecore.structuredDatasetCount", {
                                count: structuredDatasetCount,
                                defaultValue_one: "{{count}} dataset strutturato",
                                defaultValue_other: "{{count}} dataset strutturati",
                            })}
                        </span>
                    </div>
                ) : null}

                {/* Glass card */}
                <form
                    onSubmit={handleSubmit}
                    className={cn(
                        "rounded-[20px] p-4 transition-all duration-200",
                        isDragOver && "border-dashed",
                    )}
                    style={{
                        border: isDragOver
                            ? `1px dashed ${glowColor}80`
                            : `1px solid rgba(255,255,255,0.08)`,
                        background: "rgba(255,255,255,0.03)",
                        backdropFilter: "blur(24px) saturate(180%)",
                        boxShadow: `0 0 0 1px ${glowColor}40, 0 0 60px ${glowColor}0d, 0 24px 48px rgba(0,0,0,0.5)`,
                        transition: "box-shadow 200ms ease, border-color 400ms ease",
                    }}
                    onFocus={() => {
                        // Elevate glow on focus
                    }}
                >
                    {/* Textarea — extra padding for breathing room */}
                    <textarea
                        ref={textareaRef}
                        value={prompt}
                        onChange={handlePromptChange}
                        onInput={(e) => {
                            // Capture OS-level native dictation events (macOS Dictation,
                            // Windows Voice Typing) that React's onChange may miss.
                            const el = e.target as HTMLTextAreaElement;
                            setPrompt(el.value);
                            el.style.height = "auto";
                            el.style.height = `${el.scrollHeight}px`;
                        }}
                        onKeyDown={handleKeyDown}
                        disabled={isLoading}
                        rows={3}
                        placeholder={t("vibecore.placeholder", "Es. una landing page per un salone di bellezza, tono elegante, palette neutra…")}
                        aria-label={t("vibecore.heading", "Cosa vuoi realizzare oggi?")}
                        className="w-full bg-transparent text-foreground resize-none outline-none text-sm leading-relaxed px-2 pt-2 pb-1"
                        style={{
                            color: "rgba(255,255,255,0.88)",
                            caretColor: glowColor,
                            minHeight: "80px",
                            maxHeight: "260px",
                            overflowY: "auto",
                        }}
                    />

                    {/* Character counter: informational, only near the ceiling. */}
                    {(() => {
                        // The launch button is off below the minimum: say why instead of leaving it grey.
                        const min = autoMode ? MIN_BACKGROUND_PROMPT_CHARS : MIN_PROMPT_CHARS;
                        const count = prompt.trim().length;
                        return count > 0 && count < min && !isLoading ? (
                            <p aria-live="polite" className="m-0 px-2 pt-0.5 text-right text-xs text-muted-foreground">
                                {t("vibecore.tooShortHint", { min, count })}
                            </p>
                        ) : null;
                    })()}
                    {showPromptCounter && (
                        <div
                            aria-live="polite"
                            className="flex items-center justify-end gap-2 px-2 pt-0.5 text-[11px]"
                        >
                            {promptOverflow && (
                                <span className="text-destructive">
                                    {t(
                                        "vibecore.promptTooLong",
                                        "Prompt troppo lungo - accorcialo per continuare",
                                    )}
                                </span>
                            )}
                            <span
                                className={cn(
                                    "tabular-nums",
                                    promptOverflow ? "text-destructive" : "text-muted-foreground",
                                )}
                            >
                                {prompt.length.toLocaleString()} / {MAX_PROMPT_CHARS.toLocaleString()}
                            </span>
                        </div>
                    )}

                    {/* File pills */}
                    {files.length > 0 && (
                        <div className="mt-1 mb-2 space-y-1">
                            <div className="text-[11px]" style={{ color: "rgba(255,255,255,0.45)" }}>
                                {t("vibecore.attachCounter", {
                                    count: files.length,
                                    max: attachmentPolicy.maxAttachmentsPerPrompt,
                                    defaultValue: "Attachments: {{count}}/{{max}}",
                                })}
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                            {files.map((pill) => (
                                <span
                                    key={pill.id}
                                    className="flex items-center gap-1 px-2 py-0.5 rounded-full text-xs"
                                    style={{
                                        background: "rgba(255,255,255,0.08)",
                                        color: "rgba(255,255,255,0.7)",
                                        border: "1px solid rgba(255,255,255,0.12)",
                                    }}
                                >
                                    {pill.file.name.slice(0, 28)}
                                    {pill.file.name.length > 28 ? "…" : ""}
                                    <span style={{ color: "rgba(255,255,255,0.4)", fontSize: "0.7em" }}>
                                        {(pill.file.size / 1024).toFixed(0)} KB
                                    </span>
                                    <button
                                        type="button"
                                        aria-label={t("vibecore.removeFileAria", {
                                            name: pill.file.name,
                                            defaultValue: "Remove {{name}}",
                                        })}
                                        onClick={() => removeFile(pill.id)}
                                        className="ml-0.5 hover:text-white"
                                        style={{ color: "rgba(255,255,255,0.5)" }}
                                    >
                                        <X className="h-3 w-3" />
                                    </button>
                                </span>
                            ))}
                            </div>
                        </div>
                    )}

                    {/* Divider */}
                    <div className="border-t mt-2 mb-3" style={{ borderColor: "rgba(255,255,255,0.07)" }} />

                    {/* Bottom row: attach · mic · status · send. The new interface keeps it on one
                        line: every control 36 px high, no wrapping, formats in the tooltip. */}
                    <div className="flex items-center justify-between gap-2">
                        {/* Attach — dashed drop zone with dual click / drag functionality */}
                        <label
                            className={cn(
                                "flex items-center gap-1.5 cursor-pointer text-xs px-2.5 py-1.5 rounded-lg",
                                "transition-all duration-150 border border-dashed select-none",
                                compactRow && "mb-0 h-9 shrink-0 whitespace-nowrap py-0",
                                (isLoading || files.length >= attachmentPolicy.maxAttachmentsPerPrompt) &&
                                    "opacity-40 pointer-events-none",
                            )}
                            style={{
                                color: isDragOver ? `${glowColor}dd` : "rgba(255,255,255,0.38)",
                                borderColor: isDragOver ? `${glowColor}70` : "rgba(255,255,255,0.15)",
                                background: isDragOver ? `${glowColor}14` : "transparent",
                            }}
                            title={`${t(
                                "vibecore.attachHint",
                                "Drag files or click to attach documents and images",
                            )}${compactRow ? " (PDF · DOCX · XLS · PPT · IMG · TXT)" : ""}`}
                        >
                            {isDragOver ? (
                                <Upload className="h-3.5 w-3.5" />
                            ) : (
                                <Paperclip className="h-3.5 w-3.5" />
                            )}
                            <span>
                                {isDragOver
                                    ? t("vibecore.dropHere", "Drop here")
                                    : t("vibecore.attach", "Attach")}
                            </span>
                            <span
                                className={compactRow ? "hidden" : "hidden md:inline"}
                                style={{
                                    fontSize: "0.68rem",
                                    color: isDragOver ? `${glowColor}90` : "rgba(255,255,255,0.18)",
                                }}
                            >
                                PDF · DOCX · XLS · PPT · IMG · TXT
                            </span>
                            <input
                                type="file"
                                multiple
                                accept=".pdf,.docx,.doc,.rtf,.odt,.txt,.md,.html,.csv,.xlsx,.xls,.pptx,.ppt,image/*"
                                className="sr-only"
                                onChange={handleFileInput}
                                disabled={isLoading || files.length >= attachmentPolicy.maxAttachmentsPerPrompt}
                            />
                        </label>

                        {/* Mic button — always visible; unsupported browsers show the hook error on click. */}
                        <button
                            type="button"
                            onClick={toggleVoice}
                            disabled={isLoading}
                            aria-disabled={isLoading}
                            aria-label={voiceListening
                                ? t("workspace.ui.voiceListeningLabel")
                                : t("workspace.ui.voiceStartLabel")}
                            title={voiceListening
                                ? t("workspace.ui.voiceListeningTitle")
                                : voiceSupported
                                    ? t("workspace.ui.voiceStartTitle")
                                    : t("workspace.ui.voiceOnlyChrome")}
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-all duration-150"
                            style={{
                                padding: 0,
                                border: `1px solid ${voiceListening ? "rgba(248,113,113,0.65)" : "rgba(255,255,255,0.22)"}`,
                                background: voiceListening ? "rgba(248,113,113,0.16)" : "rgba(255,255,255,0.06)",
                                color: voiceListening ? "#f87171" : voiceSupported ? "rgba(255,255,255,0.80)" : "rgba(255,255,255,0.55)",
                                opacity: isLoading ? 0.4 : 1,
                            }}
                        >
                            {voiceListening
                                ? <Square className="h-4 w-4" />
                                : <Mic className="h-4 w-4" />}
                        </button>

                        {composerGenerator ? (
                            <button
                                type="button"
                                onClick={() => openComposer()}
                                disabled={isLoading}
                                aria-label={t("composer.open")}
                                title={t("composer.open")}
                                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-all duration-150"
                                style={{
                                    padding: 0,
                                    border: "1px solid rgba(255,255,255,0.22)",
                                    background: "rgba(255,255,255,0.06)",
                                    color: "rgba(255,255,255,0.80)",
                                    opacity: isLoading ? 0.4 : 1,
                                }}
                            >
                                <Dices className="h-4 w-4" />
                            </button>
                        ) : null}

                        {modelSlot ? modelSlot({
                            override: pipelineOverride,
                            setOverride: updatePipelineOverride,
                            openPicker: () => setModelOverrideOpen(true),
                            providers: providersCatalog,
                            activeProvider: catalogActiveProvider,
                            disabled: isLoading,
                        }) : null}

                        {/* Phase status */}
                        <span
                            aria-live="polite"
                            className="flex-1 text-center text-xs truncate"
                            style={{ color: "rgba(255,255,255,0.35)" }}
                        >
                            {phaseLabel}
                        </span>

                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            role="switch"
                            aria-checked={autoMode}
                            disabled={isLoading}
                            onClick={toggleAutoMode}
                            title={autoMode ? t("vibecore.autoMode.onTitle") : t("vibecore.autoMode.reviewTitle")}
                            className={cn(
                                "h-9 shrink-0 gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-xs",
                                autoMode
                                    ? "border-primary/60 bg-primary/15 text-primary hover:bg-primary/20"
                                    : "border-border text-muted-foreground hover:text-foreground",
                            )}
                        >
                            {autoMode ? <Zap className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                            {autoMode ? t("vibecore.autoMode.label") : t("vibecore.autoMode.reviewLabel")}
                        </Button>

                        <button
                            type="button"
                            disabled={isLoading}
                            onClick={() => setModelOverrideOpen((open) => !open)}
                            aria-label={t("vibecore.modelOverrideLabel", "Modello")}
                            title={pipelineOverride
                                ? t("vibecore.modelOverrideActiveTitle", {
                                    provider: pipelineOverride.provider,
                                    model: pipelineOverride.model,
                                    defaultValue: "Pipeline forzata su {{provider}} · {{model}}",
                                })
                                : t("vibecore.modelOverrideTitle", "Scegli il modello per tutta la generazione")}
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-all duration-150"
                            style={{
                                padding: 0,
                                border: `1px solid ${modelOverrideOpen || pipelineOverride ? `${glowColor}80` : "rgba(255,255,255,0.22)"}`,
                                background: modelOverrideOpen || pipelineOverride ? `${glowColor}20` : "rgba(255,255,255,0.06)",
                                color: modelOverrideOpen || pipelineOverride ? glowColor : "rgba(255,255,255,0.80)",
                                opacity: isLoading ? 0.4 : 1,
                            }}
                        >
                            <Settings className="h-4 w-4" />
                        </button>

                        {/* Submit */}
                        <button
                            type="submit"
                            disabled={isLoading
                                || autoModeAtLimit
                                || prompt.trim().length < (autoMode ? MIN_BACKGROUND_PROMPT_CHARS : MIN_PROMPT_CHARS)
                                || promptOverflow
                                || (autoMode && prompt.length > BACKGROUND_RUN_PROMPT_MAX_CHARS)}
                            className={cn(
                                "flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold text-white transition-all duration-150 disabled:opacity-40 disabled:cursor-not-allowed",
                                compactRow && "h-9 shrink-0 whitespace-nowrap py-0",
                            )}
                            style={{
                                background: isLoading
                                    ? "rgba(255,255,255,0.08)"
                                    : `linear-gradient(135deg, ${glowColor}cc 0%, ${glowColor} 100%)`,
                                boxShadow: isLoading ? "none" : `0 0 20px ${glowColor}40`,
                            }}
                            aria-label={t("vibecore.cta", "Crea con AI")}
                        >
                            {isLoading ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                                <>
                                    {t("vibecore.cta", "Crea con AI")}
                                    <ArrowRight className="h-3.5 w-3.5" />
                                </>
                            )}
                        </button>
                    </div>

                    {modelOverrideOpen && (
                        <div
                            className="mt-3 rounded-xl border border-border bg-card/95 p-3 shadow-2xl backdrop-blur"
                            onKeyDown={(event) => {
                                if (event.key === "Enter") event.preventDefault();
                            }}
                        >
                            <div className="mb-2 flex items-center justify-between gap-3">
                                <div className="min-w-0">
                                    <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                                        {t("vibecore.modelOverrideLabel", "Modello")}
                                    </p>
                                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                                        {pipelineOverride
                                            ? `${pipelineOverride.provider} · ${pipelineOverride.model}`
                                            : t("vibecore.modelOverrideDefault", "Usa i modelli configurati dal sistema")}
                                    </p>
                                </div>
                                {pipelineOverride ? (
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => updatePipelineOverride(null)}
                                        className="shrink-0"
                                    >
                                        {t("vibecore.modelOverrideReset", "Default")}
                                    </Button>
                                ) : null}
                                {/* New interface: the ⚙ toggle is gone, the panel closes itself. */}
                                {modelSlot ? (
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        onClick={() => setModelOverrideOpen(false)}
                                        aria-label={t("dashboardV2.model.closePicker")}
                                        title={t("dashboardV2.model.closePicker")}
                                        className="h-8 w-8 shrink-0 bg-transparent"
                                    >
                                        <X className="h-4 w-4" />
                                    </Button>
                                ) : null}
                            </div>
                            <ProviderModelPicker
                                providers={providersCatalog}
                                // No choice = Automatico: show the model the server will lock, not the
                                // picker's first entry (which named a different model).
                                valueProvider={(pipelineOverride ?? platformDefaultModel(providersCatalog, catalogActiveProvider))?.provider}
                                valueModel={(pipelineOverride ?? platformDefaultModel(providersCatalog, catalogActiveProvider))?.model}
                                onChange={({ provider, model }) => {
                                    updatePipelineOverride({ provider, model });
                                    if (modelSlot) setModelOverrideOpen(false);
                                }}
                                preferredCapability="chat"
                                disabled={providersCatalog.length === 0 || isLoading}
                                placeholder={t("vibecore.modelOverridePlaceholder", "Seleziona provider e modello")}
                                searchPlaceholder={t("vibecore.modelOverrideSearch", "Cerca provider o modello")}
                            />
                        </div>
                    )}
                </form>

                {/* The prompt's links as read, while the brief is written (STYLE_FROM_URL.md §8). */}
                {isLoading && linkStatuses.length > 0 && (
                    <WebReferenceStatusList
                        references={linkStatuses}
                        className="mx-auto mt-3"
                        access={token && linkProjectId ? { token, projectId: linkProjectId } : undefined}
                    />
                )}

                {/* Loading hints — 3 pulsing dots + cycling keyword phrase */}
                {isLoading && (() => {
                    const rawHints = t(`vibecore.phase.hints.${phase}`, { returnObjects: true });
                    const arr: string[] = Array.isArray(rawHints) ? rawHints as string[] : [];
                    const hint = arr.length > 0 ? arr[hintIndex % arr.length] : "";
                    return (
                        <div className="mt-3 flex flex-col items-center gap-1.5">
                            {/* Staggered pulsing dots */}
                            <div className="flex items-center gap-1">
                                {[0, 1, 2].map((i) => (
                                    <span
                                        key={i}
                                        className="inline-block w-1.5 h-1.5 rounded-full animate-pulse"
                                        style={{
                                            background: glowColor,
                                            animationDelay: `${i * 0.22}s`,
                                            animationDuration: "1.2s",
                                        }}
                                    />
                                ))}
                            </div>
                            {/* Cycling hint text */}
                            {hint && (
                                <p
                                    aria-live="polite"
                                    className="text-center"
                                    style={{
                                        fontSize: "0.72rem",
                                        color: `${glowColor}cc`,
                                        letterSpacing: "0.025em",
                                        opacity: hintVisible ? 1 : 0,
                                        transform: hintVisible ? "translateY(0)" : "translateY(5px)",
                                        transition: "opacity 280ms ease, transform 280ms ease",
                                    }}
                                >
                                    {hint}
                                </p>
                            )}
                        </div>
                    );
                })()}

                {belowComposerSlot}

                {composerGenerator ? (
                    <GeneratorComposerDialog
                        open={composerOpen}
                        onOpenChange={closeComposer}
                        config={composerGenerator}
                        lang={i18n.language?.startsWith("it") ? "it" : "en"}
                        onPropose={proposeForComposer}
                        onSubmit={startComposerRun}
                    />
                ) : null}

                {autoModeAtLimit && (
                    <p role="status" className="mt-3 text-center text-xs font-medium text-muted-foreground">
                        {t("vibecore.autoMode.atLimit", { count: backgroundRunLimits!.active, max: backgroundRunLimits!.maxPerUser })}
                    </p>
                )}

                {autoMode && !autoModeAtLimit && !backgroundStarted && !error && (
                    <p className="mt-3 text-center text-xs text-muted-foreground">
                        {t("vibecore.autoMode.hint")}
                    </p>
                )}

                {backgroundStarted && (
                    <div
                        role="status"
                        className="mt-3 flex items-start gap-2 rounded-lg border border-solid border-primary/40 bg-primary/10 p-3 text-sm text-foreground"
                    >
                        <span className="flex-1 text-center">{t("vibecore.autoMode.started", { prompt: backgroundStarted })}</span>
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => setBackgroundStarted(null)}
                            aria-label={t("vibecore.autoMode.dismiss")}
                            title={t("vibecore.autoMode.dismiss")}
                            className="-m-1 h-7 w-7 shrink-0 bg-transparent text-muted-foreground hover:text-foreground"
                        >
                            <X className="h-4 w-4" />
                        </Button>
                    </div>
                )}

                {/* Error */}
                {error && (
                    <div
                        role="alert"
                        className="mt-3 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
                    >
                        <p className="text-center font-medium">{error}</p>
                        {errorDetails ? (
                            <details className="mt-2 rounded-md border border-border bg-card/90 p-2 text-left text-xs text-muted-foreground">
                                <summary className="cursor-pointer select-none font-medium text-foreground">
                                    {t("vibecore.errorDetailsTitle", "Dettagli errore")}
                                </summary>
                                <div className="mt-2 space-y-2">
                                    <div className="grid gap-1 sm:grid-cols-2">
                                        <span>
                                            {t("vibecore.errorPhase", "Fase")}: {errorDetails.phase}
                                        </span>
                                        {errorDetails.status !== undefined ? (
                                            <span>HTTP: {errorDetails.status}</span>
                                        ) : null}
                                        {errorDetails.code ? (
                                            <span className="sm:col-span-2">
                                                {t("vibecore.errorCode", "Codice")}: {errorDetails.code}
                                            </span>
                                        ) : null}
                                    </div>
                                    {errorDetails.files?.length ? (
                                        <p className="break-words">
                                            {t("vibecore.errorFiles", "File")}: {errorDetails.files.join(", ")}
                                        </p>
                                    ) : null}
                                    <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md border border-border bg-background p-2 text-[11px] text-muted-foreground">
                                        {formatErrorDetails(errorDetails)}
                                    </pre>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        className="gap-2"
                                        onClick={() => {
                                            void navigator.clipboard?.writeText(formatErrorDetails(errorDetails));
                                        }}
                                    >
                                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                        {t("vibecore.copyError", "Copia errore")}
                                    </Button>
                                </div>
                            </details>
                        ) : null}
                    </div>
                )}

                {!error && serverWarnings.length > 0 && (
                    <div className="mt-3 space-y-1 text-center text-xs" style={{ color: "#fbbf24" }}>
                        {serverWarnings.map((warning) => (
                            <p key={warning}>{warning}</p>
                        ))}
                    </div>
                )}

                {/* Voice status / error */}
                {(voiceListening || voiceError) && (
                    <div className="mt-2 flex items-center justify-center gap-2 text-xs" style={{ color: "rgba(255,255,255,0.45)" }}>
                        {voiceListening && (
                            <span className="flex items-center gap-1">
                                <span
                                    className="inline-block w-1.5 h-1.5 rounded-full animate-pulse"
                                    style={{ background: "#f87171" }}
                                />
                                {t("workspace.ui.voiceListening")}
                            </span>
                        )}
                        {voiceError && (
                            <span style={{ color: "#f87171" }}>{voiceError}</span>
                        )}
                    </div>
                )}
            </div>

            {/* Scroll invite */}
            <div
                className="absolute bottom-6 left-0 right-0 flex flex-col items-center gap-1 z-10 pointer-events-none"
                style={{ color: "rgba(255,255,255,0.25)", fontSize: "0.75rem" }}
            >
                <span>{t("vibecore.scrollHint", "scorri per i tuoi progetti")}</span>
                <ChevronDown className="h-4 w-4 animate-bounce" style={{ animationDuration: "2s" }} />
            </div>

            {/* The prefill broke and left work behind. Resuming carries the whole recovered context
                into project mode; cancelling deletes the project, so a failure never survives as a
                dashboard entry that is not a thing the user has. */}
            {recoveryStatus && recoveryProjectId && (
                <ZeroEffortRecoveryModal
                    status={recoveryStatus}
                    providers={providersCatalog}
                    busy={recoveryBusy}
                    onRetry={({ provider, model }) => {
                        setRecoveryBusy(true);
                        // The server already assembled the brief, the attachments and the
                        // interrupted reasoning into `resumePrompt`; the workspace sends it as an
                        // ordinary turn, which is what makes this a navigation and not a pipeline.
                        const handoff = buildResumeHandoff(recoveryStatus, { provider, model });
                        try {
                            if (handoff.resumePrompt) {
                                sessionStorage.setItem(RESUME_STORAGE_KEY(recoveryProjectId), handoff.resumePrompt);
                            }
                        } catch {
                            // sessionStorage unavailable — the workspace falls back to a plain retry,
                            // which restarts the thinking instead of continuing it. Degraded, not broken.
                        }
                        router.push(`/workspace/${recoveryProjectId}?${handoff.query}`);
                    }}
                    onDiscard={async () => {
                        setRecoveryBusy(true);
                        const projectToDelete = recoveryProjectId;
                        try {
                            if (token) await discardPendingProject(token, projectToDelete);
                        } catch {
                            // Reported below either way: leaving the modal open on a failed delete
                            // would trap the user in a dialog with no working exit.
                        }
                        setRecoveryBusy(false);
                        setRecoveryStatus(null);
                        setRecoveryProjectId(null);
                    }}
                />
            )}
        </section>
    );
}
