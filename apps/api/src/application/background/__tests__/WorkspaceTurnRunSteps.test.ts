import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
    process.env.MONGODB_URI ??= "mongodb://localhost:27017/test";
    process.env.JWT_ACCESS_SECRET ??= "test-access-secret";
    process.env.JWT_REFRESH_SECRET ??= "test-refresh-secret";
});
import type { BackgroundRun } from "../../../domain/entities/BackgroundRun";
import { BackgroundRunDeferred, BackgroundRunStepError } from "../BackgroundRunEngine";
import { WorkspaceTurnRunSteps, workspaceTurnGenerationKey } from "../WorkspaceTurnRunSteps";

const request = { message: "Rendi il titolo più grande", conversationId: "c-1", provider: "p", model: "m", pipelineRole: "dialogue" as const };

function run(over: Partial<BackgroundRun> = {}): BackgroundRun {
    return {
        id: "run-1", kind: "turn", userId: "u-1", projectId: "p-1", status: "generating",
        input: { prompt: request.message, workSessionId: "ws-1", turn: { request, userMessageId: "m-user" } },
        outputs: {}, transitions: [], lease: null, attempts: 1, cancelRequested: false, costEur: 0,
        createdAt: new Date(), updatedAt: new Date(), ...over,
    };
}

function deps(over: { journalRow?: unknown; result?: unknown; snapshot?: unknown; ledgerCost?: number; keptResult?: unknown } = {}) {
    const result = over.result ?? {
        reply: "Fatto", promptExecutionId: "pe-1",
        persisted: { assistantMessage: { id: "m-assistant" }, snapshot: { id: "snap-1" } },
    };
    return {
        runs: {
            recordProgress: vi.fn(async () => true),
            saveTurnResult: vi.fn(async () => true),
            findTurnResult: vi.fn(async () => over.keptResult ?? null),
        },
        users: { findById: vi.fn(async () => ({ id: "u-1", isBlocked: false })) },
        projects: { findByIdForUser: vi.fn(async () => ({ id: "p-1", name: "Demo" })) },
        conversations: { findById: vi.fn(async () => ({ id: "c-1", messages: [{ id: "m-user", role: "user", content: request.message }] })) },
        generateArtifact: {
            execute: vi.fn(async (input: { sink: { answer(chunk: string): void } }) => {
                input.sink.answer("<html>");
                return { kind: "completed", result };
            }),
        },
        snapshots: { findById: vi.fn(async () => over.snapshot ?? { id: "snap-1" }) },
        journal: { findActiveByIdempotencyKey: vi.fn(async () => over.journalRow ?? null) },
        costLedger: { flush: vi.fn(async () => undefined), sumCost: vi.fn(async () => over.ledgerCost ?? 0) },
        notifyFinished: vi.fn(async () => undefined),
        addMessage: { execute: vi.fn(async () => ({ id: "m-error" })) },
        generationTimeoutMs: 60_000,
    };
}

const ctx = (r: BackgroundRun) => ({ run: r, workerId: "w-1", signal: new AbortController().signal });

