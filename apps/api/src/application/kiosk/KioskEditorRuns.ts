/**
 * What a signed-in visitor may do on a kiosk, and the runs an editor starts there
 * (docs/specs/KIOSK_MODE.md §2, §4, §5.5).
 *
 * An editor's run is the owner's run: it is started through the one background-run start
 * (StartVibeBackgroundRun) with `userId = owner`, so it is billed, stored, notified and deleted with
 * the owner's projects, and it records `origin { kioskId, editorUserId }` so its author is known.
 * The editor's monthly count is reserved atomically before the start and given back when the start
 * is refused. No prompt is built here: the run takes the editor's text like any Vibe prompt
 * (PP-024: no new LLM path or prompt builder).
 *
 * The item a run creates joins the end of the shelf at once; guests see it only once the run has
 * published it (§10.1, ReadPublicKiosk).
 */
import {
    KIOSK_MAX_ITEMS,
    type KioskCreateRunInput,
    type KioskRunDto,
    type KioskViewerDto,
} from "@andy-code-cat/contracts";
import { kioskUsageMonth, kioskUsageOf, type Kiosk, type KioskEditorGrant } from "../../domain/entities/Kiosk";
import type { BackgroundRun } from "../../domain/entities/BackgroundRun";
import type { BackgroundRunRepository } from "../../domain/repositories/BackgroundRunRepository";
import type { KioskEditorRepository } from "../../domain/repositories/KioskEditorRepository";
import type { KioskRepository } from "../../domain/repositories/KioskRepository";
import type { ProjectRepository } from "../../domain/repositories/ProjectRepository";
import type { StartVibeBackgroundRun } from "../background/StartVibeBackgroundRun";
import { HttpError } from "../../presentation/http/errors/httpError";
import { kioskNotFound } from "./ManageKiosks";

/** The editor's progress view: runs of the last days, a few at most. */
const RUNS_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
const RUNS_SHOWN = 10;

export interface KioskEditorRunsDependencies {
    kiosks: Pick<KioskRepository, "findBySlug" | "appendItem">;
    editors: Pick<KioskEditorRepository, "find" | "reserve" | "release">;
    runs: Pick<BackgroundRunRepository, "listByKioskAuthor">;
    projects: Pick<ProjectRepository, "findByIdForUser">;
    startVibeRun: Pick<StartVibeBackgroundRun, "execute">;
    now?: () => Date;
}

type Viewer = { role: "owner" } | { role: "editor"; grant: KioskEditorGrant } | { role: "guest" };

export class KioskEditorRuns {
    constructor(private readonly deps: KioskEditorRunsDependencies) { }

    private now(): Date {
        return this.deps.now?.() ?? new Date();
    }

    /** The kiosk named by the address; paused or not (create() refuses a paused one). */
    private async kioskBySlug(slug: string): Promise<Kiosk> {
        const kiosk = await this.deps.kiosks.findBySlug(slug);
        if (!kiosk) throw kioskNotFound();
        return kiosk;
    }

    private async viewerOf(kiosk: Kiosk, userId: string): Promise<Viewer> {
        if (kiosk.ownerUserId === userId) return { role: "owner" };
        const grant = await this.deps.editors.find(kiosk.ownerUserId, userId);
        return grant ? { role: "editor", grant } : { role: "guest" };
    }

    async viewer(slug: string, userId: string): Promise<KioskViewerDto> {
        const kiosk = await this.kioskBySlug(slug);
        const viewer = await this.viewerOf(kiosk, userId);
        if (viewer.role === "guest") return { role: "guest", runs: [] };
        const now = this.now();
        const runs = await this.deps.runs.listByKioskAuthor(kiosk.ownerUserId, userId, new Date(now.getTime() - RUNS_WINDOW_MS), RUNS_SHOWN);
        const runDtos = await Promise.all(runs.map((run) => this.toRunDto(run, kiosk.ownerUserId)));
        if (viewer.role === "owner") return { role: "owner", runs: runDtos };
        const month = kioskUsageMonth(now);
        const used = kioskUsageOf(viewer.grant, month);
        return {
            role: "editor",
            quota: {
                month,
                creations: { used: used.creations, limit: viewer.grant.monthlyCreations },
                improvements: { used: used.improvements, limit: viewer.grant.monthlyImprovements },
            },
            runs: runDtos,
        };
    }

    /** "Nuovo gioco": a background Vibe run on the owner's behalf, counted against the editor. */
    async create(slug: string, userId: string, input: KioskCreateRunInput): Promise<{ run: KioskRunDto; onShelf: boolean }> {
        const kiosk = await this.kioskBySlug(slug);
        if (kiosk.status !== "active") {
            throw new HttpError("This kiosk is paused", { statusCode: 409, code: "KIOSK_PAUSED" });
        }
        const viewer = await this.viewerOf(kiosk, userId);
        if (viewer.role === "guest") {
            throw new HttpError("Only the kiosk's editors can create items", { statusCode: 403, code: "KIOSK_NOT_EDITOR" });
        }
        const month = kioskUsageMonth(this.now());
        if (viewer.role === "editor" && !(await this.deps.editors.reserve(kiosk.ownerUserId, userId, "creations", month))) {
            throw new HttpError("Monthly creations used up", {
                statusCode: 429,
                code: "KIOSK_EDITOR_QUOTA_REACHED",
                details: { kind: "creations", month, limit: viewer.grant.monthlyCreations },
            });
        }
        let run: BackgroundRun;
        try {
            run = await this.deps.startVibeRun.execute(kiosk.ownerUserId, {
                prompt: input.prompt,
                ...(input.uiLanguage ? { uiLanguage: input.uiLanguage } : {}),
                generationMode: "auto",
                // The kiosk's guidelines (§9.1): refused, not dropped, when the guide is no longer valid.
                ...(kiosk.guideProjectId ? { parentProjectId: kiosk.guideProjectId } : {}),
            }, { kioskId: kiosk.id, editorUserId: userId });
        } catch (error) {
            // Nothing started: the unit goes back.
            if (viewer.role === "editor") await this.deps.editors.release(kiosk.ownerUserId, userId, "creations", month);
            throw error;
        }
        const onShelf = await this.deps.kiosks.appendItem(kiosk.id, kiosk.ownerUserId, run.projectId, KIOSK_MAX_ITEMS);
        if (!onShelf) {
            console.warn("[kiosk] new item not added to the shelf (full or already there)", { kioskId: kiosk.id, projectId: run.projectId });
        }
        return { run: await this.toRunDto(run, kiosk.ownerUserId), onShelf };
    }

    private async toRunDto(run: BackgroundRun, ownerUserId: string): Promise<KioskRunDto> {
        const project = await this.deps.projects.findByIdForUser(run.projectId, ownerUserId).catch(() => null);
        return {
            id: run.id,
            kind: run.kind === "turn" ? "improve" : "create",
            projectId: run.projectId,
            ...(project ? { projectName: project.name } : {}),
            status: run.status,
            createdAt: run.createdAt.toISOString(),
            ...(run.finishedAt ? { finishedAt: run.finishedAt.toISOString() } : {}),
            ...(run.error ? { error: { code: run.error.code, message: run.error.message } } : {}),
        };
    }
}
