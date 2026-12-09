/**
 * Creating in a kiosk (docs/specs/KIOSK_MODE.md §12.6 K4, §12.7): anonymous guests of a kiosk whose
 * access is "guests", and the owner creating inside their own kiosk.
 *
 * A guest's creation is the owner's: Sorprendimi runs the existing Guided prefill in its "proposal"
 * variant and the run starts through the one run start (StartVibeBackgroundRun), both as the owner,
 * so they are billed, stored and deleted as the owner's. The work runs inside a cost attribution to
 * the kiosk (costAttribution.ts), so every ledger row it writes carries the kiosk's id. No prompt
 * is built here beyond the generator engine's own (generatorProposalPrompt; the run's prompt is the
 * composer's, composerRun): PP-024..029.
 *
 * These are unauthenticated paid calls, the critical tier. Besides the route's guards (rate limits
 * before any work, app Origin, body cap, strict schemas, honeypot) this class enforces:
 *
 * - the kiosk lets guests create now (access "guests", the create function on, active); Sorprendimi
 *   also needs its own function;
 * - the monthly spending cap, read from the ledger rows carrying the kiosk's id (proposals count);
 * - the monthly count of guest creations, reserved atomically on the kiosk and given back when the
 *   start is refused;
 * - a preset only from the kiosk generator's format row;
 * - a proposal's draft project is used by a run only through the signed ticket the proposal
 *   returned; a draft no run takes is removed when its ticket expires (swept on the kiosk's next
 *   guest request or read), so no "Vibe draft" lingers in the owner's projects.
 *
 * On start the new item waits in the approval queue (publish mode "approve") or joins the end of the
 * shelf (immediate). Guests see it only once it is published and on the shelf (ReadPublicKiosk).
 */
import {
    ARCADE_GENERATOR,
    KIOSK_MAX_ITEMS,
    generatorOption,
    generatorPresetIds,
    generatorProposalPrompt,
    isGenericProjectName,
    type CreateBackgroundRunInput,
    type GeneratorConfig,
    type KioskGuestErrorCode,
    type KioskGuestProposalDto,
    type KioskGuestRunDto,
    type KioskGuestRunStateDto,
} from "@andy-code-cat/contracts";
import { kioskUsageMonth, type Kiosk } from "../../domain/entities/Kiosk";
import { isTerminalStatus, type BackgroundRun } from "../../domain/entities/BackgroundRun";
import type { BackgroundRunRepository } from "../../domain/repositories/BackgroundRunRepository";
import type { KioskRepository } from "../../domain/repositories/KioskRepository";
import type { ProjectRepository } from "../../domain/repositories/ProjectRepository";
import type { StartVibeBackgroundRun } from "../background/StartVibeBackgroundRun";
import { runWithCostAttribution } from "../cost/costAttribution";
import { HttpError } from "../../presentation/http/errors/httpError";
import { kioskExperience } from "./ReadPublicKiosk";
import { kioskNotFound } from "./ManageKiosks";
import {
    KIOSK_GUEST_PROPOSAL_TICKET_MS, KIOSK_GUEST_RUN_TICKET_MS, readKioskGuestTicket, signKioskGuestTicket,
} from "./kioskGuestTicket";

/** The prefix every proposal draft carries, as the Vibe prefill names its drafts (never offered as a guide). */
export const KIOSK_GUEST_DRAFT_PREFIX = "Vibe draft — ";

export interface KioskGuestDraftStore {
    /** A draft project of the owner for a proposal, with the kiosk's guide (a refused guide creates nothing). */
    create(ownerUserId: string, name: string, guideProjectId: string | null): Promise<string>;
    /** Removes a draft nobody used (the guarded discard: never a project with a version, never a guide). */
    remove(ownerUserId: string, projectId: string): Promise<void>;
}

