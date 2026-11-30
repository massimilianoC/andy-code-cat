import { z } from "zod";
import type { ArtifactMediaManifest } from "./mediaManifest";
import type { MediaResolutionMetadata } from "./mediaResolution";
import type { ServiceManifestV1 } from "./serviceManifest";
import type { MessageDto } from "./conversation";
import type { PreviewSnapshotDto } from "./preview";

const optionalTrimmedString = (max: number) =>
    z.preprocess(
        (value) => {
            if (typeof value === "string") {
                return value.trim().slice(0, max);
            }
            return value == null ? undefined : value;
        },
        z.string().max(max).optional(),
    );

const requiredTrimmedString = (max: number) =>
    z.preprocess(
        (value) => (typeof value === "string" ? value.trim().slice(0, max) : value),
        z.string().min(1).max(max),
    );

const sanitizedStringArray = (maxItems: number, maxItemLength: number) =>
    z.preprocess(
        (value) =>
            Array.isArray(value)
                ? value
                    .filter((item): item is string => typeof item === "string")
                    .map((item) => item.trim().slice(0, maxItemLength))
                    .filter(Boolean)
                    .slice(0, maxItems)
                : value,
        z.array(z.string().max(maxItemLength)).max(maxItems),
    );

export const llmHistoryMessageSchema = z.object({
    role: z.enum(["user", "assistant"]),
    content: z.string().max(50000), // backend truncates at LLM_HISTORY_MESSAGE_MAX_CHARS (default 2000)
});

/**
 * The requested provider/model is not an active entry in the catalog.
 *
 * The catalog in Mongo is the source of truth for what may be dispatched, and a model id in a
 * request is a request, not an authority. The client re-reads the catalog and asks the user to
 * choose again; it must not retry with the same id, and it must not silently substitute one.
 */
export const MODEL_NOT_AVAILABLE = "MODEL_NOT_AVAILABLE";

export const llmFocusContextSchema = z.object({
    mode: z.enum(["project", "preview-element", "code-selection"]),
    targetType: z.enum(["html", "css", "js", "component", "section"]),
    userIntent: optionalTrimmedString(500),
    selectedElement: z.object({
        stableNodeId: requiredTrimmedString(120),
        selector: requiredTrimmedString(300),
        tag: requiredTrimmedString(64),
        classes: sanitizedStringArray(30, 100).optional().transform((value) => value ?? []),
        textSnippet: optionalTrimmedString(500),
        /** outerHTML of the element as serialized by the browser DOM — used as anchor hint.
         *  Silently truncated to 8000 chars server-side — never rejected. */
        outerHtml: optionalTrimmedString(8000),
        currentSrc: optionalTrimmedString(1500),
        currentAlt: optionalTrimmedString(300),
        backgroundImageUrl: optionalTrimmedString(1500),
        mediaMode: z.enum(["foreground", "background", "none"]).optional(),
    }).optional(),
    codeSelection: z.object({
        language: z.enum(["html", "css", "js"]),
        startLine: z.number().int().min(1),
        endLine: z.number().int().min(1),
        selectedText: optionalTrimmedString(4000),
    }).optional(),
});

