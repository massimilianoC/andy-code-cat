import type { LlmPromptingTrace } from "@andy-code-cat/contracts";

export type MessageRole = 'user' | 'assistant' | 'system' | 'error';

export interface TokenUsage {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
}

export interface CostEstimate {
    currency: "EUR";
    /** The ledger row's `totalEur` for this call (CostTransactionService prices both). */
    amount: number;
    /** "provider": priced from a provider charge; "flat-rate": an estimate, no provider cost existed. */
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
    /** Actual cost in USD as reported by the provider (e.g. OpenRouter usage.cost). undefined if provider does not supply it. */
    providerCostUsd?: number;
}

export interface BackgroundTask {
    id: string;
    /** Typed label: 'analysis' | 'synthesis' | 'query' | 'pipeline' | custom */
    type: string;
    status: 'pending' | 'running' | 'completed' | 'failed';
    /** Identifier of the pipeline configuration that executed this task */
    pipelineProfile?: string;
    input?: unknown;
    output?: unknown;
    error?: string;
    startedAt: Date;
    completedAt?: Date;
    tokenUsage?: TokenUsage;
    costEstimate?: CostEstimate;
}

export interface MessageMetadata {
    tokenUsage?: TokenUsage;
    costEstimate?: CostEstimate;
    model?: string;
    executionTimeMs?: number;
    provider?: string;
    finishReason?: string;
    rawResponse?: string;
    structuredParseValid?: boolean;
    /**
     * Strong linkage to the persisted preview snapshot generated from this
     * assistant message, when one exists.
     */
    snapshotId?: string;
    promptingTrace?: LlmPromptingTrace;
    /**
     * WP1 step 4 (SESSION_TRACING_EXECUTION_PLAN.md (retired)) — `generatedArtifacts` used to
     * live here: a second, independently-written copy of the artifact alongside the
     * authoritative one in `preview_snapshots.artifacts`. Measured on a real session, the two
     * copies disagreed by 2,181 characters, and the web client read this one as a live fallback
     * for both what the preview displayed and what was sent as the base of the next generation
     * (apps/web/app/workspace/[projectId]/page.tsx, removed there across three prior commits).
     * Removed last, after every read and the write were already gone, per the rule that a field
     * is deleted only once nothing depends on it — never first.
     */
    mediaResolution?: {
        version: "media-resolution-v1";
        traceIds: string[];
        assetIds: string[];
        mediaKeys: string[];
        degraded: boolean;
        directives?: Array<{
            key: string;
            role?: string;
            semanticQuery?: string;
            status: "resolved" | "fallback_resolved" | "unresolved";
            provider?: string;
            assetId?: string;
            fallbackUsed?: boolean;
        }>;
    };
}

export interface Message {
    id: string;
    role: MessageRole;
    content: string;
    timestamp: Date;
    metadata?: MessageMetadata;
    /** All background elaborations triggered by this message */
    backgroundTasks: BackgroundTask[];
}

export interface Conversation {
    id: string;
    projectId: string;
    userId: string;
    /** Auto-generated from first message content (first 60 chars) */
    title: string;
    messages: Message[];
    /** Running total of tokens across all messages */
    totalTokens: number;
    /** Running total of policy-estimated cost in EUR across all assistant messages */
    totalCost: number;
    createdAt: Date;
    updatedAt: Date;
}