export interface KioskGuestCreationDependencies {
    read: { kiosk(slug: string): Promise<Kiosk | null> };
    kiosks: Pick<KioskRepository,
        "findBySlug" | "findByIdForOwner" | "appendItem" | "appendPendingItem" | "reserveGuestCreation" | "releaseGuestCreation"
        | "addGuestDraft" | "takeGuestDraft" | "takeExpiredGuestDrafts">;
    startVibeRun: Pick<StartVibeBackgroundRun, "execute">;
    runs: Pick<BackgroundRunRepository, "findByIdForUser">;
    projects: Pick<ProjectRepository, "findByIdForUser">;
    drafts: KioskGuestDraftStore;
    /** The Guided prefill, "proposal" variant, on the owner's draft: title and summary, or null. */
    propose(input: { ownerUserId: string; projectId: string; prompt: string; uiLanguage?: string }): Promise<{ title: string; summary: string } | null>;
    /** EUR the ledger holds for the kiosk since `since` (settled rows carrying its id). */
    spentSince(kioskId: string, since: Date): Promise<number>;
    ticketKey: string;
    now?: () => Date;
}

function refusal(statusCode: number, code: KioskGuestErrorCode | "KIOSK_PAUSED", message: string): HttpError {
    return new HttpError(message, { statusCode, code });
}

/** The first instant of the UTC month of `at`: the window of the caps. */
export function kioskMonthStart(at: Date): Date {
    return new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1));
}

/** The kiosk's generator: its own copy, else the library default (the Arcade's). */
export function kioskGenerator(kiosk: Pick<Kiosk, "settings">): GeneratorConfig {
    return kiosk.settings.generator ?? ARCADE_GENERATOR;
}

export class KioskGuestCreation {
    constructor(private readonly deps: KioskGuestCreationDependencies) { }

    private now(): Date {
        return this.deps.now?.() ?? new Date();
    }

    private async guestKiosk(slug: string): Promise<Kiosk> {
        const kiosk = await this.deps.read.kiosk(slug);
        if (!kiosk) throw kioskNotFound();
        if (!kioskExperience(kiosk).guestCanCreate) {
            throw refusal(403, "KIOSK_GUEST_CREATION_OFF", "Guests cannot create in this kiosk");
        }
        return kiosk;
    }

    private async assertSpendCap(kiosk: Kiosk, now: Date): Promise<void> {
        const spent = await this.deps.spentSince(kiosk.id, kioskMonthStart(now));
        if (spent >= kiosk.settings.guestMonthlySpendCapEur) {
            throw refusal(429, "KIOSK_GUEST_SPEND_CAP_REACHED", "This kiosk's monthly budget for guests is used up");
        }
    }

    /** Removes the drafts of proposals no run took in time. Never fails the caller. */
    async sweepDrafts(kiosk: Pick<Kiosk, "id" | "ownerUserId">): Promise<number> {
        const expired = await this.deps.kiosks.takeExpiredGuestDrafts(kiosk.id, this.now()).catch(() => [] as string[]);
        for (const projectId of expired) {
            await this.deps.drafts.remove(kiosk.ownerUserId, projectId).catch((error: unknown) => {
                console.warn("[kiosk-guest] draft not removed", { kioskId: kiosk.id, projectId, error: error instanceof Error ? error.name : "unknown" });
            });
        }
        return expired.length;
    }

    /** The sweep, for a read of the kiosk (the guest page reads it every minute). */
    async sweepDraftsOf(slug: string): Promise<void> {
        const kiosk = await this.deps.kiosks.findBySlug(slug).catch(() => null);
        if (kiosk) await this.sweepDrafts(kiosk);
    }

