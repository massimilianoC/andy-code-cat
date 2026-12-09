/**
 * The completion notice of a background run (BACKGROUND_RUNS.md §3.6, §6.4: in-app only).
 *
 * It carries where to go next — the site, the project in the Workspace, a proposed slug — and
 * never the brief or any generated content. The web reads the links from `metadata`; the text is
 * for any client that only shows title and message.
 */
import { backgroundRunWorkspacePath, isBackgroundTurnVersionRefused } from "@andy-code-cat/contracts";
import { pendingPublishHold, type BackgroundRun } from "../../domain/entities/BackgroundRun";
import type { Project } from "../../domain/entities/Project";
import { SystemNotifier } from "../services/SystemNotifier";

export interface BackgroundRunNoticeMetadata extends Record<string, unknown> {
    backgroundRunId: string;
    projectId: string;
    projectName?: string;
    conversationId?: string;
    /** App-relative: the project in the Workspace, on the conversation the run generated into. */
    workspacePath: string;
    publicUrl?: string;
    proposedSlug?: string;
    errorCode?: string;
    failedStep?: string;
    /** Done without a site (D3b): why the publish waits for the owner. */
    publishHeld?: string;
    /** App-relative: the Workspace with the data approval of the version open. */
    approveDataPath?: string;
}

/** The conversation a run generated into: the one it launched (vibe) or the one it answered (turn). */
export function conversationOf(run: Pick<BackgroundRun, "outputs" | "input">): string | undefined {
    return run.outputs.launch?.conversationId ?? run.input.turn?.request.conversationId;
}

export function workspacePathOf(run: Pick<BackgroundRun, "projectId" | "outputs" | "input">): string {
    return backgroundRunWorkspacePath(run.projectId, conversationOf(run));
}

export async function notifyBackgroundRunFinished(run: BackgroundRun, project: Project | null): Promise<void> {
    const name = project?.name ?? "Progetto";
    const metadata: BackgroundRunNoticeMetadata = {
        backgroundRunId: run.id,
        projectId: run.projectId,
        projectName: project?.name,
        conversationId: conversationOf(run),
        workspacePath: workspacePathOf(run),
        publicUrl: run.outputs.publish?.publicUrl,
        proposedSlug: run.outputs.publish?.proposedSlug,
    };
    if (run.status === "done" && run.kind === "turn") {
        await SystemNotifier.instance.emitAsync({
            projectId: run.projectId,
            userId: run.userId,
            audience: "user",
            domain: "system",
            severity: "info",
            title: `Risposta pronta: ${name}`,
            message: run.outputs.generation?.snapshotId
                ? "La nuova versione è pronta nel Workspace."
                : "La risposta è pronta nel Workspace.",
            sourceEventType: "background_run_done",
            metadata,
        });
        return;
    }
    const held = run.status === "done" ? pendingPublishHold(run.outputs) : undefined;
    if (held) {
        // The site is ready and paid for; publishing waits for the owner. A notice, not an error.
        const approval = held.code === "DATA_COLLECTIONS_NOT_APPROVED";
        await SystemNotifier.instance.emitAsync({
            projectId: run.projectId,
            userId: run.userId,
            audience: "user",
            domain: "publish",
            severity: "info",
            title: approval ? `Approva i dati per pubblicare: ${name}` : `Dati da sistemare prima di pubblicare: ${name}`,
            message: approval
                ? `Il sito è pronto. Mostra elenchi letti dai dati del progetto (${held.collections.join(", ")}): approvali nel Workspace e il sito viene pubblicato. Nulla è stato pubblicato né importato.`
                : `Il sito è pronto, ma cambierebbe il tipo di campi che contengono già dei dati (${held.collections.join(", ")}). Sistemali nel pannello dati, poi pubblica. Nulla è stato pubblicato.`,
            sourceEventType: "background_run_done",
            metadata: {
                ...metadata,
                publishHeld: held.code,
                ...(approval ? { approveDataPath: backgroundRunWorkspacePath(run.projectId, conversationOf(run), held) } : {}),
            },
        });
        return;
    }
    if (run.status === "done") {
        await SystemNotifier.instance.emitAsync({
            projectId: run.projectId,
            userId: run.userId,
            audience: "user",
            domain: "publish",
            severity: "info",
            title: `Sito pronto: ${name}`,
            message: run.outputs.publish?.publicUrl
                ? `Generato e pubblicato in background: ${run.outputs.publish.publicUrl}`
                : "Generato e pubblicato in background.",
            sourceEventType: "background_run_done",
            metadata,
        });
        return;
    }
    if (run.status === "failed") {
        // A turn whose version was refused did answer: the title says what is missing, the
        // message is the refusal as the user reads it.
        const versionRefused = run.kind === "turn" && isBackgroundTurnVersionRefused(run.error);
        await SystemNotifier.instance.emitAsync({
            projectId: run.projectId,
            userId: run.userId,
            audience: "both",
            domain: "system",
            severity: "error",
            title: versionRefused
                ? `Nuova versione non salvata: ${name}`
                : `Generazione in background non riuscita: ${name}`,
            message: run.error?.message ?? "La generazione si è interrotta.",
            sourceEventType: "background_run_failed",
            metadata: { ...metadata, errorCode: run.error?.code, failedStep: run.error?.step },
        });
    }
}
