import { describe, expect, it, vi } from "vitest";
import type { WysiwygEditSession } from "../../../domain/entities/WysiwygEditSession";
import { CreateWysiwygEditSession } from "../CreateWysiwygEditSession";
import { SaveWysiwygEditState } from "../SaveWysiwygEditState";

/**
 * The visual editor's session is built on the server from the origin version's stored source and
 * the edit operations — never from what the client shows (2026-12-07: a serialised preview).
 */
const ORIGIN = {
    id: "v3",
    artifacts: { html: "<html><head></head><body><h1 data-pf-id=\"h1\">Titolo</h1><p data-pf-id=\"p1\">Testo</p></body></html>", css: "h1{}", js: "init();" },
};

function memoryRepo() {
    const sessions = new Map<string, WysiwygEditSession>();
    return {
        sessions,
        findActive: vi.fn(async () => null),
        findById: vi.fn(async (id: string) => sessions.get(id) ?? null),
        create: vi.fn(async (input: Omit<WysiwygEditSession, "id" | "status" | "operationCount" | "createdAt" | "updatedAt">) => {
            const session: WysiwygEditSession = { ...input, id: "s1", engine: "ops-v1", ops: [], status: "active", operationCount: 0, createdAt: new Date(), updatedAt: new Date() };
            sessions.set(session.id, session);
            return session;
        }),
        saveState: vi.fn(async (id: string, _projectId: string, state: { ops: WysiwygEditSession["ops"]; html: string; css: string; js: string }) => {
            const session = sessions.get(id)!;
            const next = { ...session, ops: state.ops, currentHtml: state.html, currentCss: state.css, currentJs: state.js, operationCount: session.operationCount + 1 };
            sessions.set(id, next);
            return next;
        }),
    };
}

const snapshots = { findById: vi.fn(async (_projectId: string, id: string) => (id === "v3" ? ORIGIN : null)) };

describe("visual editor session — source plus operations", () => {
    it("starts from the origin's stored source, and refuses an origin that does not exist", async () => {
        const repo = memoryRepo();
        const create = new CreateWysiwygEditSession(repo as never, snapshots as never);
        const created = await create.execute({ projectId: "p1", userId: "u1", conversationId: "c1", originSnapshotId: "v3" });
        expect(created?.session.currentHtml).toBe(ORIGIN.artifacts.html);
        expect(created?.session.currentCss).toBe("h1{}");
        expect(await create.execute({ projectId: "p1", userId: "u1", conversationId: "c1", originSnapshotId: "nope" })).toBeNull();
    });

    it("derives the working copy from origin + edits, keeps only applicable edits, says which were refused", async () => {
        const repo = memoryRepo();
        await new CreateWysiwygEditSession(repo as never, snapshots as never)
            .execute({ projectId: "p1", userId: "u1", conversationId: "c1", originSnapshotId: "v3" });
        const save = new SaveWysiwygEditState(repo as never, snapshots as never);

        const saved = await save.execute({
            sessionId: "s1",
            projectId: "p1",
            ops: [
                { kind: "text", target: { anchor: "h1", path: [], tag: "h1" }, before: "Titolo", html: "Nuovo titolo" },
                { kind: "text", target: { anchor: "p1", path: [], tag: "p" }, before: "Un testo diverso", html: "x" },
            ],
        });

        expect(saved?.session.currentHtml).toContain("<h1 data-pf-id=\"h1\">Nuovo titolo</h1>");
        expect(saved?.session.currentHtml).toContain("<p data-pf-id=\"p1\">Testo</p>");
        expect(saved?.session.currentCss).toBe("h1{}");
        expect(saved?.session.currentJs).toBe("init();");
        expect(saved?.session.ops).toHaveLength(1);
        expect(saved?.rejected).toEqual([{ target: { anchor: "p1", path: [], tag: "p" }, reason: "text_changed" }]);

        // A second save with the same edits gives the same working copy (recomputed from the origin).
        const again = await save.execute({ sessionId: "s1", projectId: "p1", ops: [] });
        expect(again?.session.currentHtml).toBe(saved?.session.currentHtml);
    });

    it("does not save into a session that predates the source-based editor", async () => {
        const repo = memoryRepo();
        repo.sessions.set("old", { id: "old", projectId: "p1", userId: "u1", conversationId: "c1", originSnapshotId: "v3", currentHtml: "<p>serialised preview</p>", currentCss: "", currentJs: "", operationCount: 4, status: "active", createdAt: new Date(), updatedAt: new Date() });
        const save = new SaveWysiwygEditState(repo as never, snapshots as never);
        expect(await save.execute({ sessionId: "old", projectId: "p1", ops: [] })).toBeNull();
        expect(repo.saveState).not.toHaveBeenCalled();
    });
});
