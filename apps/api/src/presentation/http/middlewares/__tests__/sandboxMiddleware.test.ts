import { describe, expect, it, vi } from "vitest";
import type { ProjectRepository } from "../../../../domain/repositories/ProjectRepository";
import { createKioskAwareSandboxMiddleware, createSandboxMiddleware } from "../sandboxMiddleware";
import type { RequestWithContext } from "../../types";

function run(projectId: string, repository: Partial<ProjectRepository>, params: Record<string, string> = {}) {
    const middleware = createSandboxMiddleware(repository as ProjectRepository);
    const req = { auth: { userId: "64b000000000000000000001" }, headers: { "x-project-id": projectId }, params } as unknown as RequestWithContext;
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };
    const next = vi.fn();
    return { done: middleware(req, res as never, next), req, res, next };
}

describe("sandboxMiddleware", () => {
    it("refuses a malformed project id without reaching the database (the driver would throw)", async () => {
        const findByIdForUser = vi.fn();
        for (const bad of ["xyz", "64b00000000000000000000", "64b0000000000000000000011", "zzzzzzzzzzzzzzzzzzzzzzzz", "{\"$ne\":null}"]) {
            const { done, res, next } = run(bad, { findByIdForUser });
            await expect(done).resolves.toBeUndefined();
            expect(res.status, bad).toHaveBeenCalledWith(403);
            expect(next).not.toHaveBeenCalled();
        }
        expect(findByIdForUser).not.toHaveBeenCalled();
    });

    it("passes repository failures to the error handler instead of rejecting", async () => {
        const failure = new Error("connection lost");
        const { done, next } = run("64b0000000000000000000aa", { findByIdForUser: vi.fn().mockRejectedValue(failure) });
        await expect(done).resolves.toBeUndefined();
        expect(next).toHaveBeenCalledWith(failure);
    });

    it("sets the sandbox for a project the caller owns", async () => {
        const { done, req, next } = run("64B0000000000000000000AA", { findByIdForUser: vi.fn().mockResolvedValue({ id: "64b0000000000000000000aa" }) });
        await done;
        expect(req.sandbox).toEqual({ projectId: "64b0000000000000000000aa", kind: "artifact" });
        expect(next).toHaveBeenCalledWith();
    });

    it("refuses a path project that differs from the header project, before any lookup", async () => {
        const findByIdForUser = vi.fn().mockResolvedValue({ id: "64b0000000000000000000aa" });
        const { done, req, res, next } = run("64b0000000000000000000aa", { findByIdForUser }, { projectId: "64b0000000000000000000bb" });
        await done;
        expect(res.status).toHaveBeenCalledWith(403);
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: "PROJECT_SCOPE_MISMATCH" }));
        expect(req.sandbox).toBeUndefined();
        expect(next).not.toHaveBeenCalled();
        expect(findByIdForUser).not.toHaveBeenCalled();
    });

    it("accepts a path project equal to the header project", async () => {
        const { done, req, next } = run("64b0000000000000000000aa", { findByIdForUser: vi.fn().mockResolvedValue({ id: "64b0000000000000000000aa" }) }, { projectId: "64B0000000000000000000AA" });
        await done;
        expect(req.sandbox).toEqual({ projectId: "64b0000000000000000000aa", kind: "artifact" });
        expect(next).toHaveBeenCalledWith();
    });
});

describe("kiosk-aware sandbox (KIOSK_MODE.md §12.4)", () => {
    function runAware(identity: unknown) {
        const middleware = createKioskAwareSandboxMiddleware({ findIdentityForUser: vi.fn().mockResolvedValue(identity) });
        const req = { auth: { userId: "64b000000000000000000001" }, headers: { "x-project-id": "64b0000000000000000000aa" }, params: {} } as unknown as RequestWithContext;
        const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };
        const next = vi.fn();
        return { done: middleware(req, res as never, next), req, res, next };
    }

    it("accepts the caller's kiosk and says so on the sandbox", async () => {
        const { done, req, next } = runAware({ id: "64b0000000000000000000aa", name: "Sala", kind: "kiosk" });
        await done;
        expect(req.sandbox).toEqual({ projectId: "64b0000000000000000000aa", kind: "kiosk" });
        expect(next).toHaveBeenCalledWith();
    });

    it("refuses what the caller does not own", async () => {
        const { done, res, next } = runAware(null);
        await done;
        expect(res.status).toHaveBeenCalledWith(403);
        expect(next).not.toHaveBeenCalled();
    });

    it("the artifact sandbox never asks for an identity: a kiosk stays a 403 there", async () => {
        const findIdentityForUser = vi.fn();
        const { done, res } = run("64b0000000000000000000aa", { findByIdForUser: vi.fn().mockResolvedValue(null), findIdentityForUser });
        await done;
        expect(res.status).toHaveBeenCalledWith(403);
        expect(findIdentityForUser).not.toHaveBeenCalled();
    });
});