    /**
     * Sorprendimi for a guest: Andy's title and summary of the drawn reels, improving the guest's own
     * text when there is one. The values are read against the kiosk's generator (an unknown option
     * reads as the reel's first, a locked reel as its lock), so the request is always the engine's.
     */
    async propose(slug: string, input: { values: Record<string, string>; seed: string; uiLanguage?: string; proposalTicket?: string }): Promise<KioskGuestProposalDto> {
        const kiosk = await this.guestKiosk(slug);
        if (!kiosk.settings.functions.includes("surprise")) {
            throw refusal(403, "KIOSK_GUEST_SURPRISE_OFF", "Sorprendimi is off in this kiosk");
        }
        const now = this.now();
        await this.sweepDrafts(kiosk);
        await this.assertSpendCap(kiosk, now);

        const generator = kioskGenerator(kiosk);
        const values = Object.fromEntries(generator.wheels.map((wheel) => [wheel.key, generatorOption(wheel, input.values[wheel.key]).id]));
        const seed = input.seed.trim();
        const lang = (input.uiLanguage ?? "it").slice(0, 2).toLowerCase();
        const prompt = generatorProposalPrompt(generator, values, seed, lang);

        // The earlier proposal's draft, when its ticket is still good; else a new one.
        let draftId: string | null = null;
        const ticketed = input.proposalTicket ? readKioskGuestTicket(this.deps.ticketKey, input.proposalTicket, "proposal", kiosk.id, now) : null;
        if (ticketed && await this.deps.kiosks.takeGuestDraft(kiosk.id, ticketed, now)) draftId = ticketed;
        if (!draftId) {
            draftId = await this.deps.drafts.create(kiosk.ownerUserId, `${KIOSK_GUEST_DRAFT_PREFIX}${kiosk.title}`.slice(0, 120), kiosk.guideProjectId);
        }
        const expiresAt = new Date(now.getTime() + KIOSK_GUEST_PROPOSAL_TICKET_MS);
        // Tracked before the paid call: whatever happens next, an unused draft is removed.
        await this.deps.kiosks.addGuestDraft(kiosk.id, draftId, expiresAt);

        const projectId = draftId;
        const proposal = await runWithCostAttribution({ kioskId: kiosk.id }, () => this.deps.propose({
            ownerUserId: kiosk.ownerUserId,
            projectId,
            prompt,
            ...(input.uiLanguage ? { uiLanguage: input.uiLanguage } : {}),
        })).catch((error: unknown) => {
            console.warn("[kiosk-guest] proposal failed", { kioskId: kiosk.id, error: error instanceof Error ? error.name : "unknown" });
            return null;
        });
        if (!proposal || (!proposal.title && !proposal.summary)) {
            if (await this.deps.kiosks.takeGuestDraft(kiosk.id, projectId, now)) await this.deps.drafts.remove(kiosk.ownerUserId, projectId).catch(() => undefined);
            throw refusal(503, "KIOSK_GUEST_PROPOSAL_FAILED", "Andy could not write a proposal now");
        }
        return {
            title: isGenericProjectName(proposal.title) ? "" : proposal.title.trim(),
            summary: proposal.summary.trim(),
            ticket: signKioskGuestTicket(this.deps.ticketKey, "proposal", kiosk.id, projectId, expiresAt),
        };
    }