export const llmChatPreviewSchema = z.object({
    message: z.string().min(1).max(20000),
    assetIds: z.array(z.string().min(1).max(120)).max(12).optional(),
    provider: z.string().min(1).max(80).optional(),
    model: z.string().min(1).max(200).optional(),
    capability: z.enum(["chat", "vision", "image_generation", "video_generation", "tools", "embeddings"]).optional(),
    max_tokens: z.number().int().positive().max(64000).optional(),
    pipelineRole: z.enum([
        "coding",
        "coding_fast",
        "dialogue",
        "dialogue_fast",
        "vision",
        "vision_fast",
        "quality_check",
        "image_gen",
        "image_gen_fast",
        "embeddings"
    ]).default("dialogue"),
    temperature: z.number().min(0).max(2).optional(),
    /** Budget for reasoning/thinking tokens. Limits internal CoT for thinking models. */
    thinking_budget: z.number().int().min(0).max(100000).optional(),
    systemPrompt: z.string().max(4000).optional(),
    history: z.array(llmHistoryMessageSchema).max(100).optional(),
    currentArtifacts: z.object({
        html: z.string().max(80000).optional(),
        css: z.string().max(20000).optional(),
        js: z.string().max(20000).optional(),
    }).optional(),
    focusContext: llmFocusContextSchema.optional(),
    conversationId: z.string().min(1).max(120).optional(),
    /** BCP-47 UI language from the client (e.g. "it", "en"). When provided, injects Layer L into the system prompt. */
    uiLanguage: z.string().min(2).max(10).optional(),
    /**
     * I11 (SSOT program) — a client-generated key stable across retries of the SAME logical
     * send (e.g. re-tap after a network timeout). When a "succeeded" PromptExecutionLog already
     * exists for this key, the server replays that stored result instead of dispatching a
     * second provider call. Optional: omitting it means no idempotency protection, matching
     * pre-I11 behavior exactly.
     */
    idempotencyKey: z.string().min(1).max(120).optional(),
    /**
     * I14 of the SSOT program — when present, dispatch is governed by this PipelineRun's frozen
     * modelLock instead of the legacy cascade (see ResolvePromptExecution.execute).
     */
    pipelineRunId: z.string().min(1).max(120).optional(),
    /**
     * Interrupted-run recovery (docs/specs/INTERRUPTED_RUN_RECOVERY.md §3bis) — the id of the
     * failed `PromptExecutionLog` this turn resumes from, when `message` was built by injecting
     * that row's partial answer and reasoning into the original brief. Purely a provenance flag:
     * it changes nothing about how the call is dispatched, journalled or costed — it only answers
     * "why is there a second generation here" when the journal is read back later. Omitted for
     * every ordinary turn.
     */
    resumedFromPromptExecutionId: z.string().min(1).max(120).optional(),
    /**
     * AL-040 — the version this turn is based on, as the client loaded it. With `conversationId`
     * the server persists the turn itself (assistant message + version, BACKGROUND_RUNS.md §3.1)
     * and declares this base on the write; CreatePreviewSnapshot verifies it (AL-041). Omitted,
     * the new version continues from the active one (AL-012).
     */
    artifactBase: z.object({
        parentSnapshotId: z.string().min(1).max(120).optional(),
        baseContentHash: z.string().regex(/^[a-f0-9]{64}$/).optional(),
    }).optional(),
});

export const llmPromptConfigSchema = z.object({
    enabled: z.boolean().default(true),
    responseFormatVersion: z.string().min(1).max(32).default("v1"),
    prePromptTemplate: z.string().min(10).max(50000),
});

export const optimizePromptSchema = z.object({
    rawPrompt: z.string().min(1).max(20000),
    assetIds: z.array(z.string().min(1).max(120)).max(12).optional(),
    conversationId: z.string().min(1).max(120).optional(),
    sessionId: z.string().min(1).max(120).optional(),
    provider: z.string().min(1).max(80).optional(),
    model: z.string().min(1).max(200).optional(),
    /** Override the task key used to resolve platform task settings (e.g. "zero_effort_optimize"). */
    taskKey: z.string().min(1).max(80).optional(),
    /**
     * I13 of the SSOT program — when present, dispatch is governed by this PipelineRun's frozen
     * modelLock instead of the legacy cascade (see OptimizeUserPrompt.prepareExecutionContext).
     * Omitted: 100% unchanged legacy behavior.
     */
    pipelineRunId: z.string().min(1).max(120).optional(),
    /**
     * What kind of text is being optimized — the two cases need opposite amounts of context.
     *
     * "initial"   — an opening project brief. Enrich it with the full project context (moodboard,
     *               style profile, document knowledge): nothing else has established that context yet.
     *
     * "follow-up" — a revision instruction inside a conversation that already produced an artifact.
     *               The chat history and the system prompt re-inject the project context on every
     *               send, so doing it here too makes the optimizer restate the whole brief and
     *               discard what the user actually asked for. Expand the instruction's wording only.
     *
     * Defaults to "initial" so existing callers keep their exact behavior.
     */
    optimizeMode: z.enum(["initial", "follow-up"]).default("initial"),
});

