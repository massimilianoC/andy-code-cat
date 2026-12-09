import { describe, expect, it, vi } from "vitest";
import type { BackgroundRunDto } from "@andy-code-cat/contracts";
import { ApiError } from "../../api/call";
import { BackgroundTurnError, BackgroundTurnResultGone, runWorkspaceTurn, type BackgroundTurnApi } from "../backgroundTurn";

const input = { request: { message: "x", conversationId: "c-1" }, userMessageId: "m-1" };

function run(status: BackgroundRunDto["status"], extra: Partial<BackgroundRunDto> = {}): BackgroundRunDto {
    return { id: "r-1", kind: "turn", projectId: "p-1", status, prompt: "x", estimate: {} as never, createdAt: "", updatedAt: "", costEur: 0, cancelRequested: false, transitions: [], ...extra };
}

function api(sequence: BackgroundRunDto[], over: Partial<BackgroundTurnApi> = {}): BackgroundTurnApi {
    let i = 0;
    return {
        start: vi.fn(async () => ({ run: run("queued") })),
        get: vi.fn(async () => ({ run: sequence[Math.min(i++, sequence.length - 1)]! })),
        result: vi.fn(async () => ({ result: { reply: "ok" } as never })),
        cancel: vi.fn(async () => ({})),
        ...over,
    };
}

describe("workspace turn in the background", () => {
    it("follows the run, shows its preview text, and returns the kept result", async () => {
        const updates: string[] = [];
        const a = api([run("generating", { progress: { generatedChars: 10, previewText: "<h1>Ci", updatedAt: "" } }), run("snapshotting"), run("done")]);
        const result = await runWorkspaceTurn(a, input, new AbortController().signal, (r) => updates.push(`${r.status}:${r.progress?.previewText ?? ""}`), 1);
        expect(result).toEqual({ reply: "ok" });
        expect(updates).toEqual(["queued:", "generating:<h1>Ci", "snapshotting:", "done:"]);
    });

    it("turns a failed run into the server's error, marked as already recorded", async () => {
        const a = api([run("failed", { error: { code: "BACKGROUND_RUN_GENERATION_TIMEOUT", message: "Too slow" } })]);
        const error = await runWorkspaceTurn(a, input, new AbortController().signal, () => undefined, 1).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(BackgroundTurnError);
        expect(error).toMatchObject({ code: "BACKGROUND_RUN_GENERATION_TIMEOUT", recordedByServer: true });
    });

    it("applies the kept answer of a turn whose version was refused, refusal included", async () => {
        const kept = {
            reply: "Ecco il sito",
            persisted: { assistantMessage: { id: "m-a" }, snapshotError: { status: 422, code: "INVALID_GENERATED_JAVASCRIPT", userMessage: "Il JavaScript generato non è valido." } },
        };
        const refused = run("failed", { error: { code: "INVALID_GENERATED_JAVASCRIPT", message: "Il JavaScript generato non è valido.", details: { versionRefused: true } } });
        const a = api([refused], { result: vi.fn(async () => ({ result: kept as never })) });
        const result = await runWorkspaceTurn(a, input, new AbortController().signal, () => undefined, 1);
        expect(result).toEqual(kept);
        expect(a.result).toHaveBeenCalledWith("r-1");
    });

    it("says the refusal itself when the refused turn's answer is no longer kept", async () => {
        const refused = run("failed", { error: { code: "INVALID_GENERATED_JAVASCRIPT", message: "Il JavaScript generato non è valido.", details: { versionRefused: true } } });
        const a = api([refused], { result: vi.fn(async () => { throw new ApiError(404, { code: "BACKGROUND_RUN_RESULT_NOT_FOUND" }); }) });
        const error = await runWorkspaceTurn(a, input, new AbortController().signal, () => undefined, 1).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(BackgroundTurnError);
        expect(error).toMatchObject({ code: "INVALID_GENERATED_JAVASCRIPT", userMessage: "Il JavaScript generato non è valido." });
    });

    it("never reads a result for any other failure", async () => {
        const a = api([run("failed", { error: { code: "BACKGROUND_RUN_COST_CEILING", message: "Stop" } })]);
        await expect(runWorkspaceTurn(a, input, new AbortController().signal, () => undefined, 1)).rejects.toBeInstanceOf(BackgroundTurnError);
        expect(a.result).not.toHaveBeenCalled();
    });

    it("cancels the run on the server when the user stops it", async () => {
        const controller = new AbortController();
        const a = api([run("generating")]);
        const pending = runWorkspaceTurn(a, input, controller.signal, () => undefined, 50);
        await new Promise((resolve) => setTimeout(resolve, 10));
        controller.abort();
        await expect(pending).rejects.toMatchObject({ name: "AbortError" });
        expect(a.cancel).toHaveBeenCalledWith("r-1");
    });

    it("says so when the result is no longer kept", async () => {
        const a = api([run("done")], { result: vi.fn(async () => { throw new ApiError(404, { code: "BACKGROUND_RUN_RESULT_NOT_FOUND" }); }) });
        await expect(runWorkspaceTurn(a, input, new AbortController().signal, () => undefined, 1)).rejects.toBeInstanceOf(BackgroundTurnResultGone);
    });
});
