/**
 * Whole-version context for follow-ups (FOCUSED_EDIT_SPEC.md "Whole-version context"), through the
 * one generation engine: a follow-up on a saved version sends that version whole, read from
 * storage, and the model rewrites the artifact as before. A version that does not fit the selected
 * model's context is refused before the provider is called, with the numbers the workspace needs.
 */
import { describe, it, expect, beforeAll, afterAll, afterEach, beforeEach, vi } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import jwt from "jsonwebtoken";
import { ObjectId } from "mongodb";
import type { Express } from "express";

const TEST_JWT_ACCESS_SECRET = "test-access-secret-min-32-chars-!!xyz";
process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = TEST_JWT_ACCESS_SECRET;
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-min-32-chars-!!xy";
process.env.EXPORT_JWT_SECRET = "test-export-secret-min-32-chars-!!xyz";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/placeholder";
process.env.SILICONFLOW_API_KEY = "test-siliconflow-key";

const token = (userId: string) => jwt.sign({ sub: userId, roles: ["user"] }, TEST_JWT_ACCESS_SECRET, { expiresIn: "1h" });

/** A game-sized script: the old 16,000-character cut never let the model see this far. */
const LONG_JS = `${"// filler line for a long game script\n".repeat(600)}const SPEED = 3;\nfunction loop() { return SPEED; }`;

const reply = (title: string, js = LONG_JS) => JSON.stringify({
    chat: { summary: "Pagina pronta.", bullets: [], nextActions: [] },
    artifacts: { html: `<main><section><h1>${title}</h1><p>Pane fresco</p></section></main>`, css: "h1{color:#a00}", js },
});

type ProviderCall = { messages: Array<{ role: string; content: string }> };

let mongod: MongoMemoryServer;
let app: Express;
let userId: string;
let projectId: string;
let conversationId: string;
let realFetch: typeof fetch;

function stubProvider(content: string) {
    const calls: ProviderCall[] = [];
    vi.spyOn(global, "fetch").mockImplementation(async (input: unknown, init?: unknown) => {
        const url = typeof input === "string" ? input : String((input as { url?: string })?.url ?? input);
        if (!url.endsWith("/chat/completions")) return realFetch(input as never, init as never);
        const body = JSON.parse(String((init as RequestInit)?.body ?? "{}")) as { stream?: boolean; messages: ProviderCall["messages"] };
        calls.push({ messages: body.messages });
        const encoder = new TextEncoder();
        return new Response(new ReadableStream<Uint8Array>({
            start(controller) {
                controller.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason: "stop" }] })}\n\n`));
                controller.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 1000, completion_tokens: 60, total_tokens: 1060 } })}\n\n`));
                controller.close();
            },
        }), { status: 200 });
    });
    return calls;
}

async function streamTurn(body: Record<string, unknown>) {
    const res = await request(app)
        .post(`/v1/projects/${projectId}/llm/chat-preview/stream`)
        .set("Authorization", `Bearer ${token(userId)}`)
        .set("x-project-id", projectId)
        .send(body)
        .buffer(true)
        .parse((response, callback) => {
            let data = "";
            response.on("data", (chunk: Buffer) => { data += chunk.toString(); });
            response.on("end", () => callback(null, data));
        });
    const events = String(res.body).split("\n\n").map((b) => b.trim()).filter((b) => b.startsWith("data:"))
        .map((b) => JSON.parse(b.slice(5).trim()) as { type: string; result?: Record<string, unknown> });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- assertions walk the untyped JSON payload
    return { res, done: events.find((event) => event.type === "done")?.result as Record<string, any> | undefined };
}

async function getDb() {
    const mod = await import("../../../../infra/db/mongo");
    return mod.getDb();
}

async function activeSnapshot() {
    const db = await getDb();
    return db.collection("preview_snapshots").findOne({ projectId, isActive: true }) as Promise<{
        _id: string; artifacts: { html: string; css: string; js: string }; metadata: { contentHash: string };
    } | null>;
}