export type LlmChatPreviewInput = z.infer<typeof llmChatPreviewSchema>;
export type LlmPromptConfigInput = z.infer<typeof llmPromptConfigSchema>;
export type OptimizePromptInput = z.infer<typeof optimizePromptSchema>;

export interface LlmStructuredArtifacts {
    html: string;
    css: string;
    js: string;
}

export interface LlmStructuredChat {
    summary: string;
    bullets: string[];
    nextActions: string[];
}

/**
 * Returned by the LLM in focused-edit mode instead of the full artifact.
 * `anchor` is a verbatim substring of the original source that must be replaced.
 * Server applies the patch against `currentArtifacts` to produce the full output.
 *
 * When `selectedElement` is present in the request, the server derives the anchor
 * server-side from `selectedElement.outerHtml` and `anchor` may be omitted.
 */
export interface LlmFocusedPatch {
    targetType: "html" | "css" | "js";
    /** Verbatim substring from the original source to find and replace.
     *  Optional when selectedElement is provided — server will derive it. */
    anchor?: string;
    /** New content that replaces anchor in the source. */
    replacement: string;
}

/**
 * One edit of a chat follow-up (FOCUSED_EDIT_SPEC.md "Chat edit patches"): `search` is copied
 * verbatim from the current version of `file` and must occur there exactly once when the edit is
 * applied; it is replaced by `replace`. Edits apply in order.
 */
export interface LlmChatEdit {
    file: "html" | "css" | "js";
    search: string;
    replace: string;
}

export const LLM_CHAT_EDIT_FILES = ["html", "css", "js"] as const;

/** Why an edit could not be applied. */
export type LlmChatEditFailureReason = "not_found" | "ambiguous" | "invalid";

export interface LlmChatEditFailure {
    /** 0-based position of the edit in the list the model returned. */
    index: number;
    file?: "html" | "css" | "js";
    reason: LlmChatEditFailureReason;
    /** Occurrences of `search` when the edit was reached (0 for not_found, ≥2 for ambiguous). */
    matches?: number;
    /** What was wrong with an invalid entry. */
    detail?: string;
}

/**
 * How a chat follow-up on an existing version was carried out.
 * - `patch`: the model returned edits, applied by the server to the base version;
 * - `rewrite`: the model declared a full rewrite (`rewrite: true`) and returned whole artifacts;
 * - `none`: the model answered in chat only; no version is produced.
 */
export interface LlmChatEditOutcome {
    mode: "patch" | "rewrite" | "none";
    /** Edits returned by the model (first call), 0 outside patch mode. */
    edits: number;
    /**
     * false only when the edits could not be applied (nothing is committed, the previous version
     * stays active). A `none` turn is applied without producing a version.
     */
    applied: boolean;
    /** Rewrite mode only: whether the model declared it (`rewrite: true`) or just sent artifacts. */
    rewriteDeclared?: boolean;
    /** true when one repair call was made for edits that did not apply. */
    repairUsed: boolean;
    /** Edits that could not be applied in the final attempt (present only when applied is false). */
    failures?: LlmChatEditFailure[];
    rewriteReason?: string;
    /** The version the edits were applied to. */
    baseSnapshotId?: string;
}

