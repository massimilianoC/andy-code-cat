"use client";

/**
 * A kiosk (docs/specs/KIOSK_MODE.md §12.6): the owner's published items anyone can open at
 * /k/{slug}, without an account, in one of two views:
 *
 * - Arcade: the Arcade's own library (ArcadeLibrary) fed with the kiosk's public items, with the
 *   kiosk's functions (leaderboards, Sorprendimi, Crea, controls; never improve or saves) and its
 *   generator's reels;
 * - Libreria: the items as cards (KioskShelf), Crea opening the GeneratorComposer.
 *
 * The signed-in owner also sees their work in progress ("In sviluppo", §11) in both views: cards in
 * the Libreria, rows in the Arcade library, each opening the project's workspace. Guests never do.
 *
 * Both play an item's PUBLISHED page (never a draft) in a frame on the published sites' origin, with
 * the Arcade's pause menu, initials entry, leaderboard sheet and gamepad handling; scores go to the
 * public kiosk score route, which stores them on the owner's board.
 *
 * Crea: a guest creates through the guest routes (the owner pays, within the kiosk's caps), the
 * signed-in owner through their own run start with the kiosk's id. What was started shows in a
 * banner until it is on the shelf or waits for the owner's approval.
 *
 * Totem mode (§6 step B, when the kiosk turns it on, for guests and the owner alike): the attract
 * screen on an idle shelf, the idle reset with a countdown elsewhere, a fullscreen button, the hint
 * to install the kiosk as an app (manifest in ./layout.tsx) and the Screen Wake Lock.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useTranslation } from "react-i18next";
import {
    ARCADE_HANG_AFTER_MS, BACKGROUND_RUN_TERMINAL_STATUSES, generatorRun, isGenericProjectName,
    type ArcadeGameConfig, type GeneratorSelection, type KioskInProgressItemDto, type KioskPublicDto, type KioskPublicItemDto, type KioskView, type LeaderboardEntryDto,
} from "@andy-code-cat/contracts";
import { getToken } from "@/lib/token-store";
import {
    getKioskGuestRun, getKioskLeaderboard, getPublicKiosk, listKioskInProgress, listMyKiosks, proposeAsKioskGuest, resolveKioskItemUrl, resolveKioskMediaUrl,
    sendKioskBeacon, startKioskGuestRun, submitKioskScore,
} from "@/lib/api/kiosks";
import { getBackgroundRun, startBackgroundRun } from "@/lib/api/backgroundRuns";
import { prefillGuidedDraft } from "@/lib/api/vibecore";
import { discardPendingProjectOnExit } from "@/lib/api/recovery";
import { ApiError } from "@/lib/api/call";
import type { Project } from "@/lib/api/projects";
import { composerProposalPrompt } from "@/lib/generators/composer";
import { parseArcadeGameMessage } from "@/lib/arcade/arcadeRuntime";
import { ACTION_KEY, forwardedGameKey, useArcadeGamepad, type ArcadeAction } from "@/lib/arcade/gamepad";
import { inputGuardPassed, scoreEntryCommand } from "@/lib/arcade/scoreEntry";
import { normaliseInitials, readRecentPlayers, rememberPlayer, stepInitial, typeInitial } from "@/lib/arcade/shelf";
import {
    KIOSK_FRAME_ALLOW, acceptsFrameMessage, expectedMessageOrigin, kioskFrameSandbox, kioskThemeVars, moveShelfFocus, postTarget, shellMessage,
} from "@/lib/kiosk/kioskFrame";
import {
    kioskCreateLabel, kioskGeneratorOf, kioskGuestErrorKey, kioskGuestFeatures, kioskGuestRunBanner, kioskGuestRunPending, kioskItemAsProject, kioskItemRecords,
    kioskDraftHref, kioskGuestRunsAsWriting, kioskShelfEntries, kioskViewOf, readKioskGuestRuns, saveKioskGuestRuns, upsertKioskGuestRun, type KioskGuestRunRef,
} from "@/lib/kiosk/kioskGuest";
import { ArcadeControls } from "@/components/arcade/ArcadeControls";
import { ArcadeInitialsEntry } from "@/components/arcade/ArcadeInitialsEntry";
import { ArcadeLibrary, type ArcadeLibraryHandle } from "@/components/arcade/ArcadeLibrary";
import { ArcadeLeaderboardSheet, ArcadePauseMenu, ArcadeRotateHint, type PauseItem } from "@/components/arcade/ArcadeSheets";
import { shouldShowRotateHint, useArcadeFitMode, useDeviceOrientation, useRotateHold } from "@/lib/arcade/viewport";
import { GeneratorComposerDialog, type ComposerRun } from "@/components/generator/GeneratorComposer";
import { KIOSK_SHELF_COLUMNS, KioskShelf } from "@/components/kiosk/KioskShelf";
import { KioskAttract, KioskFullscreenButton, KioskIdleCountdown, KioskInstallHint, useDocumentFullscreen } from "@/components/kiosk/KioskTotem";
import { kioskTotemOf } from "@/lib/kiosk/kioskTotem";
import { useKioskTotem } from "@/lib/kiosk/useKioskTotem";
import { Button } from "@/components/ui/button";

type Sheet = { item: KioskPublicItemDto; entries: LeaderboardEntryDto[] | null; highlightId?: string; rank?: number; mode: "shelf" | "gameover" | "pause" };
/** A run started here: a guest's (with its ticket) or the owner's (read with the owner's session). */
type TrackedRun = KioskGuestRunRef & { owner?: boolean };
/** The signed-in owner of this kiosk: creates without the guest caps, with the kiosk as guide. */
type OwnerOfKiosk = { kioskId: string };

const KEY_TO_ACTION: Record<string, ArcadeAction> = {
    ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down", ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right",
    Enter: "start", Space: "a", Escape: "b", Backspace: "b", KeyX: "x", KeyY: "y", KeyP: "y",
};
/** The shelf refreshes on its own: items appear when the owner publishes them. */
const SHELF_REFRESH_MS = 60_000;
const RUNS_REFRESH_MS = 10_000;

