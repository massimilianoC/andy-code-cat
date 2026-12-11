/**
 * THE parser of an OpenAI-compatible chat completion SSE stream (C0 provider gateway).
 *
 * Ported from the parser GenerateArtifact's streaming dispatch has used in production, so every
 * streaming call reads the stream the same way:
 *   - lines are split on "\n" and trimmed; only `data:` lines count; empty data and `[DONE]` are skipped;
 *   - a malformed chunk is ignored;
 *   - reasoning arrives as `reasoning_content`, `reasoning` or `thinking` (first present wins);
 *   - the last `finish_reason` seen is kept;
 *   - `usage` may come on any chunk, including a final chunk with `choices: []`; its `cost`
 *     (OpenRouter, USD) may be a number or a string;
 *   - the provider's id of the call (`id`) is the first one seen.
 * Two additions over that parser: whatever is left in the buffer when the stream ends is parsed too
 * (a last line without a trailing newline is no longer lost), and `reasoning_tokens` is read.
 */

import type { LlmTokenUsage } from "../cost/resolveLlmCallCost";

export interface ChatCompletionStreamHandlers {
    thinking?(chunk: string): void;
    answer?(chunk: string): void;
}

export interface ChatCompletionStreamState {
    content: string;
    thinking: string;
    finishReason?: string;
    /** The last `usage` reported, as tokens. */
    usage?: LlmTokenUsage;
    /** The last `usage` object exactly as the provider sent it. */
    providerUsage?: Record<string, unknown>;
    /** `usage.cost`, USD, when the provider reported it. */
    costUsd?: number;
    reasoningTokens?: number;
    providerRequestId?: string;
}

type StreamChunk = {
    id?: unknown;
    choices?: Array<{
        delta?: { content?: unknown; reasoning_content?: unknown; reasoning?: unknown; thinking?: unknown };
        finish_reason?: unknown;
    }>;
    usage?: Record<string, unknown> | null;
};

function tokenCount(value: unknown): number {
    const n = Number(value ?? 0);
    return Number.isFinite(n) ? n : 0;
}

/** Incremental parser: feed decoded text with `push`, then call `end` once. */
export class ChatCompletionStreamParser {
    private buffer = "";
    private readonly state: ChatCompletionStreamState = { content: "", thinking: "" };

    constructor(private readonly handlers: ChatCompletionStreamHandlers = {}) { }

    push(text: string): void {
        this.buffer += text;
        const lines = this.buffer.split("\n");
        this.buffer = lines.pop() ?? "";
        for (const line of lines) this.readLine(line);
    }

    /** Parses what is left in the buffer and returns everything read. */
    end(): ChatCompletionStreamState {
        if (this.buffer) {
            const rest = this.buffer;
            this.buffer = "";
            this.readLine(rest);
        }
        return this.snapshot();
    }

    snapshot(): ChatCompletionStreamState {
        return { ...this.state };
    }

    private readLine(line: string): void {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) return;
        const data = trimmed.slice(5).trim();
        if (!data || data === "[DONE]") return;

        let json: StreamChunk;
        try {
            json = JSON.parse(data) as StreamChunk;
        } catch {
            return; // malformed chunk
        }
        if (!json || typeof json !== "object") return;

        if (this.state.providerRequestId === undefined && typeof json.id === "string" && json.id) {
            this.state.providerRequestId = json.id;
        }

        const choice = Array.isArray(json.choices) ? json.choices[0] : undefined;
        const delta = choice?.delta;
        const thinking = delta?.reasoning_content ?? delta?.reasoning ?? delta?.thinking;
        const content = delta?.content;
        if (thinking) {
            this.state.thinking += String(thinking);
            this.handlers.thinking?.(String(thinking));
        }
        if (content) {
            this.state.content += String(content);
            this.handlers.answer?.(String(content));
        }
        if (choice?.finish_reason) this.state.finishReason = String(choice.finish_reason);

        const usage = json.usage;
        if (usage && typeof usage === "object") {
            const promptTokens = tokenCount(usage.prompt_tokens);
            const completionTokens = tokenCount(usage.completion_tokens);
            this.state.usage = {
                promptTokens,
                completionTokens,
                totalTokens: usage.total_tokens !== undefined && usage.total_tokens !== null
                    ? tokenCount(usage.total_tokens)
                    : promptTokens + completionTokens,
            };
            this.state.providerUsage = usage;
            const cost = usage.cost;
            if (typeof cost === "number" && Number.isFinite(cost)) this.state.costUsd = cost;
            else if (typeof cost === "string") {
                const parsed = parseFloat(cost);
                if (!Number.isNaN(parsed)) this.state.costUsd = parsed;
            }
            const details = usage.completion_tokens_details as { reasoning_tokens?: unknown } | undefined;
            if (typeof details?.reasoning_tokens === "number") this.state.reasoningTokens = details.reasoning_tokens;
        }
    }
}

export type ChatCompletionStreamEnd =
    | { ended: "done" }
    /** `isStopped()` turned true, or the read was aborted. */
    | { ended: "stopped" }
    | { ended: "error"; error: unknown };

export function isAbortError(error: unknown): boolean {
    return error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError");
}

/**
 * Reads the whole stream through the parser. Never throws: a read error ends the read and is
 * returned, with everything parsed before it.
 */
export async function readChatCompletionStream(
    body: ReadableStream<Uint8Array>,
    /**
     * Checked before each read. May answer with a promise (a prepaid hold being extended, C2):
     * the read waits for it. A plain boolean is not awaited.
     */
    options: { handlers?: ChatCompletionStreamHandlers; isStopped?: () => boolean | Promise<boolean> } = {},
): Promise<ChatCompletionStreamState & ChatCompletionStreamEnd> {
    const parser = new ChatCompletionStreamParser(options.handlers);
    const isStopped = options.isStopped ?? (() => false);
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let end: ChatCompletionStreamEnd = { ended: "done" };
    try {
        while (true) {
            const stop = isStopped();
            if (stop === true || (stop !== false && await stop)) {
                end = { ended: "stopped" };
                reader.cancel().catch(() => { });
                break;
            }
            const { done, value } = await reader.read();
            if (done) {
                parser.push(decoder.decode());
                break;
            }
            parser.push(decoder.decode(value, { stream: true }));
        }
    } catch (error) {
        end = isAbortError(error) ? { ended: "stopped" } : { ended: "error", error };
    }
    return { ...parser.end(), ...end };
}
