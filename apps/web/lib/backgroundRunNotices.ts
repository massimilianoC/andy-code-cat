import { BACKGROUND_RUN_TERMINAL_STATUSES, backgroundRunWorkspacePath, type BackgroundRunDto } from "@andy-code-cat/contracts";

/** A deep link of a notification. `approve-data`: the Workspace with the data approval of a version open (D3b). */
export interface NotificationLink {
    kind: "workspace" | "site" | "launch" | "approve-data";
    href: string;
}

/**
 * A finished run held for the owner (D3b): the generation is ready, the publish waits for data
 * approval (or for a conflict fixed in the data panel). Shown as ready, never as an error.
 */
export function heldPublishOf(run: Pick<BackgroundRunDto, "status" | "publishHeld" | "projectId" | "conversationId">):
    { messageKey: string; collections: string; link: NotificationLink } | null {
    if (run.status !== "done" || !run.publishHeld) return null;
    const approval = run.publishHeld.code === "DATA_COLLECTIONS_NOT_APPROVED";
    return {
        messageKey: approval ? "notifications.backgroundRun.heldForApproval" : "notifications.backgroundRun.heldForConflict",
        collections: run.publishHeld.collections.join(", "),
        link: approval
            ? { kind: "approve-data", href: backgroundRunWorkspacePath(run.projectId, run.conversationId, run.publishHeld) }
            : { kind: "workspace", href: backgroundRunWorkspacePath(run.projectId, run.conversationId) },
    };
}

/** The links of a persistent notice, from the app-relative paths and the site URL the worker wrote. */
export function noticeLinks(metadata: Record<string, unknown>): NotificationLink[] {
    const text = (key: string) => (typeof metadata[key] === "string" ? metadata[key] as string : undefined);
    const links: NotificationLink[] = [];
    const approveDataPath = text("approveDataPath");
    const workspacePath = text("workspacePath");
    const publicUrl = text("publicUrl");
    if (approveDataPath?.startsWith("/workspace/")) links.push({ kind: "approve-data", href: approveDataPath });
    if (workspacePath?.startsWith("/workspace/")) links.push({ kind: "workspace", href: workspacePath });
    if (publicUrl && /^(https?:\/\/|\/)/.test(publicUrl)) links.push({ kind: "site", href: publicUrl });
    return links;
}

/** The run in flight on each project; with two, the newer one (the list comes newest first). */
export function activeRunsByProject(runs: readonly BackgroundRunDto[]): Map<string, BackgroundRunDto> {
    const terminal = new Set<string>(BACKGROUND_RUN_TERMINAL_STATUSES);
    const byProject = new Map<string, BackgroundRunDto>();
    for (const run of runs) {
        if (!terminal.has(run.status) && !byProject.has(run.projectId)) byProject.set(run.projectId, run);
    }
    return byProject;
}