export interface LlmStructuredResponse {
    chat: LlmStructuredChat;
    artifacts: LlmStructuredArtifacts;
    /**
     * Optional during migration. New full-artifact generations should provide
     * semantic media requests and asset://media/<key> placeholders instead of
     * provider-specific image URLs.
     */
    mediaManifest?: ArtifactMediaManifest;
    /** Optional, declarative BaaS intent. No endpoint, credential, or executable code may appear here. */
    serviceManifest?: ServiceManifestV1;
    /** Why the model's serviceManifest was refused, when it was (the version then has no form). */
    serviceManifestIssues?: string[];
    /** Present only when the LLM operated in focused-edit mode. */
    focusPatch?: LlmFocusedPatch;
    /** Chat edit patches: present when the model changed an existing version by edits. */
    edits?: LlmChatEdit[];
    /** Entries of `edits` the parser could not read (they make the edit list fail). */
    editIssues?: LlmChatEditFailure[];
    /** The model declared that this follow-up needs the whole artifact rewritten. */
    rewrite?: boolean;
    rewriteReason?: string;
}

export interface LlmPromptingTraceMessage {
    role: "system" | "user" | "assistant";
    content: string;
}

/**
 * One entry of the structured system-prompt breakdown — the same shape the
 * backend composer (composeSystemPromptWithLayers) produces and the frontend
 * Prompt tab renders. `span` indexes into `effectiveSystemPrompt`, so content
 * is never duplicated: the breakdown and the raw prompt can never disagree.
 * See docs/specs/PROMPT_LAYER_SSOT_SPEC.md.
 */
export interface LlmPromptingTraceLayer {
    id: string;
    key: string;
    label: string;
    source: string;
    chars: number;
    span: [number, number];
}

export interface LlmPromptingTrace {
    originalUserMessage: string;
    /** MongoDB _id of the llm_prompt_configs document active at the time of the call */
    promptConfigId?: string;
    prePromptTemplate?: string;
    effectiveSystemPrompt: string;
    messagesSentToLlm: LlmPromptingTraceMessage[];
    focusContext?: LlmFocusContext;
    /** Structured system-prompt layer breakdown, in composition order. Absent for legacy traces. */
    layers?: LlmPromptingTraceLayer[];
}

export interface LlmFocusContext {
    mode: "project" | "preview-element" | "code-selection";
    targetType: "html" | "css" | "js" | "component" | "section";
    userIntent?: string;
    selectedElement?: {
        stableNodeId: string;
        selector: string;
        tag: string;
        classes: string[];
        textSnippet?: string;
        /** outerHTML of the element as serialized by the browser DOM — used as anchor hint */
        outerHtml?: string;
        currentSrc?: string;
        currentAlt?: string;
        backgroundImageUrl?: string;
        mediaMode?: "foreground" | "background" | "none";
        originalWidth?: number;
        originalHeight?: number;
        aspectRatio?: number;
    };
    codeSelection?: {
        language: "html" | "css" | "js";
        startLine: number;
        endLine: number;
        selectedText?: string;
    };
}

export interface LlmPromptConfigDto {
    id: string;
    projectId: string;
    enabled: boolean;
    responseFormatVersion: string;
    prePromptTemplate: string;
    createdAt: string;
    updatedAt: string;
}

export interface OptimizePromptResult {
    taskKey: string;
    optimizedPrompt: string;
    provider: string;
    model: string;
    usage?: {
        promptTokens: number;
        completionTokens: number;
        totalTokens: number;
    };
    costEstimate?: {
        currency: "EUR";
        amount: number;
        breakdown: {
            tokenCost: number;
            imageCost: number;
            videoCost: number;
        };
        unitRates: {
            textEurPer1kTokens: number;
            imageEurPerAsset: number;
            videoEurPerAsset: number;
        };
        providerCostUsd?: number;
    };
    durationMs: number;
    skipped?: boolean;
    rawResponse?: string;
    finishReason?: string;
    promptingTrace?: LlmPromptingTrace;
}

export interface PromptUsageSummaryResult {
    totalCost: number;
    totalTokens: number;
    runs: number;
}