describe("whole-version context for follow-ups", () => {
    // A worker is "running" for the API (heartbeat), as in a deployed stack.
    beforeEach(async () => {
        const { MongoWorkerHeartbeat } = await import("../../../../infra/repositories/MongoWorkerHeartbeat");
        await new MongoWorkerHeartbeat().beat("test-worker");
    });
    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        process.env.MONGODB_URI = mongod.getUri();
        const { createApp } = await import("../../../../app");
        app = createApp();
        const db = await getDb();
        const userOid = new ObjectId();
        const projectOid = new ObjectId();
        await db.collection("users").insertOne({ _id: userOid, email: "whole@example.com", passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["user"], createdAt: new Date() });
        await db.collection("projects").insertOne({ _id: projectOid, ownerUserId: userOid, name: "Whole project", presetId: "landing", createdAt: new Date() });
        userId = userOid.toHexString();
        projectId = projectOid.toHexString();
        conversationId = (await request(app)
            .post(`/v1/projects/${projectId}/conversations`)
            .set("Authorization", `Bearer ${token(userId)}`)
            .set("x-project-id", projectId)
            .send({ title: "t" })).body.conversation.id as string;
        realFetch = global.fetch;

        const calls = stubProvider(reply("Forno Rossi"));
        const { done } = await streamTurn({ message: "Una landing per un forno", conversationId });
        expect(done!.persisted.snapshotCreated).toBe(true);
        expect(calls[0]!.messages.at(-1)!.content).not.toContain("[Current code");
        vi.restoreAllMocks();
    }, 60_000);

    afterEach(() => vi.restoreAllMocks());

    afterAll(async () => {
        const db = await getDb();
        await db.client.close(true);
        await mongod.stop();
    });

    it("sends the stored version whole and keeps the full-rewrite output", async () => {
        const before = await activeSnapshot();
        const calls = stubProvider(reply("Forno Verdi", LONG_JS.replace("SPEED = 3", "SPEED = 5")));
        const { done } = await streamTurn({
            message: "Cambia il nome e rendi il gioco più veloce",
            conversationId,
            // What a client sends is capped by the request schema: the stored base is used instead.
            currentArtifacts: { html: "<main>cut", css: "", js: "" },
            history: [
                { role: "user", content: "Una landing per un forno" },
                { role: "assistant", content: "Pagina pronta." },
                { role: "user", content: "Pagina pronta." },
            ],
            artifactBase: { parentSnapshotId: before!._id, baseContentHash: before!.metadata.contentHash },
        });

        const sent = calls[0]!.messages;
        const userContent = sent.at(-1)!.content;
        expect(userContent).toContain("the COMPLETE version");
        expect(userContent).toContain("=== js ===");
        expect(userContent).toContain("const SPEED = 3;");
        expect(userContent).not.toContain("data-pf-id");
        expect(userContent).not.toContain("[truncated]");
        expect(userContent).not.toContain("<main>cut");
        // The repeated "Pagina pronta." is sent once.
        expect(sent.filter((message) => message.content === "Pagina pronta.")).toHaveLength(1);

        const persisted = done!.persisted;
        expect(persisted.snapshotCreated).toBe(true);
        expect(persisted.snapshot.parentSnapshotId).toBe(before!._id);
        expect(persisted.snapshot.artifacts.html).toContain("Forno Verdi");
        expect(persisted.snapshot.artifacts.js).toContain("const SPEED = 5;");

        const db = await getDb();
        const row = await db.collection("prompt_execution_logs").findOne({ _id: done!.promptExecutionId });
        expect(row?.artifactContext).toMatchObject({
            source: "stored-base",
            baseSnapshotId: before!._id,
            jsChars: before!.artifacts.js.length,
            availableSource: "platform-default",
            availableTokens: 200_000,
        });
        expect(row?.artifactContext.htmlChars).toBeGreaterThan(0);
    });

    it("refuses a version too large for the model context before calling the provider, with the numbers", async () => {
        const db = await getDb();
        const hugeId = "huge-snapshot";
        await db.collection("preview_snapshots").insertOne({
            _id: hugeId as never,
            projectId,
            conversationId,
            artifacts: { html: `<main>${"<p>riga</p>\n".repeat(70_000)}</main>`, css: "", js: "" },
            isActive: false,
            createdAt: new Date(),
        });
        const calls = stubProvider(reply("x"));
        const res = await request(app)
            .post(`/v1/projects/${projectId}/llm/chat-preview`)
            .set("Authorization", `Bearer ${token(userId)}`)
            .set("x-project-id", projectId)
            .send({ message: "Cambia qualcosa", conversationId, artifactBase: { parentSnapshotId: hugeId } });
        expect(res.status).toBe(413);
        expect(res.body.code).toBe("ARTIFACT_CONTEXT_TOO_LARGE");
        expect(res.body.details).toMatchObject({ availableTokens: 200_000, availableSource: "platform-default" });
        expect(res.body.details.requiredTokens).toBeGreaterThan(200_000);
        expect(typeof res.body.details.model).toBe("string");
        expect(calls).toHaveLength(0);
    });

    // LOCATE_AND_EDIT_ASSISTANT_SPEC.md §6, P0: a focused edit reads the same whole version.
    const focusPatchReply = (anchor: string, replacement: string) => JSON.stringify({
        chat: { summary: "Fatto.", bullets: [], nextActions: [] },
        artifacts: { html: "", css: "", js: "" },
        focusPatch: { targetType: "js", anchor, replacement },
    });
    const jsSelection = {
        mode: "code-selection",
        targetType: "js",
        codeSelection: { language: "js", startLine: 601, endLine: 601, selectedText: "const SPEED = 5;" },
    };

    it("focused edit: patches the stored version whole, beyond the old 16K cut", async () => {
        const before = await activeSnapshot();
        expect(before!.artifacts.js).toContain("const SPEED = 5;");
        const calls = stubProvider(focusPatchReply("const SPEED = 5;", "const SPEED = 9;"));
        const { done } = await streamTurn({
            message: "Più veloce",
            conversationId,
            focusContext: jsSelection,
            currentArtifacts: {},
            artifactBase: { parentSnapshotId: before!._id, baseContentHash: before!.metadata.contentHash },
        });

        const userContent = calls[0]!.messages.at(-1)!.content;
        expect(userContent).toContain("change only the focus target and answer with focusPatch");
        expect(userContent).toContain("const SPEED = 5;");
        expect(userContent).not.toContain("[truncated]");

        expect(done!.focusPatchApplied).toBe(true);
        const persisted = done!.persisted;
        expect(persisted.snapshotCreated).toBe(true);
        expect(persisted.snapshot.artifacts.js).toContain("const SPEED = 9;");
        expect(persisted.snapshot.artifacts.js).toContain("function loop()");
        expect(persisted.snapshot.artifacts.js.length).toBe(before!.artifacts.js.length);

        const db = await getDb();
        const row = await db.collection("prompt_execution_logs").findOne({ _id: done!.promptExecutionId });
        expect(row?.artifactContext).toMatchObject({ source: "stored-base", baseSnapshotId: before!._id });
    });

    it("focused edit: unsaved workspace files replace the stored ones", async () => {
        const before = await activeSnapshot();
        const calls = stubProvider(focusPatchReply("const SPEED = 9;", "const SPEED = 4;"));
        const { done } = await streamTurn({
            message: "Più lento",
            conversationId,
            focusContext: jsSelection,
            currentArtifacts: { css: "h1{color:#0a0}" },
            artifactBase: { parentSnapshotId: before!._id, baseContentHash: before!.metadata.contentHash },
        });

        const userContent = calls[0]!.messages.at(-1)!.content;
        expect(userContent).toContain("h1{color:#0a0}");
        expect(userContent).toContain("const SPEED = 9;");
        expect(done!.persisted.snapshot.artifacts.css).toBe("h1{color:#0a0}");
        expect(done!.persisted.snapshot.artifacts.js).toContain("const SPEED = 4;");

        const db = await getDb();
        const row = await db.collection("prompt_execution_logs").findOne({ _id: done!.promptExecutionId });
        expect(row?.artifactContext).toMatchObject({ source: "stored-base+unsaved" });
    });

    it("focused edit: a version too large for the model is refused, not cut", async () => {
        const calls = stubProvider(focusPatchReply("x", "y"));
        const res = await request(app)
            .post(`/v1/projects/${projectId}/llm/chat-preview`)
            .set("Authorization", `Bearer ${token(userId)}`)
            .set("x-project-id", projectId)
            .send({ message: "Cambia qualcosa", conversationId, focusContext: jsSelection, artifactBase: { parentSnapshotId: "huge-snapshot" } });
        expect(res.status).toBe(413);
        expect(res.body.code).toBe("ARTIFACT_CONTEXT_TOO_LARGE");
        expect(calls).toHaveLength(0);
    });

    it("refuses an unknown declared base instead of generating from nothing", async () => {
        const calls = stubProvider(reply("x"));
        const res = await request(app)
            .post(`/v1/projects/${projectId}/llm/chat-preview`)
            .set("Authorization", `Bearer ${token(userId)}`)
            .set("x-project-id", projectId)
            .send({ message: "Cambia qualcosa", conversationId, artifactBase: { parentSnapshotId: "missing" } });
        expect(res.status).toBe(409);
        expect(res.body.code).toBe("ARTIFACT_BASE_NOT_FOUND");
        expect(calls).toHaveLength(0);
    });
});
