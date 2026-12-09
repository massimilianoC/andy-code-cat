import { describe, expect, it } from "vitest";
import { ChatCompletionStreamParser, readChatCompletionStream } from "../chatCompletionStream";

const sse = (payload: unknown) => `data: ${JSON.stringify(payload)}\n\n`;

function streamOf(parts: Array<string | Uint8Array>, error?: Error): ReadableStream<Uint8Array> {
    const encoder = new TextEncoder();
    let index = 0;
    return new ReadableStream<Uint8Array>({
        pull(controller) {
            if (index < parts.length) {
                const part = parts[index++];
                controller.enqueue(typeof part === "string" ? encoder.encode(part) : part);
            } else if (error) {
                controller.error(error);
            } else {
                controller.close();
            }
        },
    });
}

describe("ChatCompletionStreamParser", () => {
    it("reassembles lines split anywhere across chunks", () => {
        const text = sse({ id: "gen-1", choices: [{ delta: { content: "Hello" } }] })
            + sse({ choices: [{ delta: { content: " world" }, finish_reason: "stop" }] });
        const answers: string[] = [];
        // Every possible split point of the whole text.
        for (let cut = 1; cut < text.length; cut++) {
            const parser = new ChatCompletionStreamParser({ answer: (c) => answers.push(c) });
            parser.push(text.slice(0, cut));
            parser.push(text.slice(cut));
            const state = parser.end();
            expect(state.content).toBe("Hello world");
            expect(state.finishReason).toBe("stop");
            expect(state.providerRequestId).toBe("gen-1");
        }
        expect(answers.length).toBe(2 * (text.length - 1));
    });

    it("reads reasoning from reasoning_content, reasoning and thinking", () => {
        const thinking: string[] = [];
        const parser = new ChatCompletionStreamParser({ thinking: (c) => thinking.push(c) });
        parser.push(sse({ choices: [{ delta: { reasoning_content: "a" } }] }));
        parser.push(sse({ choices: [{ delta: { reasoning: "b" } }] }));
        parser.push(sse({ choices: [{ delta: { thinking: "c" } }] }));
        // The first key present wins, as in the original parser.
        parser.push(sse({ choices: [{ delta: { reasoning_content: "d", reasoning: "ignored" } }] }));
        parser.push(sse({ choices: [{ delta: { reasoning_content: null, reasoning: "e" } }] }));
        expect(parser.end().thinking).toBe("abcde");
        expect(thinking).toEqual(["a", "b", "c", "d", "e"]);
    });

    it("reads usage from a final chunk with choices: [], with the cost as a string", () => {
        const parser = new ChatCompletionStreamParser();
        parser.push(sse({ choices: [{ delta: { content: "x" } }] }));
        parser.push(sse({ id: "gen-2", choices: [], usage: { prompt_tokens: 12, completion_tokens: 3, total_tokens: 15, cost: "0.00042", completion_tokens_details: { reasoning_tokens: 2 } } }));
        const state = parser.end();
        expect(state.usage).toEqual({ promptTokens: 12, completionTokens: 3, totalTokens: 15 });
        expect(state.costUsd).toBeCloseTo(0.00042, 12);
        expect(state.reasoningTokens).toBe(2);
        expect(state.providerUsage).toMatchObject({ cost: "0.00042" });
        expect(state.providerRequestId).toBe("gen-2");
    });

    it("reads a numeric cost and ignores one that is not a number", () => {
        const numeric = new ChatCompletionStreamParser();
        numeric.push(sse({ choices: [], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2, cost: 0.5 } }));
        expect(numeric.end().costUsd).toBe(0.5);

        const garbage = new ChatCompletionStreamParser();
        garbage.push(sse({ choices: [], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2, cost: "n/a" } }));
        expect(garbage.end().costUsd).toBeUndefined();
    });

    it("totals the tokens when the provider omits total_tokens", () => {
        const parser = new ChatCompletionStreamParser();
        parser.push(sse({ choices: [], usage: { prompt_tokens: 7, completion_tokens: 2 } }));
        expect(parser.end().usage).toEqual({ promptTokens: 7, completionTokens: 2, totalTokens: 9 });
    });

    it("skips [DONE], empty data, comments, other fields and malformed chunks; trims lines", () => {
        const parser = new ChatCompletionStreamParser();
        parser.push(": keep-alive\n\n");
        parser.push("event: message\n");
        parser.push("data:\n\n");
        parser.push("data: {not json\n\n");
        parser.push(`   data: ${JSON.stringify({ choices: [{ delta: { content: "a" } }] })}   \r\n\r\n`);
        parser.push(`data:${JSON.stringify({ choices: [{ delta: { content: "b" } }] })}\n\n`);
        parser.push("data: [DONE]\n\n");
        const state = parser.end();
        expect(state.content).toBe("ab");
        expect(state.usage).toBeUndefined();
    });

    it("parses the trailing buffer when the stream ends without a newline", () => {
        const parser = new ChatCompletionStreamParser();
        parser.push(sse({ choices: [{ delta: { content: "a" } }] }));
        parser.push(`data: ${JSON.stringify({ choices: [{ delta: { content: "b" } }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } })}`);
        const state = parser.end();
        expect(state.content).toBe("ab");
        expect(state.usage?.totalTokens).toBe(2);
    });

    it("keeps the last finish_reason and the first id", () => {
        const parser = new ChatCompletionStreamParser();
        parser.push(sse({ id: "first", choices: [{ delta: {}, finish_reason: "length" }] }));
        parser.push(sse({ id: "second", choices: [{ delta: {}, finish_reason: "stop" }] }));
        parser.push(sse({ choices: [{ delta: {}, finish_reason: null }] }));
        const state = parser.end();
        expect(state.finishReason).toBe("stop");
        expect(state.providerRequestId).toBe("first");
    });
});

describe("readChatCompletionStream", () => {
    it("decodes multi-byte characters split across byte chunks and parses the tail", async () => {
        const bytes = new TextEncoder().encode(sse({ choices: [{ delta: { content: "città è €" } }] }).trimEnd());
        const parts = Array.from(bytes, (byte) => new Uint8Array([byte]));
        const read = await readChatCompletionStream(streamOf(parts));
        expect(read.ended).toBe("done");
        expect(read.content).toBe("città è €");
    });

    it("stops when isStopped turns true, keeping what was read", async () => {
        let answers = 0;
        const read = await readChatCompletionStream(
            streamOf([sse({ choices: [{ delta: { content: "a" } }] }), sse({ choices: [{ delta: { content: "b" } }] })]),
            { handlers: { answer: () => { answers += 1; } }, isStopped: () => answers >= 1 },
        );
        expect(read.ended).toBe("stopped");
        expect(read.content).toBe("a");
    });

    it("returns a read error instead of throwing, with what came before", async () => {
        const read = await readChatCompletionStream(streamOf([sse({ choices: [{ delta: { content: "a" } }] })], new Error("socket hang up")));
        expect(read.ended).toBe("error");
        expect(read.content).toBe("a");
        if (read.ended === "error") expect((read.error as Error).message).toBe("socket hang up");
    });

    it("treats an abort during the read as stopped", async () => {
        const abort = new Error("aborted");
        abort.name = "AbortError";
        const read = await readChatCompletionStream(streamOf([sse({ choices: [{ delta: { content: "a" } }] })], abort));
        expect(read.ended).toBe("stopped");
    });
});