async function enterFullscreen() {
    try {
        if (!document.fullscreenElement && document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen({ navigationUI: "hide" });
    } catch { /* browsers without fullscreen: the page stays as it is */ }
}

async function leaveFullscreen() {
    try { if (document.fullscreenElement) await document.exitFullscreen(); } catch { /* already gone */ }
}

function errorText(error: unknown): string {
    if (error instanceof ApiError) return error.userMessage ?? error.message;
    return error instanceof Error ? error.message : String(error);
}

export default function KioskPage() {
    const { t, i18n } = useTranslation();
    const lang: "it" | "en" = i18n.language?.startsWith("en") ? "en" : "it";
    const params = useParams<{ slug: string }>();
    const router = useRouter();
    const slug = String(params?.slug ?? "");
    const rootRef = useRef<HTMLDivElement>(null);
    const frameRef = useRef<HTMLIFrameElement>(null);
    const libraryRef = useRef<ArcadeLibraryHandle>(null);

    const [kiosk, setKiosk] = useState<KioskPublicDto | null>(null);
    const [loadState, setLoadState] = useState<"loading" | "ready" | "notFound" | "error">("loading");
    const [focus, setFocus] = useState(0);
    const [pageOrigin, setPageOrigin] = useState("");
    const [touch, setTouch] = useState(false);
    const [chosenView, setChosenView] = useState<KioskView | null>(null);

    const [item, setItem] = useState<KioskPublicItemDto | null>(null);
    const [frameKey, setFrameKey] = useState(0);
    /** What the game declared with AndyArcade.configure() (its orientation drives the rotate hint). */
    const [gameConfig, setGameConfig] = useState<ArcadeGameConfig | null>(null);
    const [rotateDismissed, setRotateDismissed] = useState(false);
    /** The game sized its canvas with AndyArcade.fit() (SDK v5): the fit mode applies to it. */
    const [gameFitted, setGameFitted] = useState(false);
    const device = useDeviceOrientation();
    const { fitMode, toggleFitMode } = useArcadeFitMode();
    const [paused, setPaused] = useState(false);
    const [pauseFocus, setPauseFocus] = useState(0);
    const [pendingScore, setPendingScore] = useState<number | null>(null);
    const [initials, setInitials] = useState("AAA");
    const [initialsSlot, setInitialsSlot] = useState(0);
    const [recentPlayers, setRecentPlayers] = useState<string[]>([]);
    const [saving, setSaving] = useState(false);
    const [sheet, setSheet] = useState<Sheet | null>(null);
    const [hung, setHung] = useState(false);
    const [notice, setNotice] = useState<string | null>(null);
    const [controlsOpen, setControlsOpen] = useState(false);
    /** A pad being remapped on the controls screen: the gamepad is not menu input meanwhile. */
    const [remapping, setRemapping] = useState(false);
    const inputOpenedAt = useRef(0);
    const sdkVersion = useRef(0);
    const lastAliveAt = useRef(0);
    /** A game is running with the keys (read by the totem's countdown, declared before `inGame`). */
    const inGameRef = useRef(false);

    // Crea
    const [token, setToken] = useState<string | null>(null);
    const [owner, setOwner] = useState<OwnerOfKiosk | null>(null);
    /** The owner's work in progress in this kiosk ("In sviluppo"): read only for the signed-in owner. */
    const [inProgress, setInProgress] = useState<KioskInProgressItemDto[]>([]);
    const [composerOpen, setComposerOpen] = useState(false);
    const [creating, setCreating] = useState(false);
    const [runs, setRuns] = useState<TrackedRun[]>([]);
    /** The last proposal's signed ticket (guest) or draft project (owner): the run uses it. */
    const proposalTicket = useRef<string | null>(null);
    const ownerDraft = useRef<string | null>(null);
    /** The last proposal's title: the run's "being written" row reads it until the server names the run. */
    const proposalTitle = useRef<string | null>(null);

    useEffect(() => {
        setPageOrigin(window.location.origin);
        setTouch(window.matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 0);
        setRecentPlayers(readRecentPlayers());
        setToken(getToken());
        setRuns(readKioskGuestRuns(slug));
    }, [slug]);

    const loadKiosk = useCallback(async () => {
        try {
            const { kiosk: next } = await getPublicKiosk(slug);
            setKiosk(next);
            setLoadState("ready");
        } catch (error) {
            setLoadState(error instanceof ApiError && error.status === 404 ? "notFound" : "error");
        }
    }, [slug]);

    useEffect(() => { void loadKiosk(); }, [loadKiosk]);
    // One visit per page load (the shelf's refresh is not a visit): the Kiosk Hub's Analytics.
    useEffect(() => { sendKioskBeacon(slug, { t: "visit" }); }, [slug]);
    useEffect(() => {
        if (!notice) return;
        const timer = window.setTimeout(() => setNotice(null), 5_000);
        return () => window.clearTimeout(timer);
    }, [notice]);
    useEffect(() => {
        if (item) return;
        const timer = window.setInterval(() => void loadKiosk(), SHELF_REFRESH_MS);
        return () => window.clearInterval(timer);
    }, [item, loadKiosk]);

    // The owner's colours on the page root, as custom properties (no inline style attribute).
    useEffect(() => {
        const root = rootRef.current;
        if (!root) return;
        for (const [name, value] of Object.entries(kioskThemeVars(kiosk?.theme.colors ?? []))) root.style.setProperty(name, value);
    }, [kiosk]);

    // The signed-in owner of this kiosk (any other session is a guest here).
    useEffect(() => {
        if (!token) return;
        let live = true;
        void listMyKiosks(token)
            .then(({ kiosks }) => {
                const mine = kiosks.find((candidate) => candidate.slug === slug);
                if (live) setOwner(mine ? { kioskId: mine.id } : null);
            })
            .catch(() => { if (live) setOwner(null); });
        return () => { live = false; };
    }, [token, slug]);

    // The owner's work in progress, with the shelf (on load, every refresh). Guests never ask: the
    // owner's route answers only the kiosk's owner, and the public read carries none of it.
    const ownerKioskId = owner?.kioskId ?? null;
    const loadInProgress = useCallback(async () => {
        if (!token || !ownerKioskId) {
            setInProgress([]);
            return;
        }
        try {
            setInProgress((await listKioskInProgress(token, ownerKioskId)).items);
        } catch {
            // The shelf guests see stays; the owner's cards come back with the next refresh.
        }
    }, [token, ownerKioskId]);
    useEffect(() => { void loadInProgress(); }, [loadInProgress]);
    useEffect(() => {
        if (item || !ownerKioskId) return;
        const timer = window.setInterval(() => void loadInProgress(), SHELF_REFRESH_MS);
        return () => window.clearInterval(timer);
    }, [item, ownerKioskId, loadInProgress]);

    const experience = kiosk?.experience ?? null;
    const features = useMemo(() => (experience ? kioskGuestFeatures(experience, Boolean(owner)) : { create: false, surprise: false, leaderboards: false, controls: false }), [experience, owner]);
    const view: KioskView = experience ? kioskViewOf(experience, chosenView) : "arcade";
    const generator = useMemo(() => (experience ? kioskGeneratorOf(experience) : null), [experience]);
    const createLabel = experience ? kioskCreateLabel(experience, t("kioskGuest.createDefault")) : "";
    const totemSettings = useMemo(() => kioskTotemOf(experience), [experience]);
    const totemOn = totemSettings.enabled;
    const [libraryBusy, setLibraryBusy] = useState(false);
    const fullscreen = useDocumentFullscreen();
    const items = useMemo(() => kiosk?.items ?? [], [kiosk]);
    const itemById = useMemo(() => new Map(items.map((entry) => [entry.projectId, entry])), [items]);
    /** The work in progress both views show: the signed-in owner's, never a guest's. */
    const ownerDrafts = useMemo<KioskInProgressItemDto[]>(() => (owner ? inProgress : []), [owner, inProgress]);
    const draftById = useMemo(() => new Map(ownerDrafts.map((entry) => [entry.projectId, entry])), [ownerDrafts]);
    const entries = useMemo(() => kioskShelfEntries(items, features.create, ownerDrafts), [items, features.create, ownerDrafts]);
    /** An "In sviluppo" card opens the project's workspace, never the site. */
    const openDraft = useCallback((draft: Pick<KioskInProgressItemDto, "projectId">) => {
        router.push(kioskDraftHref(draft.projectId));
    }, [router]);

    // ── Crea: proposals and starts ───────────────────────────────────────────────────────────
    const track = useCallback((run: TrackedRun) => {
        setRuns((current) => {
            const next = upsertKioskGuestRun(current, run) as TrackedRun[];
            saveKioskGuestRuns(slug, next.filter((entry) => !entry.owner));
            return next;
        });
    }, [slug]);

    const propose = useCallback(async (values: Record<string, string>, seed: string): Promise<{ title: string; summary: string } | null> => {
        if (!generator) return null;
        try {
            if (owner && token) {
                const result = await prefillGuidedDraft(token, {
                    prompt: composerProposalPrompt(generator, values, seed, lang),
                    projectId: ownerDraft.current ?? undefined,
                    generationMode: "auto",
                    uiLanguage: lang,
                    variant: "proposal",
                    // The kiosk is the guide of what is created in it (KIOSK_MODE.md §11): its own brief,
                    // then its guide project's, as the guest's proposal and the run that follows read them.
                    parentProjectId: owner.kioskId,
                });
                if (result.projectId) ownerDraft.current = result.projectId;
                if (result.skipped) return null;
                const title = isGenericProjectName(result.draft.businessName) ? "" : result.draft.businessName.trim();
                proposalTitle.current = title || null;
                return { title, summary: (result.draft.projectSummary || result.draft.primaryGoal || "").trim() };
            }
            const { proposal } = await proposeAsKioskGuest(slug, {
                values, seed, uiLanguage: lang, ...(proposalTicket.current ? { proposalTicket: proposalTicket.current } : {}),
            });
            proposalTicket.current = proposal.ticket;
            proposalTitle.current = proposal.title || null;
            return { title: proposal.title, summary: proposal.summary };
        } catch (error) {
            setNotice(error instanceof ApiError && error.code ? t(kioskGuestErrorKey(error.code)) : errorText(error));
            return null;
        }
    }, [generator, owner, token, lang, slug, t]);

    /**
     * The owner starts the composed prompt as any run of theirs; a guest sends only what the composer
     * was set to (reels, brief, dice), and the server composes the prompt with the kiosk's generator.
     */
    const start = useCallback(async (composed: ComposerRun): Promise<boolean> => {
        if (creating) return false;
        setCreating(true);
        const startedAt = new Date().toISOString();
        const title = composed.proposed && proposalTitle.current ? { title: proposalTitle.current } : {};
        try {
            if (owner && token) {
                const draft = ownerDraft.current;
                const { run } = await startBackgroundRun(token, {
                    prompt: composed.prompt, uiLanguage: lang, generationMode: "auto", kioskId: owner.kioskId,
                    ...(composed.presetId ? { presetId: composed.presetId } : {}),
                    ...(draft ? { projectId: draft } : {}),
                });
                ownerDraft.current = null;
                track({ runId: run.id, ticket: "", phase: "working", owner: true, startedAt, ...title });
            } else {
                const ticket = proposalTicket.current;
                const { run } = await startKioskGuestRun(slug, {
                    values: composed.values, brief: composed.brief, surprised: composed.surprised, proposed: composed.proposed,
                    uiLanguage: lang, ...(ticket ? { proposalTicket: ticket } : {}),
                });
                proposalTicket.current = null;
                track({ runId: run.runId, ticket: run.ticket, phase: "working", startedAt, ...title });
            }
            proposalTitle.current = null;
            setComposerOpen(false);
            return true;
        } catch (error) {
            if (error instanceof ApiError && error.code === "KIOSK_GUEST_TICKET_INVALID") proposalTicket.current = null;
            setNotice(error instanceof ApiError && error.code ? t(kioskGuestErrorKey(error.code)) : errorText(error));
            return false;
        } finally {
            setCreating(false);
        }
    }, [creating, owner, token, lang, slug, track, t]);

    /** The owner's proposal draft nobody started goes when the composer closes (a guest's is swept by the server). */
    const closeComposer = useCallback((open: boolean) => {
        setComposerOpen(open);
        if (!open && ownerDraft.current && token) {
            discardPendingProjectOnExit(token, ownerDraft.current);
            ownerDraft.current = null;
        }
    }, [token]);

    // Progress of the runs started here: polled while they are made and while the owner has not decided.
    const pendingRuns = useMemo(() => runs.filter(kioskGuestRunPending), [runs]);
    useEffect(() => {
        if (!pendingRuns.length) return;
        const timer = window.setInterval(() => {
            for (const run of pendingRuns) {
                const read = run.owner
                    ? (token ? getBackgroundRun(token, run.runId).then(({ run: dto }) => {
                        const terminal = (BACKGROUND_RUN_TERMINAL_STATUSES as readonly string[]).includes(dto.status);
                        return { ...run, phase: !terminal ? "working" as const : dto.status === "done" ? "ready" as const : "failed" as const, ...(dto.projectName ? { title: dto.projectName } : {}) };
                    }) : Promise.resolve(null))
                    : getKioskGuestRun(slug, run.runId, run.ticket).then(({ run: state }) => ({ ...run, phase: state.phase, ...(state.title ? { title: state.title } : {}) }));
                void read.then((next) => {
                    if (!next || (next.phase === run.phase && next.title === run.title)) return;
                    track(next);
                    if (next.phase === "ready") void loadKiosk();
                }).catch((error: unknown) => {
                    // A ticket that expired or a run that is gone: no longer followed.
                    if (error instanceof ApiError && error.status === 404) track({ ...run, phase: "failed" });
                });
            }
        }, RUNS_REFRESH_MS);
        return () => window.clearInterval(timer);
    }, [pendingRuns, token, slug, track, loadKiosk]);

    const dismissRun = useCallback((runId: string) => {
        setRuns((current) => {
            const next = current.filter((run) => run.runId !== runId);
            saveKioskGuestRuns(slug, next.filter((entry) => !entry.owner));
            return next;
        });
    }, [slug]);

    // ── Play ─────────────────────────────────────────────────────────────────────────────────
    const frameUrl = useMemo(() => (item ? resolveKioskItemUrl(item.publicUrl) : null), [item]);
    const expectedOrigin = useMemo(() => (frameUrl && pageOrigin ? expectedMessageOrigin(frameUrl, pageOrigin) : null), [frameUrl, pageOrigin]);
    const target = useMemo(() => (frameUrl && pageOrigin ? postTarget(frameUrl, pageOrigin) : null), [frameUrl, pageOrigin]);

    const postToGame = useCallback((message: Record<string, unknown>) => {
        if (target) frameRef.current?.contentWindow?.postMessage(shellMessage(message), target);
    }, [target]);

    // A game that wants the device held the other way is covered and paused (lib/arcade/viewport.ts).
    const rotateHint = Boolean(item) && shouldShowRotateHint({
        declared: gameConfig?.orientation, current: device.orientation, rotatable: device.rotatable, dismissed: rotateDismissed,
        covered: paused || hung || pendingScore !== null || Boolean(sheet),
    });
    const rotateHold = useRotateHold(rotateHint, paused, frameKey, postToGame);

    // The fit mode reaches a game that uses AndyArcade.fit(), when it says so and on every change.
    useEffect(() => {
        if (gameFitted) postToGame({ type: "fitMode", mode: fitMode });
    }, [gameFitted, fitMode, postToGame]);

    /** A new frame: nothing declared yet, the rotate hint not dismissed. */
    const resetGameView = useCallback(() => {
        setGameConfig(null);
        setGameFitted(false);
        setRotateDismissed(false);
    }, []);

    const openItem = useCallback((next: KioskPublicItemDto) => {
        if (touch) void enterFullscreen();
        // A play, for the Kiosk Hub's Analytics (a count per item, nothing about the guest).
        sendKioskBeacon(slug, { t: "play", i: next.projectId });
        setItem(next);
        setPaused(false);
        setPendingScore(null);
        setSheet(null);
        setHung(false);
        resetGameView();
        sdkVersion.current = 0;
        lastAliveAt.current = Date.now();
        setFrameKey((key) => key + 1);
    }, [touch, slug, resetGameView]);

    const backToShelf = useCallback(() => {
        // A totem stays full screen on its shelf.
        if (!totemOn) void leaveFullscreen();
        setItem(null);
        setPaused(false);
        setPendingScore(null);
        setSheet(null);
        setHung(false);
        resetGameView();
        void loadKiosk();
    }, [loadKiosk, totemOn, resetGameView]);

    const restart = useCallback(() => {
        setPaused(false);
        setPendingScore(null);
        setSheet(null);
        setHung(false);
        setGameConfig(null);
        setGameFitted(false);
        sdkVersion.current = 0;
        lastAliveAt.current = Date.now();
        setFrameKey((key) => key + 1);
    }, []);

    const showBoard = useCallback(async (board: KioskPublicItemDto, mode: Sheet["mode"], extra?: Partial<Sheet>) => {
        inputOpenedAt.current = Date.now();
        setSheet({ item: board, entries: extra?.entries ?? null, highlightId: extra?.highlightId, rank: extra?.rank, mode });
        if (extra?.entries) return;
        try {
            const { entries: top } = await getKioskLeaderboard(slug, board.projectId);
            setSheet((current) => (current?.item.projectId === board.projectId ? { ...current, entries: top } : current));
        } catch {
            setSheet((current) => (current?.item.projectId === board.projectId ? { ...current, entries: [] } : current));
        }
    }, [slug]);

    const pause = useCallback(() => {
        if (paused) return;
        // Already paused under the rotate hint: a second "pause" would press P again.
        if (!rotateHold.current) postToGame({ type: "pause" });
        setPaused(true);
        setPauseFocus(0);
        frameRef.current?.blur();
        window.focus();
    }, [paused, postToGame, rotateHold]);

    const resume = useCallback(() => {
        setPaused(false);
        setSheet(null);
        postToGame({ type: "resume" });
        frameRef.current?.focus();
    }, [postToGame]);

    const boards = Boolean(item?.leaderboard) && features.leaderboards;
    const pauseItems: PauseItem[] = ["resume", "restart", ...(boards ? ["leaderboard" as const] : []), "fullscreen", ...(gameFitted ? ["fit" as const] : []), "shelf"];
    const choosePause = useCallback((choice: PauseItem) => {
        if (choice === "resume") resume();
        if (choice === "restart") restart();
        if (choice === "leaderboard" && item) void showBoard(item, "pause");
        if (choice === "fullscreen") void (document.fullscreenElement ? leaveFullscreen() : enterFullscreen());
        if (choice === "fit") toggleFitMode();
        if (choice === "shelf") backToShelf();
    }, [resume, restart, item, showBoard, backToShelf, toggleFitMode]);

    const submitScore = useCallback(async (name?: string) => {
        if (!item || pendingScore === null || saving) return;
        const player = normaliseInitials(name ?? initials);
        setRecentPlayers(rememberPlayer(player));
        setInitials(player);
        setSaving(true);
        try {
            const result = await submitKioskScore(slug, item.projectId, { player, score: pendingScore });
            void showBoard(item, "gameover", { entries: result.top, highlightId: result.entry.id, rank: result.rank });
        } catch (error) {
            setNotice(errorText(error));
            void showBoard(item, "gameover");
        } finally {
            setSaving(false);
            setPendingScore(null);
        }
    }, [item, pendingScore, saving, initials, slug, showBoard]);

    const skipScore = useCallback(() => {
        setPendingScore(null);
        if (boards && item) void showBoard(item, "gameover");
    }, [boards, item, showBoard]);

    // ── Totem mode: attract screen and idle reset ───────────────────────────────────────────
    const engaged = Boolean(item) || Boolean(sheet) || controlsOpen || composerOpen || libraryBusy;
    /** Nobody used the screen: everything closes, what was typed is dropped (a public screen), the shelf is back. */
    const resetToShelf = useCallback(() => {
        closeComposer(false);
        setControlsOpen(false);
        setRemapping(false);
        setSheet(null);
        if (item) backToShelf();
        libraryRef.current?.reset();
        setChosenView(null);
        setFocus(0);
    }, [closeComposer, item, backToShelf]);
    const totem = useKioskTotem({ settings: totemSettings, context: engaged ? "engaged" : "shelf", onReset: resetToShelf });
    const noteInput = totem.noteInput;
    // During the countdown the keys come to the page (a key in the game's frame is not seen here);
    // after it, the game has them back.
    const counting = totem.phase.kind === "countdown";
    const wasCounting = useRef(false);
    useEffect(() => {
        if (counting) {
            frameRef.current?.blur();
            window.focus();
        } else if (wasCounting.current && inGameRef.current) {
            frameRef.current?.focus();
        }
        wasCounting.current = counting;
    }, [counting]);

    // A game that stopped saying it is alive (SDK v4+) is offered to be restarted or left.
    useEffect(() => {
        if (!item) return;
        const timer = window.setInterval(() => {
            if (sdkVersion.current < 4 || document.visibilityState !== "visible") return;
            if (Date.now() - lastAliveAt.current > ARCADE_HANG_AFTER_MS) setHung(true);
        }, 1_000);
        return () => window.clearInterval(timer);
    }, [item, frameKey]);

    // Messages from the game: only from our frame, only from the published page's origin, well-formed.
    useEffect(() => {
        const onMessage = (event: MessageEvent) => {
            const frame = frameRef.current;
            if (!frame || !acceptsFrameMessage(event, frame.contentWindow, expectedOrigin)) return;
            const message = parseArcadeGameMessage(event.data);
            if (!message) return;
            // What the game says is a sign someone plays (its keys and touches stay in its frame);
            // "alive" is its heartbeat, not input.
            if (message.type !== "alive") noteInput();
            if (message.type === "ready") {
                frame.focus();
                sdkVersion.current = message.version;
                lastAliveAt.current = Date.now();
            }
            if (message.type === "alive") {
                lastAliveAt.current = Date.now();
                setHung(false);
            }
            if (message.type === "exit") backToShelf();
            if (message.type === "menu") pause();
            if (message.type === "haptic") navigator.vibrate?.(message.ms);
            if (message.type === "config") setGameConfig(message.config);
            if (message.type === "fitted") setGameFitted(true);
            // A guest has no saves: the game is told at once and plays without them.
            if (message.type === "save" || message.type === "load" || message.type === "remove") {
                postToGame({ type: "saveResult", id: message.id, ok: false, code: "STATE_UNAVAILABLE" });
            }
            if (message.type === "score" && boards && pendingScore === null && !sheet) {
                setPaused(false);
                inputOpenedAt.current = Date.now();
                setPendingScore(message.score);
                setInitialsSlot(0);
                frame.blur();
                window.focus();
            }
        };
        window.addEventListener("message", onMessage);
        return () => window.removeEventListener("message", onMessage);
    }, [expectedOrigin, backToShelf, pause, postToGame, boards, pendingScore, sheet, noteInput]);

    const sheetPrimary = useCallback(() => {
        if (!sheet || !inputGuardPassed(inputOpenedAt.current, Date.now())) return;
        if (sheet.mode === "gameover") restart();
        else if (sheet.mode === "shelf") openItem(sheet.item);
        else resume();
    }, [sheet, restart, resume, openItem]);

    const sheetClose = useCallback(() => {
        if (!sheet) return;
        if (sheet.mode === "gameover") backToShelf();
        else setSheet(null);
    }, [sheet, backToShelf]);

    const openEntry = useCallback((index: number) => {
        const entry = entries[index];
        if (entry?.kind === "create") setComposerOpen(true);
        if (entry?.kind === "item") openItem(entry.item);
        if (entry?.kind === "draft") openDraft(entry.item);
    }, [entries, openItem, openDraft]);

    const handleAction = useCallback((action: ArcadeAction) => {
        if (composerOpen) return;
        if (controlsOpen) {
            if (!remapping && (action === "b" || action === "select")) setControlsOpen(false);
            return;
        }
        if (sheet) {
            if (action === "a" || action === "start") sheetPrimary();
            if (action === "b" || action === "select") sheetClose();
            return;
        }
        if (!item) {
            if (view === "arcade") {
                libraryRef.current?.handle(action);
                return;
            }
            if (action === "up" || action === "down" || action === "left" || action === "right") setFocus((f) => moveShelfFocus(f, action, entries.length, KIOSK_SHELF_COLUMNS));
            if (action === "a" || action === "start") openEntry(focus);
            return;
        }
        if (hung) {
            if (action === "a" || action === "start") restart();
            if (action === "b" || action === "select") backToShelf();
            return;
        }
        if (pendingScore !== null) {
            const command = scoreEntryCommand(action, inputOpenedAt.current, Date.now());
            if (command === "left" || command === "previous") setInitialsSlot((s) => Math.max(0, s - 1));
            if (command === "right" || command === "next") setInitialsSlot((s) => Math.min(2, s + 1));
            if (command === "up") setInitials((current) => stepInitial(current, initialsSlot, 1));
            if (command === "down") setInitials((current) => stepInitial(current, initialsSlot, -1));
            if (command === "save") void submitScore();
            if (command === "skip") skipScore();
            return;
        }
        if (paused) {
            if (action === "up") setPauseFocus((f) => Math.max(0, f - 1));
            if (action === "down") setPauseFocus((f) => Math.min(pauseItems.length - 1, f + 1));
            if (action === "a" || action === "start") choosePause(pauseItems[pauseFocus]!);
            if (action === "b" || action === "select") resume();
        }
    }, [composerOpen, controlsOpen, remapping, sheet, sheetPrimary, sheetClose, item, view, entries.length, focus, openEntry, hung, restart, backToShelf, pendingScore,
        initialsSlot, submitScore, skipScore, paused, pauseItems, pauseFocus, choosePause, resume]);

    const inGame = Boolean(item) && pendingScore === null && !sheet && !paused && !hung;
    inGameRef.current = inGame;
    useArcadeGamepad({
        enabled: !remapping,
        onPress: (action) => {
            // A press that only wakes the totem (attract screen, countdown) does nothing else.
            if (noteInput()) return;
            if (inGame) {
                if (action === "select") pause();
                else {
                    const code = ACTION_KEY[action];
                    if (code) postToGame({ type: "key", code, down: true });
                }
                return;
            }
            handleAction(action);
        },
        onRelease: (action) => {
            noteInput();
            const code = ACTION_KEY[action];
            if (inGame && code) postToGame({ type: "key", code, down: false });
        },
    });

    // Keyboard on the page (in a running game the frame has the focus and the keys).
    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (composerOpen) return;
            const targetEl = event.target as HTMLElement | null;
            if (targetEl?.tagName === "INPUT" || targetEl?.tagName === "TEXTAREA" || targetEl?.tagName === "SELECT") return;
            if (pendingScore !== null) {
                if (event.repeat) { event.preventDefault(); return; }
                if (event.key === "Backspace") { event.preventDefault(); setInitialsSlot((s) => Math.max(0, s - 1)); return; }
                if (event.key === "Escape") { event.preventDefault(); if (scoreEntryCommand("select", inputOpenedAt.current, Date.now()) === "skip") skipScore(); return; }
                if (/^[a-z0-9]$/i.test(event.key)) {
                    event.preventDefault();
                    const next = typeInitial(initials, initialsSlot, event.key);
                    setInitials(next.initials);
                    setInitialsSlot(next.slot);
                    return;
                }
            }
            const action = KEY_TO_ACTION[event.code];
            if (inGame) {
                // The frame lost the focus (a click on the shell): hand the key over and give it back.
                if (event.key === "Escape") { event.preventDefault(); pause(); return; }
                const code = forwardedGameKey(event.code, action);
                if (!code) return;
                event.preventDefault();
                if (!event.repeat) postToGame({ type: "key", code, down: true });
                frameRef.current?.focus();
                return;
            }
            // On the Libreria shelf, Tab and Enter work as on any page; arrows move the focus between cards.
            if (!item && !sheet && view === "libreria" && (event.key === "Enter" || event.key === " ")) return;
            // On the controls screen, Enter and Space press its buttons (Remap, Reset).
            if (controlsOpen && (event.key === "Enter" || event.key === " ")) return;
            if (!action) return;
            event.preventDefault();
            handleAction(action);
        };
        const onKeyUp = (event: KeyboardEvent) => {
            if (!inGame) return;
            const code = forwardedGameKey(event.code, KEY_TO_ACTION[event.code]);
            if (code) postToGame({ type: "key", code, down: false });
        };
        window.addEventListener("keydown", onKey);
        window.addEventListener("keyup", onKeyUp);
        return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("keyup", onKeyUp); };
    }, [composerOpen, controlsOpen, pendingScore, initials, initialsSlot, skipScore, inGame, pause, postToGame, item, sheet, view, handleAction]);

    // ── The Arcade view's library, fed by the kiosk's items ──────────────────────────────────
    const games = useMemo(() => items.map(kioskItemAsProject), [items]);
    const records = useMemo(() => kioskItemRecords(items), [items]);
    // The visitor's own runs being made, as the library's "being written" rows (never anyone else's).
    const writing = useMemo(() => kioskGuestRunsAsWriting(runs, Date.now()), [runs]);
    const playProject = useCallback((project: Project) => { const found = itemById.get(project.id); if (found) openItem(found); }, [itemById, openItem]);
    const boardOf = useCallback((project: Project) => { const found = itemById.get(project.id); if (found?.leaderboard) void showBoard(found, "shelf"); }, [itemById, showBoard]);
    const createFromReels = useCallback((selection: GeneratorSelection, surprise: boolean, proposed: boolean) => {
        if (!generator) return Promise.resolve(false);
        const run = generatorRun(generator, selection.values, selection.extra, { surprised: surprise, proposed });
        return start({ ...run, values: selection.values, brief: selection.extra, surprised: surprise, proposed });
    }, [generator, start]);
    const proposeFromReels = useCallback(async (values: Record<string, string>, seed: string) => {
        const proposal = await propose(values, seed);
        return proposal ? { title: proposal.title, story: proposal.summary } : null;
    }, [propose]);
    const switchView = experience?.guestCanSwitchView ? () => setChosenView(view === "arcade" ? "libreria" : "arcade") : undefined;

    // ── Render ───────────────────────────────────────────────────────────────────────────────
    // On the Arcade library a run being made is its own "being written" row: the banner says the rest.
    const bannerRuns = !item && kiosk && view === "arcade" ? runs.filter((run) => run.phase !== "working") : runs;
    const banner = bannerRuns.length ? (
        <div className="fixed inset-x-0 top-2 z-50 mx-auto flex w-fit max-w-[92vw] flex-col gap-1.5" role="status" aria-live="polite">
            {bannerRuns.slice(0, 3).map((run) => {
                const line = kioskGuestRunBanner(run.phase);
                return (
                    <div key={run.runId} className="flex items-center gap-3 rounded-lg border border-solid border-border-strong bg-surface px-3 py-2 text-label text-foreground shadow-lg">
                        <span className="min-w-0 flex-1 truncate">
                            {`${line.mark} `}
                            {run.title ? <b>{run.title}: </b> : null}{t(line.key)}
                        </span>
                        {line.dismissible ? <Button type="button" size="xs" variant="ghost" onClick={() => dismissRun(run.runId)}>{t("kioskGuest.dismiss")}</Button> : null}
                    </div>
                );
            })}
        </div>
    ) : null;

    return (
        <div ref={rootRef} className="min-h-[100dvh] bg-background text-foreground [--kiosk-accent:theme(colors.primary.DEFAULT)]">
            {banner}
            {notice ? (
                <p className="fixed bottom-3 left-1/2 z-50 -translate-x-1/2 rounded-md bg-surface px-3 py-2 text-label text-foreground" role="status">{notice}</p>
            ) : null}

            {!item && (!kiosk || view === "libreria") ? (
                <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 sm:px-8 sm:py-10">
                    {loadState === "loading" ? <p className="text-body text-muted-strong">{t("kiosk.loading")}</p> : null}
                    {loadState === "notFound" ? (
                        <div className="flex min-h-[60vh] flex-col items-center justify-center gap-2 text-center">
                            <p className="text-hero font-bold">{t("kiosk.notFoundTitle")}</p>
                            <p className="text-body text-muted-strong">{t("kiosk.notFoundBody")}</p>
                        </div>
                    ) : null}
                    {loadState === "error" ? <p className="text-body text-destructive" role="alert">{t("kiosk.loadError")}</p> : null}
                    {kiosk ? (
                        <>
                            <header className="flex flex-wrap items-end gap-3">
                                <div className="flex min-w-0 flex-1 flex-col gap-1">
                                    <h1 className="text-hero font-black text-[color:var(--kiosk-accent)]">{kiosk.title}</h1>
                                    <p className="text-body text-muted-strong">{touch ? t("kiosk.hintTouch") : t("kiosk.hintKeys")}</p>
                                </div>
                                {switchView ? <Button type="button" variant="outline" onClick={switchView}>{t("kioskGuest.toArcade")}</Button> : null}
                                {totemOn ? <KioskFullscreenButton /> : null}
                                {features.create ? <Button type="button" onClick={() => setComposerOpen(true)}>✨ {createLabel}</Button> : null}
                            </header>
                            <KioskShelf entries={entries} cardFields={kiosk.experience.cardFields} focus={focus} createLabel={createLabel} lang={lang}
                                onFocus={setFocus} onOpen={openItem} onOpenDraft={openDraft} onCreate={() => setComposerOpen(true)} />
                        </>
                    ) : null}
                </main>
            ) : null}

            {!item && kiosk && view === "arcade" ? (
                <ArcadeLibrary
                    ref={libraryRef}
                    token={null}
                    guest
                    brand={kiosk.title}
                    generator={generator ?? undefined}
                    createLabel={createLabel}
                    features={features}
                    games={games}
                    recentGames={[]}
                    best={records}
                    writing={writing}
                    failed={[]}
                    loading={false}
                    error={null}
                    lang={lang}
                    creating={creating}
                    loadBoard={(projectId) => getKioskLeaderboard(slug, projectId).then(({ entries: top }) => top)}
                    coverOf={(project) => resolveKioskMediaUrl((itemById.get(project.id) ?? draftById.get(project.id))?.coverUrl ?? null)}
                    isNew={(project) => itemById.get(project.id)?.isNew === true}
                    drafts={ownerDrafts}
                    onOpenDraft={openDraft}
                    onPlay={playProject}
                    onBoard={boardOf}
                    onControls={() => setControlsOpen(true)}
                    onCreate={createFromReels}
                    onPropose={features.surprise ? proposeFromReels : undefined}
                    onRetry={() => undefined}
                    onSwitchView={switchView}
                    switchLabel={t("kioskGuest.toLibreria")}
                    onFullscreen={totemOn && fullscreen.supported ? fullscreen.toggle : undefined}
                    fullscreenLabel={fullscreen.active ? t("kioskTotem.exitFullscreen") : t("kioskTotem.fullscreen")}
                    onBusyChange={setLibraryBusy}
                />
            ) : null}

            {item ? (
                <section className="fixed inset-0 h-[100dvh] overflow-hidden overscroll-none bg-black">
                    {frameUrl && pageOrigin ? (
                        <iframe
                            key={frameKey}
                            ref={frameRef}
                            title={item.title}
                            src={frameUrl}
                            sandbox={kioskFrameSandbox(frameUrl, pageOrigin)}
                            allow={KIOSK_FRAME_ALLOW}
                            referrerPolicy="no-referrer"
                            className="h-full w-full border-0"
                            onLoad={() => frameRef.current?.focus()}
                        />
                    ) : null}
                    {!paused && pendingScore === null && !sheet && !hung ? (
                        <div className="absolute left-2 top-2 z-10 flex gap-2">
                            <KioskRoundButton label={t("arcade.paused")} onClick={pause}>⏸</KioskRoundButton>
                            <KioskRoundButton label={t("arcade.exitGame")} onClick={backToShelf}>✕</KioskRoundButton>
                        </div>
                    ) : null}
                    {hung ? (
                        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-5 bg-black/90 px-8 text-center">
                            <p className="text-hero font-black text-warning">{t("arcade.hungTitle")}</p>
                            <p className="max-w-md text-body text-muted-strong">{t("arcade.hungBody")}</p>
                            <div className="flex flex-wrap justify-center gap-3">
                                <KioskWideButton primary onClick={restart}>{t("arcade.hungRestart")}</KioskWideButton>
                                <KioskWideButton onClick={backToShelf}>{t("arcade.exitGame")}</KioskWideButton>
                            </div>
                        </div>
                    ) : null}
                    {rotateHint && gameConfig && gameConfig.orientation !== "any" ? (
                        <ArcadeRotateHint want={gameConfig.orientation} onDismiss={() => { setRotateDismissed(true); frameRef.current?.focus(); }} />
                    ) : null}
                    {paused && !sheet ? (
                        <ArcadePauseMenu title={item.title} focus={pauseFocus} onChoose={choosePause} items={pauseItems}
                            labels={{ fit: t(fitMode === "fit" ? "arcade.pause.fitExpand" : "arcade.pause.fitKeep") }}
                            hint={touch ? undefined : t("arcade.pauseHint")} />
                    ) : null}
                    {pendingScore !== null ? (
                        <ArcadeInitialsEntry
                            score={pendingScore}
                            initials={initials}
                            slot={initialsSlot}
                            recentPlayers={recentPlayers}
                            touch={touch}
                            saving={saving}
                            onChange={(next, slot) => { setInitials(next); setInitialsSlot(slot); }}
                            onSave={(name) => void submitScore(name)}
                            onSkip={skipScore}
                        />
                    ) : null}
                </section>
            ) : null}

            {sheet ? (
                <div className="fixed inset-0 z-40">
                    <ArcadeLeaderboardSheet
                        title={sheet.item.title}
                        entries={sheet.entries}
                        highlightId={sheet.highlightId}
                        rank={sheet.rank}
                        playLabel={sheet.mode === "gameover" ? `↻ ${t("arcade.playAgain")}` : sheet.mode === "shelf" ? `▶ ${t("arcade.play")}` : `▶ ${t("arcade.pause.resume")}`}
                        closeLabel={sheet.mode === "gameover" ? t("kiosk.backToShelf") : undefined}
                        backdropCloses={sheet.mode !== "gameover"}
                        onPlay={sheetPrimary}
                        onClose={sheetClose}
                    />
                </div>
            ) : null}

            {controlsOpen ? (
                <div className="fixed inset-0 z-40 overflow-y-auto bg-black/80 p-4" role="dialog" aria-modal="true" aria-label={t("kioskGuest.controlsTitle")}
                    onClick={(event) => { if (event.target === event.currentTarget && !remapping) setControlsOpen(false); }}>
                    {/* The Arcade's own controls screen: remapping a pad is stored on this device (localStorage), as in /arcade. */}
                    <div className="mx-auto my-8 w-full max-w-3xl rounded-xl border-2 border-solid border-border-strong bg-black/95 p-5 font-mono text-slate-100">
                        <p className="mb-3 text-title font-bold">{t("kioskGuest.controlsTitle")}</p>
                        <ArcadeControls touch={touch} onRemappingChange={setRemapping} />
                        <Button type="button" className="mt-4 w-full" disabled={remapping} onClick={() => setControlsOpen(false)}>{t("kioskGuest.dismiss")}</Button>
                    </div>
                </div>
            ) : null}

            {generator && features.create ? (
                <GeneratorComposerDialog
                    open={composerOpen}
                    onOpenChange={closeComposer}
                    config={generator}
                    lang={lang}
                    submitLabel={createLabel}
                    onPropose={features.surprise ? (_prompt, request) => propose(request.values, request.seed) : undefined}
                    onSubmit={start}
                />
            ) : null}

            {totemOn && kiosk && !item ? <KioskInstallHint /> : null}
            {totem.phase.kind === "attract" && kiosk && !engaged ? (
                <KioskAttract title={kiosk.title} items={items} onWake={() => { noteInput(); }} />
            ) : null}
            {totem.phase.kind === "countdown" ? (
                <KioskIdleCountdown secondsLeft={totem.phase.secondsLeft} onContinue={() => { noteInput(); }} />
            ) : null}
        </div>
    );
}

function KioskRoundButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
    return (
        <button type="button" onClick={onClick} aria-label={label} title={label}
            className="flex h-11 w-11 items-center justify-center rounded-full border-2 border-solid border-white/30 bg-black/45 text-lg text-white opacity-70 backdrop-blur active:scale-90 [@media(hover:hover)]:opacity-30 [@media(hover:hover)]:hover:opacity-100">
            {children}
        </button>
    );
}

function KioskWideButton({ primary, onClick, children }: { primary?: boolean; onClick: () => void; children: React.ReactNode }) {
    return (
        <button type="button" onClick={onClick}
            className={primary
                ? "min-h-12 rounded-xl border-4 border-solid border-warning bg-warning px-5 text-title font-bold text-warning-foreground"
                : "min-h-12 rounded-xl border-4 border-solid border-border-strong bg-transparent px-5 text-title text-foreground"}>
            {children}
        </button>
    );
}