    /** A guest's run, on the owner's behalf, within the kiosk's caps. */
    async start(slug: string, input: { prompt: string; presetId?: string; uiLanguage?: string; proposalTicket?: string }): Promise<KioskGuestRunDto> {
        const kiosk = await this.guestKiosk(slug);
        const now = this.now();
        if (input.presetId && !generatorPresetIds(kioskGenerator(kiosk)).includes(input.presetId)) {
            throw refusal(400, "KIOSK_GUEST_PRESET_REFUSED", "This kiosk does not make that kind of item");
        }
        const ticketed = input.proposalTicket ? readKioskGuestTicket(this.deps.ticketKey, input.proposalTicket, "proposal", kiosk.id, now) : null;
        if (input.proposalTicket && !ticketed) throw refusal(400, "KIOSK_GUEST_TICKET_INVALID", "This proposal has expired");
        await this.sweepDrafts(kiosk);
        await this.assertSpendCap(kiosk, now);

        const month = kioskUsageMonth(now);
        if (!(await this.deps.kiosks.reserveGuestCreation(kiosk.id, month, kiosk.settings.guestMonthlyCreations))) {
            throw refusal(429, "KIOSK_GUEST_QUOTA_REACHED", "This kiosk's creations for this month are used up");
        }
        // The proposal's draft, taken once: a ticket used twice (or swept) finds nothing.
        if (ticketed && !(await this.deps.kiosks.takeGuestDraft(kiosk.id, ticketed, now))) {
            await this.deps.kiosks.releaseGuestCreation(kiosk.id, month);
            throw refusal(400, "KIOSK_GUEST_TICKET_INVALID", "This proposal has expired");
        }

        const runInput: CreateBackgroundRunInput = {
            prompt: input.prompt,
            generationMode: "auto",
            ...(input.uiLanguage ? { uiLanguage: input.uiLanguage } : {}),
            ...(input.presetId ? { presetId: input.presetId } : {}),
            // The kiosk's guidelines (§9.1): refused, not dropped, when the guide is no longer valid.
            ...(kiosk.guideProjectId ? { parentProjectId: kiosk.guideProjectId } : {}),
            ...(ticketed ? { projectId: ticketed } : {}),
        };
        let run: BackgroundRun;
        try {
            run = await this.deps.startVibeRun.execute(kiosk.ownerUserId, runInput, { kioskId: kiosk.id, guest: true });
        } catch (error) {
            // Nothing started: the creation goes back, and the draft (now nobody's) goes.
            await this.deps.kiosks.releaseGuestCreation(kiosk.id, month);
            if (ticketed) await this.deps.drafts.remove(kiosk.ownerUserId, ticketed).catch(() => undefined);
            throw error;
        }

        const awaitsApproval = kiosk.settings.publishMode === "approve";
        const placed = awaitsApproval
            ? await this.deps.kiosks.appendPendingItem(kiosk.id, kiosk.ownerUserId, run.projectId, KIOSK_MAX_ITEMS)
            : await this.deps.kiosks.appendItem(kiosk.id, kiosk.ownerUserId, run.projectId, KIOSK_MAX_ITEMS);
        if (!placed) console.warn("[kiosk-guest] new item not placed (queue or shelf full)", { kioskId: kiosk.id, projectId: run.projectId, awaitsApproval });
        return {
            runId: run.id,
            ticket: signKioskGuestTicket(this.deps.ticketKey, "run", kiosk.id, run.id, new Date(now.getTime() + KIOSK_GUEST_RUN_TICKET_MS)),
            awaitsApproval,
        };
    }

    /** A guest's run as its progress view shows it; only with the run's own ticket. */
    async state(slug: string, runId: string, ticket: string): Promise<KioskGuestRunStateDto> {
        const notFound = () => refusal(404, "KIOSK_GUEST_RUN_NOT_FOUND", "Not found");
        const kiosk = await this.deps.read.kiosk(slug);
        if (!kiosk) throw kioskNotFound();
        if (readKioskGuestTicket(this.deps.ticketKey, ticket, "run", kiosk.id, this.now()) !== runId) throw notFound();
        const run = await this.deps.runs.findByIdForUser(runId, kiosk.ownerUserId);
        if (!run || run.origin?.kioskId !== kiosk.id || !run.origin.guest) throw notFound();
        void this.sweepDrafts(kiosk);
        if (!isTerminalStatus(run.status)) return { runId, phase: "working" };
        if (run.status !== "done") return { runId, phase: "failed" };
        const project = await this.deps.projects.findByIdForUser(run.projectId, kiosk.ownerUserId).catch(() => null);
        if (!project) throw notFound();
        const title = isGenericProjectName(project.name) ? undefined : project.name;
        return {
            runId,
            phase: kiosk.pendingItemIds.includes(run.projectId) ? "awaitingApproval" : "ready",
            ...(title ? { title } : {}),
        };
    }

    /**
     * The owner creating inside their own kiosk: the normal run start, without the guest caps, with
     * the kiosk as the run's origin and its guide; the item joins a hand-picked shelf at once.
     */
    async ownerStart(userId: string, kioskId: string, input: CreateBackgroundRunInput): Promise<BackgroundRun> {
        const kiosk = await this.deps.kiosks.findByIdForOwner(kioskId, userId);
        if (!kiosk) throw kioskNotFound();
        if (kiosk.status !== "active") throw refusal(409, "KIOSK_PAUSED", "This kiosk is paused");
        const run = await this.deps.startVibeRun.execute(userId, {
            ...input,
            ...(!input.parentProjectId && kiosk.guideProjectId ? { parentProjectId: kiosk.guideProjectId } : {}),
        }, { kioskId: kiosk.id, editorUserId: userId });
        if (kiosk.settings.shelfSource === "manual") {
            await this.deps.kiosks.appendItem(kiosk.id, userId, run.projectId, KIOSK_MAX_ITEMS);
        }
        return run;
    }
}
