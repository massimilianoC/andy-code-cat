/**
 * Creating in a kiosk (docs/specs/KIOSK_MODE.md §12.6 K4, §12.7): anonymous guests of a kiosk whose
 * access is "guests", and the owner creating inside their own kiosk.
 *
 * A guest's creation is the owner's: Sorprendimi runs the existing Guided prefill in its "proposal"
 * variant and the run starts through the one run start (StartVibeBackgroundRun), both as the owner,
 * so they are billed, stored and deleted as the owner's. The work runs inside a cost attribution to
 * the kiosk marked as a guest's (costAttribution.ts), so every ledger row it writes carries the
 * kiosk's id and `kioskGuest`. No prompt comes from the browser and none is built here beyond the
 * generator engine's own (generatorProposalPrompt for a proposal, generatorRun for a run, the
 * composer's composition): PP-024..029.
 *
 * These are unauthenticated paid calls, the critical tier. Besides the route's guards (rate limits
 * before any work, app Origin, body cap, strict schemas, honeypot) this class enforces:
 *
 * - the kiosk lets guests create now (access "guests", the create function on, active); Sorprendimi
 *   also needs its own function;
 * - a run's request is the composer's state (reel values, brief, dice), every value an option of the
 *   kiosk's generator; the server composes the prompt and pins the preset of the format row;
 * - the monthly spending cap, read from the ledger rows of the kiosk's guests (proposals count). It
 *   is checked at start, so runs already in flight may overshoot it; the monthly count is the hard
 *   limit;
 * - the monthly count of guest creations, reserved atomically on the kiosk and given back when the
 *   start is refused;
 * - the item is placed (approval queue, or the end of a hand-picked shelf) BEFORE the run starts, on
 *   the run's own project; no room → refused, nothing started, the count given back;
 * - publish mode "approve": the run publishes nothing (publishing held); the owner's approval
 *   publishes it (ManageKiosks.approvePending). "immediate": the run publishes as any Vibe run;
 * - a proposal's draft project is used by a run only through the signed ticket the proposal
 *   returned; a draft no run takes is removed when its ticket expires (swept on the kiosk's next
 *   guest request or read), and every draft goes when the owner pauses the kiosk, takes its address
 *   away or deletes it.
 */
