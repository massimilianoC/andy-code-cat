import { describe, expect, it } from "vitest";
import type { BackgroundRun } from "../../../domain/entities/BackgroundRun";
import type { BackgroundRunRepository } from "../../../domain/repositories/BackgroundRunRepository";
import { HttpError } from "../../../presentation/http/errors/httpError";
import { BackgroundRunEngine, BackgroundRunStepError, type BackgroundRunSteps } from "../BackgroundRunEngine";

function runOf(over: Partial<BackgroundRun> = {}): BackgroundRun {
    return { id: "r-1", kind: "turn", status: "queued", attempts: 1, cancelRequested: false, costEur: 0, transitions: [], ...over } as BackgroundRun;
}

/** Applies every transition to one in-memory run and remembers the last error written. */
function repository() {
    let current = runOf();
    const repo = {
        recordTransition: async (_id: string, _worker: string, transition: { status: BackgroundRun["status"]; error?: BackgroundRun["error"] }) => {
            current = { ...current, status: transition.status, ...(transition.error ? { error: transition.error } : {}) };
            return current;
        },
        releaseLease: async () => true,
    } as unknown as BackgroundRunRepository;
    return { repo, last: () => current };
}

function failingWith(error: unknown): BackgroundRunSteps {
    return {
        guard: async () => undefined,
        execute: async () => { throw error; },
        measureCostEur: async () => 0,
    };
}

describe("BackgroundRunEngine — refusal details", () => {
    it("keeps the structured details of a refusal on the run, for the client to act on", async () => {
        const { repo, last } = repository();
        const details = { requiredTokens: 250_000, availableTokens: 200_000, provider: "p", model: "m" };
        const engine = new BackgroundRunEngine(repo, failingWith(new HttpError("too large", {
            statusCode: 413, code: "ARTIFACT_CONTEXT_TOO_LARGE", userMessage: "Troppo grande", details,
        })), { maxCostEur: 1, maxAttempts: 3 });

        await engine.process(runOf(), "w-1", new AbortController().signal);

        expect(last().status).toBe("failed");
        expect(last().error).toMatchObject({ code: "ARTIFACT_CONTEXT_TOO_LARGE", message: "Troppo grande", details });
    });

    it("keeps the details of a step's own refusal (a workspace turn whose version was refused)", async () => {
        const { repo, last } = repository();
        const engine = new BackgroundRunEngine(repo, failingWith(new BackgroundRunStepError(
            "INVALID_GENERATED_JAVASCRIPT", "Il JavaScript generato non è valido.", { versionRefused: true },
        )), { maxCostEur: 1, maxAttempts: 3 });

        await engine.process(runOf(), "w-1", new AbortController().signal);

        expect(last().error).toMatchObject({
            code: "INVALID_GENERATED_JAVASCRIPT", message: "Il JavaScript generato non è valido.", details: { versionRefused: true },
        });
    });

    it("drops details that are not a small plain object", async () => {
        const { repo, last } = repository();
        const engine = new BackgroundRunEngine(repo, failingWith(new HttpError("x", {
            statusCode: 500, code: "X", details: { dump: "z".repeat(5_000) },
        })), { maxCostEur: 1, maxAttempts: 3 });

        await engine.process(runOf(), "w-1", new AbortController().signal);

        expect(last().error?.code).toBe("X");
        expect(last().error?.details).toBeUndefined();
    });
});