describe("WorkspaceTurnRunSteps", () => {
    it("generates with the workspace's own request, the run's key and work session, and keeps the result", async () => {
        const d = deps();
        const steps = new WorkspaceTurnRunSteps(d as never);
        const outputs = await steps.execute("generating", ctx(run()));
        const call = d.generateArtifact.execute.mock.calls[0]![0] as unknown as { rawBody: unknown; workSessionId: string; transport: string };
        expect(call.rawBody).toEqual({ ...request, idempotencyKey: workspaceTurnGenerationKey("run-1") });
        expect(call.workSessionId).toBe("ws-1");
        expect(call.transport).toBe("stream");
        expect(d.runs.saveTurnResult).toHaveBeenCalledWith("run-1", "w-1", expect.objectContaining({ reply: "Fatto" }));
        expect(outputs).toEqual({ generation: { promptExecutionId: "pe-1", userMessageId: "m-user", assistantMessageId: "m-assistant", snapshotId: "snap-1" } });
    });

    it("never pays twice: a succeeded call is the result, a pending one waits", async () => {
        const done = deps({ journalRow: { id: "pe-old", status: "succeeded" } });
        expect(await new WorkspaceTurnRunSteps(done as never).execute("generating", ctx(run()))).toEqual({ generation: { promptExecutionId: "pe-old", userMessageId: "m-user" } });
        expect(done.generateArtifact.execute).not.toHaveBeenCalled();
        const pending = deps({ journalRow: { id: "pe-old", status: "pending" } });
        await expect(new WorkspaceTurnRunSteps(pending as never).execute("generating", ctx(run()))).rejects.toBeInstanceOf(BackgroundRunDeferred);
    });

    it("fails a turn whose version was refused, with the refusal's code and user message, after keeping the result", async () => {
        const result = {
            reply: "Ecco il sito", promptExecutionId: "pe-1",
            persisted: {
                assistantMessage: { id: "m-assistant" },
                snapshotError: {
                    status: 422, code: "INVALID_GENERATED_JAVASCRIPT",
                    userMessage: "Il JavaScript generato non è valido.",
                    details: { parserTrace: "SyntaxError: Unexpected token at line 12" },
                },
            },
        };
        const d = deps({ result });
        const error = await new WorkspaceTurnRunSteps(d as never).execute("generating", ctx(run())).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(BackgroundRunStepError);
        expect(error).toMatchObject({
            code: "INVALID_GENERATED_JAVASCRIPT",
            message: "Il JavaScript generato non è valido.",
            details: { versionRefused: true },
        });
        // Internal details of the refusal never reach the run's error.
        expect(JSON.stringify((error as BackgroundRunStepError).details)).not.toContain("SyntaxError");
        // The answer is kept: the workspace applies it next to the refusal.
        expect(d.runs.saveTurnResult).toHaveBeenCalledWith("run-1", "w-1", result);
    });

    it("names a refusal without a code, and says it on resume too", async () => {
        const refusal = { persisted: { assistantMessage: { id: "m-assistant" }, snapshotError: { status: 409, userMessage: "La versione di partenza non è più quella attuale." } } };
        await expect(new WorkspaceTurnRunSteps(deps({ result: refusal }) as never).execute("generating", ctx(run())))
            .rejects.toMatchObject({ code: "BACKGROUND_RUN_VERSION_REFUSED", message: "La versione di partenza non è più quella attuale." });
        const resumed = deps({ journalRow: { id: "pe-old", status: "succeeded" }, keptResult: refusal });
        await expect(new WorkspaceTurnRunSteps(resumed as never).execute("generating", ctx(run())))
            .rejects.toMatchObject({ code: "BACKGROUND_RUN_VERSION_REFUSED", details: { versionRefused: true } });
        expect(resumed.generateArtifact.execute).not.toHaveBeenCalled();
    });

    it("keeps a turn that answered without a site valid: no version, no refusal", async () => {
        const d = deps({ result: { reply: "Ecco qualche idea", promptExecutionId: "pe-1", persisted: { assistantMessage: { id: "m-assistant" } } } });
        const steps = new WorkspaceTurnRunSteps(d as never);
        const outputs = await steps.execute("generating", ctx(run()));
        expect(outputs).toEqual({ generation: { promptExecutionId: "pe-1", userMessageId: "m-user", assistantMessageId: "m-assistant", snapshotId: undefined } });
        expect(await steps.execute("snapshotting", ctx(run({ status: "snapshotting", outputs })))).toEqual({});
    });

    it("refuses a turn whose message or conversation is gone", async () => {
        const d = deps();
        d.conversations.findById = vi.fn(async () => ({ id: "c-1", messages: [] })) as never;
        await expect(new WorkspaceTurnRunSteps(d as never).execute("generating", ctx(run()))).rejects.toMatchObject({ code: "BACKGROUND_RUN_MESSAGE_MISSING" });
    });

    it("a turn without a new version is valid; one with a version checks it exists", async () => {
        const steps = new WorkspaceTurnRunSteps(deps() as never);
        expect(await steps.execute("snapshotting", ctx(run({ outputs: { generation: { promptExecutionId: "pe", userMessageId: "m" } } })))).toEqual({});
        expect(await steps.execute("snapshotting", ctx(run({ outputs: { generation: { promptExecutionId: "pe", userMessageId: "m", snapshotId: "snap-1" } } })))).toEqual({ snapshot: { snapshotId: "snap-1" } });
        const missing = new WorkspaceTurnRunSteps(deps({ snapshot: null }) as never);
        missing["deps"].snapshots.findById = vi.fn(async () => null) as never;
        await expect(missing.execute("snapshotting", ctx(run({ outputs: { generation: { promptExecutionId: "pe", userMessageId: "m", snapshotId: "x" } } })))).rejects.toBeInstanceOf(BackgroundRunStepError);
        await expect(steps.execute("publishing", ctx(run()))).rejects.toMatchObject({ code: "BACKGROUND_RUN_STEP_UNKNOWN" });
    });

    it("records a failed turn in the conversation and notifies; a done turn only notifies", async () => {
        const d = deps();
        const steps = new WorkspaceTurnRunSteps(d as never);
        await steps.onFinished(run({ status: "failed", error: { code: "X", message: "Il modello non ha risposto." } }));
        expect(d.addMessage.execute).toHaveBeenCalledWith({ conversationId: "c-1", projectId: "p-1", role: "error", content: "Il modello non ha risposto." });
        await steps.onFinished(run({ status: "done" }));
        expect(d.addMessage.execute).toHaveBeenCalledTimes(1);
        expect(d.notifyFinished).toHaveBeenCalledTimes(2);
    });

    it("costs only its own generation, not the project's history, as the ledger records it", async () => {
        // The journal row's own figure is deliberately different: the cap reads the ledger.
        const d = deps({ journalRow: { id: "pe", status: "succeeded", costEstimate: { amount: 0.99 } }, ledgerCost: 0.02 });
        expect(await new WorkspaceTurnRunSteps(d as never).measureCostEur(ctx(run()))).toBe(0.02);
        expect(d.journal.findActiveByIdempotencyKey).toHaveBeenCalledWith("p-1", "u-1", "bgturn-run-1", expect.any(Number));
        expect(d.costLedger.flush).toHaveBeenCalledOnce();
        expect(d.costLedger.sumCost).toHaveBeenCalledWith({ projectId: "p-1", userId: "u-1", promptExecutionLogId: "pe" });
    });

    it("costs nothing before its generation was journalled", async () => {
        const d = deps({ journalRow: null, ledgerCost: 5 });
        expect(await new WorkspaceTurnRunSteps(d as never).measureCostEur(ctx(run()))).toBe(0);
        expect(d.costLedger.sumCost).not.toHaveBeenCalled();
    });
});