export interface LlmChatPreviewResult {
    reply: string;
    rawResponse?: string;
    structuredParseValid?: boolean;
    /**
     * Set when the artifact's JavaScript does not compile.
     *
     * The generation is still returned — discarding a complete artifact over a missing bracket
     * would throw away work the user paid for and could ask the model to fix. But the storage
     * boundaries refuse it (snapshot, export, publish all call
     * assertGeneratedJavaScriptSyntax), so a caller that ignores this will watch the snapshot
     * write fail later with nothing said, which is exactly how this went unnoticed.
     */
    generatedJavaScriptError?: {
        message: string;
        line?: number;
        column?: number;
        /** The offending source line, so the user can paste it back and have it fixed. */
        sourceLine?: string;
    };
    promptingTrace?: LlmPromptingTrace;
    structured?: LlmStructuredResponse;
    mediaResolution?: MediaResolutionMetadata;
    /** true when a focused-mode patch was successfully applied; false/undefined when merge failed or mode was not focused. */
    focusPatchApplied?: boolean;
    /** true when focused-mode was active but the LLM response could not be parsed at all (malformed JSON). */
    focusPatchParseError?: boolean;
    /**
     * Set on every chat follow-up that had a base version (FOCUSED_EDIT_SPEC.md "Chat edit
     * patches"). `applied: false` means the edits could not be applied: nothing is committed and
     * the previous version stays active.
     */
    chatEdit?: LlmChatEditOutcome;
    /**
     * true when the LLM completion could not be parsed into the structured artifact
     * contract on a NON-focused (initial/full) generation. When true, `structured.artifacts`
     * is empty by design: the client MUST NOT create or activate a preview snapshot.
     * Mirrors focusPatchParseError, which covers the focused-edit path.
     */
    generationParseError?: boolean;
    /**
     * I11 (SSOT program) — id of the durable PromptExecutionLog record this response was
     * persisted under. Callers that later create a PreviewSnapshot should store this as a FK
     * reference instead of duplicating the full promptingTrace blob.
     */
    promptExecutionId?: string;
    provider: string;
    model: string;
    finishReason?: string;
    usage?: {
        promptTokens: number;
        completionTokens: number;
        totalTokens: number;
    };
    costEstimate?: {
        currency: "EUR";
        amount: number;
        /** How the amount was derived: "provider" = from provider-reported USD cost; "flat-rate" = token-based flat rate. */
        source?: "provider" | "flat-rate";
        breakdown: {
            tokenCost: number;
            imageCost: number;
            videoCost: number;
        };
        unitRates: {
            textEurPer1kTokens: number;
            imageEurPerAsset: number;
            videoEurPerAsset: number;
        };
        /** Actual cost in USD reported by the provider (e.g. OpenRouter). */
        providerCostUsd?: number;
    };
    durationMs: number;
    simulated: boolean;
    /**
     * The turn as the server persisted it — present when the request named a `conversationId`
     * (BACKGROUND_RUNS.md §3.1). The generation engine writes the assistant message and, when
     * the turn produced a usable artifact, commits and activates the version through the same
     * code as POST /preview-snapshots. The client does not write either any more.
     */
    persisted?: LlmPersistedTurn;
}

export interface LlmPersistedTurn {
    /** Role "error" when the generation could not be parsed (it is a failure, not a reply). */
    assistantMessage: MessageDto;
    /** The version this turn produced, in its preview-runtime form. Absent when none applies. */
    snapshot?: PreviewSnapshotDto;
    /** AL-045 — false when the version matched its base and history did not move. */
    snapshotCreated?: boolean;
    /**
     * The version write was refused (e.g. 409 ARTIFACT_BASE_STALE, 422
     * INVALID_GENERATED_JAVASCRIPT). The generation itself succeeded and the message is saved.
     */
    snapshotError?: {
        status: number;
        code?: string;
        userMessage: string;
        details?: unknown;
    };
}