import {
    ARCADE_GENERATOR,
    BACKGROUND_RUN_PROMPT_MIN_CHARS,
    KIOSK_MAX_ITEMS,
    generatorOption,
    generatorProposalPrompt,
    generatorRun,
    generatorUnknownValues,
    isGenericProjectName,
    type CreateBackgroundRunInput,
    type GeneratorConfig,
    type KioskGuestErrorCode,
    type KioskGuestProposalDto,
    type KioskGuestRunDto,
    type KioskGuestRunPhase,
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
import { kioskExperience, type ReadPublicKiosk } from "./ReadPublicKiosk";
import { kioskNotFound } from "./ManageKiosks";
import {
    KIOSK_GUEST_PROPOSAL_TICKET_MS, KIOSK_GUEST_RUN_TICKET_MS, readKioskGuestTicket, signKioskGuestTicket,
} from "./kioskGuestTicket";
import { isSpendRefusal } from "../billing/SpendGate";

/** The prefix every guest draft carries, as the Vibe prefill names its drafts (never offered as a guide). */
export const KIOSK_GUEST_DRAFT_PREFIX = "Vibe draft — ";

/** A sweep "until" this instant takes every draft, expired or not. */
const EVERY_DRAFT = new Date(8.64e15);

export interface KioskGuestDraftStore {
    /** A draft project of the owner, guided by the kiosk (a refused guide creates nothing). */
    create(ownerUserId: string, name: string, guideProjectId: string | null): Promise<string>;
    /** Removes a draft nobody used (the guarded discard: never a project with a version, never a guide). */
    remove(ownerUserId: string, projectId: string): Promise<void>;
}

export interface KioskGuestDraftSweepDependencies {
    kiosks: Pick<KioskRepository, "takeExpiredGuestDrafts">;
    drafts: KioskGuestDraftStore;
}

/**
 * Removes the kiosk's guest drafts expired at `until` (each taken once from the kiosk, then
 * discarded through the guarded discard). `all`: every draft, live tickets included — the owner
 * paused the kiosk, took its address away or deletes it. Never fails the caller.
 */
export async function sweepKioskGuestDrafts(
    deps: KioskGuestDraftSweepDependencies,
    kiosk: Pick<Kiosk, "id" | "ownerUserId">,
    until: Date | "all",
): Promise<number> {
    const expired = await deps.kiosks.takeExpiredGuestDrafts(kiosk.id, until === "all" ? EVERY_DRAFT : until).catch(() => [] as string[]);
    for (const projectId of expired) {
        await deps.drafts.remove(kiosk.ownerUserId, projectId).catch((error: unknown) => {
            console.warn("[kiosk-guest] draft not removed", { kioskId: kiosk.id, projectId, error: error instanceof Error ? error.name : "unknown" });
        });
    }
    return expired.length;
}

export interface KioskGuestCreationDependencies {
    read: Pick<ReadPublicKiosk, "kiosk" | "item">;
    kiosks: Pick<KioskRepository,
        "findBySlug" | "findByIdForOwner" | "appendItem" | "appendPendingItem" | "withdrawItem" | "reserveGuestCreation" | "releaseGuestCreation"
        | "countGuestProposal" | "addGuestDraft" | "takeGuestDraft" | "takeExpiredGuestDrafts">;
    startVibeRun: Pick<StartVibeBackgroundRun, "execute">;
    runs: Pick<BackgroundRunRepository, "findByIdForUser">;
    projects: Pick<ProjectRepository, "findByIdForUser" | "rename">;
    drafts: KioskGuestDraftStore;
    /** The Guided prefill, "proposal" variant, on the owner's draft: title and summary, or null. */
    propose(input: { ownerUserId: string; projectId: string; prompt: string; uiLanguage?: string }): Promise<{ title: string; summary: string } | null>;
    /** EUR the ledger holds for the kiosk's guests since `since` (settled `kioskGuest` rows carrying its id). */
    spentSince(kioskId: string, since: Date): Promise<number>;
    ticketKey: string;
    now?: () => Date;
}

/** What a guest's run start carries: the composer's state, never a prompt. */
export interface KioskGuestRunRequest {
    values: Record<string, string>;
    brief: string;
    surprised: boolean;
    proposed: boolean;
    uiLanguage?: string;
    proposalTicket?: string;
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

/**
 * A finished guest run as its guest reads it (KIOSK_MODE.md §12.8): `ready` only when guests see the
 * item now; `pending` while it waits in the approval queue; `rejected` only when the owner's
 * rejection is recorded on the kiosk (`rejectedItemIds`); any other run guests do not see —
 * an approved item the owner later took off the shelf, a project gone — is `unavailable`.
 */
export function guestRunPhase(facts: { queued: boolean; visible: boolean; rejected: boolean }): KioskGuestRunPhase {
    if (facts.queued) return "pending";
    if (facts.visible) return "ready";
    return facts.rejected ? "rejected" : "unavailable";
}

/** The name a guest may read: never a generic one, never a draft's placeholder. */
function guestVisibleTitle(name: string | undefined): string | undefined {
    if (!name || isGenericProjectName(name) || name.startsWith(KIOSK_GUEST_DRAFT_PREFIX)) return undefined;
    return name;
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

    /** Soft: checked at start, so runs in flight may overshoot it; the monthly count is the hard limit. */
    private async assertSpendCap(kiosk: Kiosk, now: Date): Promise<void> {
        const spent = await this.deps.spentSince(kiosk.id, kioskMonthStart(now));
        if (spent >= kiosk.settings.guestMonthlySpendCapEur) {
            throw refusal(429, "KIOSK_GUEST_SPEND_CAP_REACHED", "This kiosk's monthly budget for guests is used up");
        }
    }

    /** Removes the drafts of proposals no run took in time. Never fails the caller. */
    async sweepDrafts(kiosk: Pick<Kiosk, "id" | "ownerUserId">): Promise<number> {
        return sweepKioskGuestDrafts(this.deps, kiosk, this.now());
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
        if (!draftId) draftId = await this.newDraft(kiosk);
        const expiresAt = new Date(now.getTime() + KIOSK_GUEST_PROPOSAL_TICKET_MS);
        // Tracked before the paid call: whatever happens next, an unused draft is removed.
        await this.deps.kiosks.addGuestDraft(kiosk.id, draftId, expiresAt);

        const projectId = draftId;
        const proposal = await runWithCostAttribution({ kioskId: kiosk.id, guest: true }, () => this.deps.propose({
            ownerUserId: kiosk.ownerUserId,
            projectId,
            prompt,
            ...(input.uiLanguage ? { uiLanguage: input.uiLanguage } : {}),
        })).catch((error: unknown) => {
            console.warn("[kiosk-guest] proposal failed", {
                kioskId: kiosk.id,
                error: error instanceof Error ? error.name : "unknown",
                // A spend refusal of the kiosk owner's account: the guest sees the generic answer.
                ...(isSpendRefusal(error) ? { code: error.code } : {}),
            });
            return null;
        });
        if (!proposal || (!proposal.title && !proposal.summary)) {
            if (await this.deps.kiosks.takeGuestDraft(kiosk.id, projectId, now)) await this.deps.drafts.remove(kiosk.ownerUserId, projectId).catch(() => undefined);
            throw refusal(503, "KIOSK_GUEST_PROPOSAL_FAILED", "Andy could not write a proposal now");
        }
        const title = isGenericProjectName(proposal.title) ? "" : proposal.title.trim();
        // The draft is named after the proposal (as the Arcade names its own), so the guest's "being
        // written" row reads as the creation; without a title it keeps the draft's placeholder.
        // Best effort: the run renames the project from its brief anyway.
        await this.deps.projects.rename(projectId, kiosk.ownerUserId, (title || this.draftName(kiosk)).slice(0, 120)).catch(() => null);
        // The month's count of proposals, for the Kiosk Hub's Analytics (a number, nothing else).
        await this.deps.kiosks.countGuestProposal(kiosk.id, kioskUsageMonth(now)).catch(() => undefined);
        return {
            title,
            summary: proposal.summary.trim(),
            ticket: signKioskGuestTicket(this.deps.ticketKey, "proposal", kiosk.id, projectId, expiresAt),
        };
    }

    private draftName(kiosk: Pick<Kiosk, "title">): string {
        return `${KIOSK_GUEST_DRAFT_PREFIX}${kiosk.title}`.slice(0, 120);
    }

    private newDraft(kiosk: Kiosk): Promise<string> {
        // The kiosk is the guide of what is created in it (KIOSK_MODE.md §11): its own brief, style
        // and brand, then its guide project's, through ResolveGuideContext.
        return this.deps.drafts.create(kiosk.ownerUserId, this.draftName(kiosk), kiosk.id);
    }

    /**
     * A guest's run, on the owner's behalf, within the kiosk's caps. The prompt and the preset are
     * the kiosk generator's composition of the guest's values; the item is placed before the run
     * starts, and in approval mode the run publishes nothing.
     */
    async start(slug: string, input: KioskGuestRunRequest): Promise<KioskGuestRunDto> {
        const kiosk = await this.guestKiosk(slug);
        const now = this.now();
        const generator = kioskGenerator(kiosk);
        if (generatorUnknownValues(generator, input.values).length > 0) {
            throw refusal(400, "KIOSK_GUEST_INVALID", "Not an option of this kiosk's reels");
        }
        const composed = generatorRun(generator, input.values, input.brief, { surprised: input.surprised, proposed: input.proposed });
        if (composed.prompt.trim().length < BACKGROUND_RUN_PROMPT_MIN_CHARS) {
            throw refusal(400, "KIOSK_GUEST_INVALID", "This kiosk's reels compose no request");
        }
        const ticketed = input.proposalTicket ? readKioskGuestTicket(this.deps.ticketKey, input.proposalTicket, "proposal", kiosk.id, now) : null;
        if (input.proposalTicket && !ticketed) throw refusal(400, "KIOSK_GUEST_TICKET_INVALID", "This proposal has expired");
        await this.sweepDrafts(kiosk);
        await this.assertSpendCap(kiosk, now);

        const month = kioskUsageMonth(now);
        if (!(await this.deps.kiosks.reserveGuestCreation(kiosk.id, month, kiosk.settings.guestMonthlyCreations))) {
            throw refusal(429, "KIOSK_GUEST_QUOTA_REACHED", "This kiosk's creations for this month are used up");
        }
        const release = () => this.deps.kiosks.releaseGuestCreation(kiosk.id, month);

        // The run's project, known before the run starts so the item is placed first: the proposal's
        // draft, taken once (a ticket used twice, or swept, finds nothing), else a new draft.
        let projectId: string;
        if (ticketed) {
            if (!(await this.deps.kiosks.takeGuestDraft(kiosk.id, ticketed, now))) {
                await release();
                throw refusal(400, "KIOSK_GUEST_TICKET_INVALID", "This proposal has expired");
            }
            projectId = ticketed;
        } else {
            try {
                projectId = await this.newDraft(kiosk);
            } catch (error) {
                await release();
                throw error;
            }
        }
        const dropDraft = () => this.deps.drafts.remove(kiosk.ownerUserId, projectId).catch(() => undefined);

        const awaitsApproval = kiosk.settings.publishMode === "approve";
        const placed = awaitsApproval
            ? await this.deps.kiosks.appendPendingItem(kiosk.id, kiosk.ownerUserId, projectId, KIOSK_MAX_ITEMS)
            : kiosk.settings.shelfSource === "manual"
                ? await this.deps.kiosks.appendItem(kiosk.id, kiosk.ownerUserId, projectId, KIOSK_MAX_ITEMS)
                // An automatic shelf lists every published game: nothing to place.
                : true;
        if (!placed) {
            await release();
            await dropDraft();
            throw refusal(409, "KIOSK_GUEST_QUEUE_FULL", "This kiosk cannot take more creations now");
        }

        const runInput: CreateBackgroundRunInput = {
            prompt: composed.prompt,
            generationMode: "auto",
            projectId,
            ...(input.uiLanguage ? { uiLanguage: input.uiLanguage } : {}),
            ...(composed.presetId ? { presetId: composed.presetId } : {}),
            // The kiosk's guidelines (§9.1, §11): the kiosk is the guide, its guide project behind it.
            parentProjectId: kiosk.id,
        };
        let run: BackgroundRun;
        try {
            run = await this.deps.startVibeRun.execute(kiosk.ownerUserId, runInput, { kioskId: kiosk.id, guest: true }, { holdPublish: awaitsApproval });
        } catch (error) {
            // Nothing started: the item leaves the queue or shelf, the creation goes back, the draft goes.
            await this.deps.kiosks.withdrawItem(kiosk.id, kiosk.ownerUserId, projectId).catch(() => undefined);
            await release();
            await dropDraft();
            throw error;
        }
        return {
            runId: run.id,
            ticket: signKioskGuestTicket(this.deps.ticketKey, "run", kiosk.id, run.id, new Date(now.getTime() + KIOSK_GUEST_RUN_TICKET_MS)),
            awaitsApproval,
        };
    }

    /**
     * A guest's run as its progress view and its "being written" row show it; only with the run's
     * own ticket, so a page reads only the runs it started. The phase and the title (the proposal's,
     * then the brief's) only: never the prompt, the costs or the owner's data.
     */
    async state(slug: string, runId: string, ticket: string): Promise<KioskGuestRunStateDto> {
        const notFound = () => refusal(404, "KIOSK_GUEST_RUN_NOT_FOUND", "Not found");
        const kiosk = await this.deps.read.kiosk(slug);
        if (!kiosk) throw kioskNotFound();
        if (readKioskGuestTicket(this.deps.ticketKey, ticket, "run", kiosk.id, this.now()) !== runId) throw notFound();
        const run = await this.deps.runs.findByIdForUser(runId, kiosk.ownerUserId);
        if (!run || run.origin?.kioskId !== kiosk.id || !run.origin.guest) throw notFound();
        void this.sweepDrafts(kiosk);
        const project = await this.deps.projects.findByIdForUser(run.projectId, kiosk.ownerUserId).catch(() => null);
        const title = guestVisibleTitle(project?.name);
        const named = (phase: KioskGuestRunPhase): KioskGuestRunStateDto => ({ runId, phase, ...(title ? { title } : {}) });
        if (!isTerminalStatus(run.status)) return named("working");
        if (run.status !== "done") return named("failed");
        if (!project) return { runId, phase: "unavailable" };
        const queued = kiosk.pendingItemIds.includes(run.projectId);
        // What guests see, resolved as the public read resolves it (shelf, live deployment).
        const visible = !queued && Boolean(await this.deps.read.item(kiosk, run.projectId).catch(() => null));
        // "rejected" only from the owner's recorded rejection, never inferred from what is missing.
        return named(guestRunPhase({ queued, visible, rejected: kiosk.rejectedItemIds.includes(run.projectId) }));
    }

    /**
     * The owner creating inside their own kiosk: the normal run start, without the guest caps, with
     * the kiosk as the run's origin and as the project's guide (unless the request names one, or none with
     * `parentProjectId: null`: the Arcade's own "Linee guida" choice); the item joins a hand-picked
     * shelf at once.
     */
    async ownerStart(userId: string, kioskId: string, input: CreateBackgroundRunInput): Promise<BackgroundRun> {
        const kiosk = await this.deps.kiosks.findByIdForOwner(kioskId, userId);
        if (!kiosk) throw kioskNotFound();
        if (kiosk.status !== "active") throw refusal(409, "KIOSK_PAUSED", "This kiosk is paused");
        const { parentProjectId, ...rest } = input;
        // Unless the request names a guide (or none): the kiosk itself, as for guests (§11).
        const guide = parentProjectId === undefined ? kiosk.id : parentProjectId;
        const run = await this.deps.startVibeRun.execute(userId, {
            ...rest,
            ...(guide ? { parentProjectId: guide } : {}),
        }, { kioskId: kiosk.id, editorUserId: userId });
        if (kiosk.settings.shelfSource === "manual") {
            await this.deps.kiosks.appendItem(kiosk.id, userId, run.projectId, KIOSK_MAX_ITEMS);
        }
        return run;
    }
}
