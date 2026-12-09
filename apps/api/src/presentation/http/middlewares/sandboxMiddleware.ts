import type { NextFunction, Response } from "express";
import type { ProjectRepository } from "../../../domain/repositories/ProjectRepository";
import type { RequestWithContext } from "../types";

/** Project ids are MongoDB ObjectIds: 24 hex characters. Anything else names no project. */
const PROJECT_ID_PATTERN = /^[0-9a-f]{24}$/i;

type ResolveOwned = (projectId: string, userId: string) => Promise<{ id: string; kind: "artifact" | "kiosk" } | null>;

/**
 * Resolves `x-project-id` to a project the caller owns, or refuses the request. When the route has
 * a `:projectId` path parameter it must name the same project as the header.
 *
 * Only projects with an artifact: a kiosk answers 403 here (projectKinds.ts), so every artifact
 * action (generate, publish, export, workspace) stays out of a kiosk's reach.
 *
 * Express 4 does not catch a rejected promise from an async middleware: an error thrown here would
 * be an unhandled rejection, which ends the Node process. A malformed id is therefore refused before
 * it reaches the database driver (which throws on it), and any other failure goes to `next(error)`.
 */
export function createSandboxMiddleware(projectRepository: ProjectRepository) {
    return sandbox(async (projectId, userId) => {
        const project = await projectRepository.findByIdForUser(projectId, userId);
        return project ? { id: project.id, kind: "artifact" } : null;
    });
}

/**
 * The same double sandbox for the routes that work on a kiosk as on any project
 * (docs/specs/KIOSK_MODE.md §12.4: brief and style, media, analytics, costs): a live project of the
 * caller of either kind. The kind is set on `req.sandbox`, so a handler that must tell them apart
 * does so explicitly. Owner only, as for every project: another account's kiosk answers 403.
 */
export function createKioskAwareSandboxMiddleware(projectRepository: Pick<ProjectRepository, "findIdentityForUser">) {
    return sandbox(async (projectId, userId) => {
        const identity = await projectRepository.findIdentityForUser(projectId, userId);
        return identity ? { id: identity.id, kind: identity.kind } : null;
    });
}

function sandbox(resolveOwned: ResolveOwned) {
    return async function sandboxMiddleware(
        req: RequestWithContext,
        res: Response,
        next: NextFunction
    ): Promise<void> {
        if (!req.auth) {
            res.status(401).json({ error: "Missing auth context" });
            return;
        }

        const projectId = String(req.headers["x-project-id"] || "").trim();
        if (!projectId) {
            res.status(400).json({ error: "Missing x-project-id header" });
            return;
        }

        if (!PROJECT_ID_PATTERN.test(projectId)) {
            res.status(403).json({ error: "Project not accessible for current user" });
            return;
        }

        // A route that names its project in the path acts on that project only when it is the one
        // the header resolved. Refused, never substituted: otherwise a handler reading the path
        // would act on a project the ownership check never looked at.
        const pathProjectId = req.params?.projectId;
        if (typeof pathProjectId === "string" && pathProjectId.toLowerCase() !== projectId.toLowerCase()) {
            res.status(403).json({ error: "Project not accessible for current user", code: "PROJECT_SCOPE_MISMATCH" });
            return;
        }

        let project;
        try {
            project = await resolveOwned(projectId, req.auth.userId);
        } catch (error) {
            next(error);
            return;
        }
        if (!project) {
            res.status(403).json({ error: "Project not accessible for current user" });
            return;
        }

        req.sandbox = { projectId: project.id, kind: project.kind };
        next();
    };
}
